import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import transactionRoutes from "../routes/transactionRoute.js";
import { createCorrespondentCollection } from "../services/correspondentCollection.service.js";

const app = express();
app.use(express.json());
app.use("/api/v1/transactions", transactionRoutes);
app.use(errorHandler);

let replica;
let company;
before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    instanceOpts: [{ launchTimeout: 60_000 }],
    replSet: {
      count: 1,
      args: process.platform === "win32" ? [] : ["--nounixsocket"],
    },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  const manager = new mongoose.Types.ObjectId();
  company = await Company.create({
    name: "Test company", code: "QA", address: "Test", contact: "Test",
    baseCurrency: "FCFA", manager,
  });
  await CompanyExchangeRate.create({
    company: company._id, rate: 85000, from: "FCFA", to: "GNF", setBy: manager,
  });
});

after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

async function partner(balance = 5000, currency = "FCFA") {
  const user = await User.create({
    firstName: "Test", lastName: "Partner", isVerified: true,
    email: new mongoose.Types.ObjectId() + "@example.test",
    password: randomBytes(32).toString("hex"),
  });
  const membership = await CompanyMembership.create({
    company: company._id, user: user._id, role: "partner", balance, currency,
  });
  const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return {
    membership,
    submit: (fields = {}) => request(app).post("/api/v1/transactions")
      .set("Authorization", "Bearer " + token)
      .set("x-company-id", company.id)
      .send({
        idempotencyKey: "same-key", inputAmount: 1000,
        approval: { rate: 85000, partnerCurrency: currency, partnerAmount: Number(fields.inputAmount ?? 1000) },
        inputCurrency: "FCFA", beneficiaryName: "Test Recipient", ...fields,
      }),
  };
}

async function checkPosting(membership, amount, inputAmount = amount) {
  const saved = await CompanyMembership.findById(membership._id);
  assert.equal(saved.balance, membership.balance - amount);
  const rows = await Transaction.find({ membership: membership._id });
  const entries = await LedgerEntry.find({ createdBy: membership.user });
  assert.equal(rows.length, amount ? 1 : 0);
  assert.equal(entries.length, amount ? 2 : 0);
  if (!amount) return;
  assert.equal(rows[0].inputAmount, inputAmount);
  assert.match(rows[0].idempotencyHash, /^[a-f0-9]{64}$/);
  assert.ok(entries.every((entry) => entry.transaction.equals(rows[0]._id)));
  assert.deepEqual(entries.map((e) => [e.accountCode, e.currency, e.debit, e.credit]).sort(), [
    ["CLEARING", "FCFA", 0, amount],
    ["PARTNER_BALANCE", "FCFA", amount, 0],
  ]);
}

test("the database enforces the partner-scoped unique key", async () => {
  const indexes = await Transaction.collection.indexes();
  const fields = { idempotencyKey: 1, company: 1, createdBy: 1, membership: 1 };
  assert.ok(indexes.some(({ unique, key }) =>
    unique && JSON.stringify(key) === JSON.stringify(fields),
  ));
});

test("a historical transaction without a hash stays replayable and protected", async () => {
  const { submit, membership } = await partner();
  const original = await submit().expect(201);
  await Transaction.collection.updateOne(
    { membership: membership._id },
    { $unset: { idempotencyHash: "", sourceType: "" } },
  );
  const retry = await submit().expect(201);
  assert.equal(retry.body.data.transaction.id, original.body.data.transaction.id);
  const changed = await submit({ inputAmount: 1200 }).expect(409);
  assert.equal(changed.body.errorCode, "IDEMPOTENCY_KEY_CONFLICT");
  assert.equal((await CompanyMembership.findById(membership._id)).balance, 4000);
  assert.equal(await LedgerEntry.countDocuments({ createdBy: membership.user }), 2);
});

test("parallel identical requests return a single transaction and post once", async () => {
  const { submit, membership } = await partner();
  const responses = await Promise.all(Array.from({ length: 12 }, () => submit()));
  for (const { status, body } of responses) {
    assert.equal(status, 201, JSON.stringify(body));
    assert.ok(body.data.transaction.id);
    assert.equal(body.data.transaction.idempotencyHash, undefined);
  }
  assert.equal(new Set(responses.map((r) => r.body.data.transaction.id)).size, 1);
  await checkPosting(membership, 1000);
});

test("parallel requests with different amounts produce one winner and one conflict", async () => {
  const { submit, membership } = await partner();
  const responses = await Promise.all([submit(), submit({ inputAmount: 1500 })]);
  const [winner, conflict] = responses.sort((a, b) => a.status - b.status);
  assert.equal(winner.status, 201);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.errorCode, "IDEMPOTENCY_KEY_CONFLICT");
  await checkPosting(membership, winner.body.data.transaction.inputAmount);
});

test("insufficient funds roll back the transaction and journal and release the key", async () => {
  const { submit, membership } = await partner();
  const failed = await submit({ inputAmount: 6000 }).expect(400);
  assert.equal(failed.body.errorCode, "INSUFFICIENT_BALANCE");
  await checkPosting(membership, 0);
  await submit().expect(201);
  await checkPosting(membership, 1000);
});

test("normalized retries succeed, changed fields conflict, suspended members lose access", async () => {
  const { submit, membership } = await partner();
  const { body } = await submit({ description: " invoice " }).expect(201);
  const retry = await submit({
    inputAmount: "1000.00", beneficiaryName: " Test Recipient ", description: "invoice",
  }).expect(201);
  assert.equal(retry.body.data.transaction.id, body.data.transaction.id);
  for (const change of [{ description: "other" }, { beneficiaryName: "Other" }, { inputCurrency: "GNF" }]) {
    const conflict = await submit({ description: "invoice", ...change }).expect(409);
    assert.equal(conflict.body.errorCode, "IDEMPOTENCY_KEY_CONFLICT");
  }
  await CompanyMembership.updateOne({ _id: membership._id }, { status: "suspended" });
  await submit({ description: "invoice" }).expect(403);
  await checkPosting(membership, 1000);
});

test("a zero conversion leaves no posting and a decimal half unit rounds up on retry", async () => {
  const { submit, membership } = await partner(10000);
  await CompanyExchangeRate.updateOne({ company: company._id }, { rate: 82008.32 });
  try {
    const invalid = await submit({ inputCurrency: "GNF", inputAmount: 1 }).expect(400);
    assert.equal(invalid.body.errorCode, "INVALID_CONVERTED_AMOUNT");
    await checkPosting(membership, 0);
    const fields = { inputCurrency: "GNF", inputAmount: 128138,
      approval: { rate: 82008.32, partnerCurrency: "FCFA", partnerAmount: 7813 } };
    const original = await submit(fields).expect(201);
    assert.equal(original.body.data.transaction.companyAmount, 7813);
    assert.equal(original.body.data.transaction.exchangeRate, 82008.32);
    await checkPosting(membership, 7813, fields.inputAmount);
  } finally {
    await CompanyExchangeRate.updateOne({ company: company._id }, { rate: 85000 });
  }
});

test("a correspondent retry preserves the saved quote and credits the account once", async () => {
  const { membership } = await partner(0, "GNF");
  const submit = (inputAmount = 215) => createCorrespondentCollection({
    companyId: company._id, membershipId: membership._id, userId: membership.user, role: "partner",
    payload: {
      inputAmount, inputCurrency: "FCFA", inputSide: "company",
      idempotencyKey: "quote", beneficiaryName: "Test Recipient",
      approval: {
        companyId: company.id, rate: 82000, rateUpdatedAt: offer.updatedAt.toISOString(),
        inputSide: "company", conversionDirection: "FCFA_TO_GNF",
        amount: 3526, currency: "GNF", payoutAmount: 215, payoutCurrency: "FCFA",
      },
    },
  });
  const offer = await CompanyExchangeRate.findOneAndUpdate(
    { company: company._id }, { rate: 82000 }, { returnDocument: "after" },
  );
  try {
    const original = await submit();
    assert.equal(original.amount, 3526);
    assert.equal(original.payoutAmount, 215);
    await CompanyExchangeRate.updateOne({ company: company._id }, { rate: 82010.5 });
    const retry = await submit();
    assert.equal(String(retry._id), original.id);
    assert.equal(retry.rateValue, 82000);
    assert.equal(retry.amount, 3526);
    await assert.rejects(submit(216), { errorCode: "IDEMPOTENCY_KEY_CONFLICT" });
    assert.equal((await CompanyMembership.findById(membership.id)).balance, 3526);
    const entries = await LedgerEntry.find({ createdBy: membership.user });
    assert.deepEqual(entries.map((e) => [e.currency, e.debit, e.credit]).sort(), [
      ["GNF", 0, 3526], ["GNF", 3526, 0],
    ]);
  } finally {
    await CompanyExchangeRate.updateOne({ company: company._id }, { rate: 85000 });
  }
});

test("an FX rate change never reprices a committed retry", async () => {
  const { submit, membership } = await partner();
  const fields = { inputCurrency: "GNF", inputAmount: 17000,
    approval: { rate: 85000, partnerCurrency: "FCFA", partnerAmount: 1000 } };
  const original = await submit(fields).expect(201);
  await CompanyExchangeRate.updateOne({ company: company._id }, { rate: 90000 });
  const retry = await submit(fields).expect(201);
  assert.equal(retry.body.data.transaction.id, original.body.data.transaction.id);
  assert.equal(retry.body.data.transaction.exchangeRate, 85000);
  await checkPosting(membership, 1000, 17000);
});

const approved = { rate: 82_000, partnerCurrency: "FCFA", partnerAmount: 5_000 };
const transfer = { inputCurrency: "GNF", inputAmount: 82_000, approval: approved };
const setRate = (rate) => CompanyExchangeRate.updateOne(
  { company: company._id }, { rate, from: "FCFA", to: "GNF" },
);

test("AK-05 refuses an unapproved debit, allows reconfirmation then preserves that exact debit on retry", async () => {
  const { submit, membership } = await partner(20_000);
  await setRate(80_000);
  const conflict = await submit(transfer).expect(409);
  assert.equal(conflict.body.errorCode, "FINANCIAL_TERMS_CHANGED");
  await checkPosting(membership, 0);
  const approval = { ...approved, rate: 80_000, partnerAmount: 5_125 };
  const result = await submit({ ...transfer, approval }).expect(201);
  assert.equal(result.body.data.transaction.partnerAmount, 5_125);
  await setRate(82_000);
  for (const change of [approved, approval, undefined]) {
    const retry = await submit({ ...transfer, approval: change }).expect(201);
    assert.equal(retry.body.data.transaction.id, result.body.data.transaction.id);
    assert.equal(retry.body.data.transaction.exchangeRate, 80_000);
    assert.equal(retry.body.data.transaction.partnerAmount, 5_125);
  }
  await checkPosting(membership, 5_125, 82_000);
});

test("AK-05 rejects missing, malformed or manipulated approvals even on a same-currency transfer", async () => {
  const { submit, membership } = await partner(20_000);
  await setRate(82_000);
  for (const approval of [null, undefined, {}, { ...approved, rate: "82000" }]) {
    const refusal = await submit({ ...transfer, approval }).expect(400);
    assert.equal(refusal.body.errorCode, "INVALID_FINANCIAL_APPROVAL");
  }
  for (const change of [{ partnerAmount: 1 }, { rate: 85_000 }, { partnerCurrency: "GNF" }]) {
    const refusal = await submit({ ...transfer, approval: { ...approved, ...change } }).expect(409);
    assert.equal(refusal.body.errorCode, "FINANCIAL_TERMS_CHANGED");
  }
  await submit({ approval: { ...approved, rate: 81_000, partnerAmount: 1000 } }).expect(409);
  await checkPosting(membership, 0);
});

test("AK-05 serializes a concurrent rate update in another session after the transaction snapshot", async (t) => {
  const { submit, membership } = await partner(20_000);
  await setRate(82_000);
  const execute = mongoose.Query.prototype.exec;
  let changed = false;
  t.mock.method(mongoose.Query.prototype, "exec", async function (...args) {
    const result = await execute.apply(this, args);
    if (!changed && this.model === CompanyExchangeRate && this.op === "findOne" && this.getOptions().session) {
      changed = true;
      await setRate(80_000);
    }
    return result;
  });
  const refusal = await submit(transfer).expect(409);
  assert.equal(changed, true);
  assert.equal(refusal.body.errorCode, "FINANCIAL_TERMS_CHANGED");
  await checkPosting(membership, 0);
});

test("AK-05 blocks invalid and missing rates and still replays the original when no rate remains", async () => {
  const old = await partner(20_000);
  const fresh = await partner(20_000);
  await setRate(82_000);
  const original = await old.submit(transfer).expect(201);
  const query = { company: company._id };
  const valid = await CompanyExchangeRate.findOne(query).lean();
  try {
    await setRate(0);
    await fresh.submit({ approval: approved }).expect(400);
    await CompanyExchangeRate.updateOne(query, { rate: 82_000, from: "GNF", to: "FCFA" });
    await fresh.submit(transfer).expect(400);
    await CompanyExchangeRate.deleteOne(query);
    await fresh.submit(transfer).expect(400);
    const saved = await old.submit(transfer).expect(201);
    assert.equal(saved.body.data.transaction.id, original.body.data.transaction.id);
    await checkPosting(fresh.membership, 0);
    await checkPosting(old.membership, 5_000, 82_000);
  } finally {
    await CompanyExchangeRate.replaceOne(query, valid, { upsert: true });
  }
});
