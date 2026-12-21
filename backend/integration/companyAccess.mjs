import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import bcrypt from "bcrypt";
import express from "express";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import AccountOperation from "../models/AccountOperation.js";
import AuditLog from "../models/AuditLog.js";
import Company from "../models/Company.js";
import CompanyCashMovement from "../models/CompanyCashMovement.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import CorrespondentCollection from "../models/CorrespondentCollection.js";
import CorrespondentDelivery from "../models/CorrespondentDelivery.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import accountRoutes from "../routes/accountOperationRoute.js";
import cashRoutes from "../routes/companyCashRoute.js";
import collectionRoutes from "../routes/correspondentCollectionRoute.js";
import deliveryRoutes from "../routes/correspondentDeliveryRoute.js";
import transactionRoutes from "../routes/transactionRoute.js";

const app = express();
app.use(express.json());
app.use("/transactions", transactionRoutes);
app.use("/correspondent-collections", collectionRoutes);
app.use("/correspondent-deliveries", deliveryRoutes);
app.use("/cash", cashRoutes);
app.use("/operations", accountRoutes);
app.use(errorHandler);

const id = () => new mongoose.Types.ObjectId();
const pin = "012345";
let replica, pinHash;
before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  pinHash = await bcrypt.hash(pin, 4);
  replica = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 60_000 }],
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});

after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

async function actor() {
  const user = await User.create({
    firstName: "Test", lastName: "Member", email: id() + "@example.test",
    isVerified: true, password: randomBytes(32).toString("hex"), transactionPinHash: pinHash,
  });
  const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  return {
    user: user._id,
    call(tenant, method, path) {
      const req = request(app)[method](path).set("Authorization", "Bearer " + token);
      return tenant ? req.set("x-company-id", String(tenant)) : req;
    },
  };
}

async function company(manager, fields = {}) {
  return Company.create({
    name: "Test", address: "Test", contact: "Test", code: String(id()),
    manager: manager.user, baseCurrency: "FCFA", ...fields,
  });
}

function join(member, tenant, role, status = "active") {
  return CompanyMembership.create({
    company: tenant._id, user: member.user, role, status, currency: "FCFA", balance: 500,
  });
}

const deposit = {
  amount: 100, currency: "FCFA", method: "cash", idempotencyKey: "deposit", transactionPin: pin,
};

test("missing and malformed company headers never select a default company", async () => {
  const member = await actor();
  await member.call(null, "get", "/cash").expect(400);
  await member.call("invalid", "get", "/cash").expect(400);
  await member.call(id(), "get", "/cash").expect(403);
});

for (const state of ["inactive", "closed", "deleted", "missing", "suspended"]) {
  test("no financial access with " + state + " company or membership", async () => {
    const member = await actor();
    const tenant = await company(member);
    await join(member, tenant, "manager", state === "suspended" ? state : "active");
    if (state === "missing") await Company.deleteOne({ _id: tenant._id });
    else if (state !== "suspended") {
      const change = state === "deleted" ? { deletedAt: new Date() } : { status: state };
      await Company.updateOne({ _id: tenant._id }, change);
    }
    await member.call(tenant.id, "post", "/cash/deposits").send(deposit).expect(403);
    assert.equal(await LedgerEntry.countDocuments({ company: tenant.id }), 0);
  });
}

test("roles follow the active company, not a role or company supplied in the body", async () => {
  const member = await actor();
  const a = await company(member);
  const b = await company(await actor());
  await join(member, a, "manager");
  await join(member, b, "partner");
  const body = { ...deposit, company: a.id, companyId: a.id, role: "manager" };
  await member.call(b.id, "post", "/cash/deposits").send(body).expect(403);
  await member.call(a.id, "post", "/cash/deposits").send({ ...body, companyId: b.id }).expect(201);
  assert.equal((await Company.findById(a.id)).balance, 100);
  assert.equal((await Company.findById(b.id)).balance, 0);
  assert.equal(await LedgerEntry.countDocuments({ company: b.id }), 0);
});

test("a delayed deposit rechecks the selected company even for a manager of two companies", async () => {
  const manager = await actor();
  const a = await company(manager);
  const b = await company(manager);
  const membership = await join(manager, a, "manager");
  await join(manager, b, "manager");
  await manager.call(a.id, "get", "/cash").expect(200);

  // Permission is withdrawn while the original request is still offline.
  await CompanyMembership.updateOne({ _id: membership.id }, { status: "suspended" });
  await manager.call(b.id, "get", "/cash").expect(200);
  await manager.call(a.id, "post", "/cash/deposits").send(deposit).expect(403);
  const scope = { company: { $in: [a.id, b.id] } };
  assert.equal(await CompanyCashMovement.countDocuments(scope), 0);
  assert.equal(await LedgerEntry.countDocuments(scope), 0);
  assert.equal((await Company.findById(a.id)).balance, 0);
  assert.equal((await Company.findById(b.id)).balance, 0);
});

test("receipt downloads must match the selected transfer, its company and the PDF snapshot", async () => {
  const manager = await actor();
  const partner = await actor();
  const a = await company(manager);
  const b = await company(manager);
  await join(manager, a, "manager");
  await join(manager, b, "manager");
  const membership = await join(partner, a, "partner");
  await CompanyExchangeRate.create({
    company: a.id, rate: 85000, from: "FCFA", to: "GNF", setBy: manager.user,
  });
  await manager.call(a.id, "post", "/cash/deposits").send(deposit).expect(201);

  async function transfer(name) {
    const result = await partner.call(a.id, "post", "/transactions").send({
      approval: { rate: 85000, partnerCurrency: "FCFA", partnerAmount: 100 },
      beneficiaryName: name, inputAmount: 100, inputCurrency: "FCFA", idempotencyKey: name,
    }).expect(201);
    return result.body.data.transaction;
  }
  const pending = await transfer("Recipient A");
  const paid = await transfer("Recipient B");
  const payment = await manager.call(a.id, "post", "/transactions/pay/" + paid.transactionCode)
    .send({}).expect(200);
  const receipt = payment.body.data.receipt;
  assert.equal(receipt.transaction, paid.id);
  assert.equal(receipt.company, a.id);

  const download = (tenant, transactionCode) =>
    manager.call(tenant.id, "get", "/transactions/receipt/" + receipt.id).query({ transactionCode });
  await download(b, pending.transactionCode).expect(404);
  const mismatch = await download(a, pending.transactionCode).expect(409);
  assert.equal(mismatch.body.errorCode, "RECEIPT_TRANSACTION_MISMATCH");
  await download(a, paid.transactionCode).expect(200).expect("Content-Type", /application\/pdf/);

  const paymentBytes = (await download(a, paid.transactionCode).expect(200)).body;
  const byCode = (person, tenant) =>
    person.call(tenant.id, "get", "/transactions/code/" + paid.transactionCode);
  const employee = await actor();
  await join(employee, a, "employee");
  const stranger = await actor();
  await join(stranger, a, "partner");
  for (const allowed of [manager, employee, partner]) {
    const read = await byCode(allowed, a).expect(200).expect("Cache-Control", /no-store/);
    assert.deepEqual(read.body.data.receipt, receipt);
    assert.equal(read.body.data.receipt.amount, 100);
    assert.equal(read.body.data.receipt.currency, "FCFA");
    assert.equal(read.body.data.receipt.verificationTokenHash, undefined);
    const pdf = await allowed.call(a.id, "get", "/transactions/receipt/" + receipt.id)
      .query({ transactionCode: paid.transactionCode }).expect(200);
    assert.ok(pdf.body.equals(paymentBytes));
  }
  await byCode(stranger, a).expect(404);
  await byCode(manager, b).expect(404);
  await stranger.call(a.id, "get", "/transactions/receipt/" + receipt.id).expect(404);
  const detail = await manager.call(a.id, "get", "/transactions/id/" + paid.id).expect(200);
  assert.equal(detail.body.data.receipt.receiptNumber, receipt.receiptNumber);
  const beforePayment = await manager.call(a.id, "get", "/transactions/code/" + pending.transactionCode).expect(200);
  assert.ok(!beforePayment.body.data.receipt);
  assert.equal(await Receipt.countDocuments({ company: a.id }), 1);
  await Receipt.updateOne({ _id: receipt.id }, { $set: { "snapshot.companyAmount": 999 } });
  assert.ok(!(await byCode(manager, a).expect(200)).body.data.receipt);
  await download(a, paid.transactionCode).expect(409);

  // An inconsistent stored snapshot must not be served even with the matching transaction ID.
  await Receipt.updateOne({ _id: receipt.id }, { $set: { "snapshot.transactionCode": pending.transactionCode } });
  await download(a, paid.transactionCode).expect(409);
  await download(a, pending.transactionCode).expect(409);
  assert.equal((await Company.findById(a.id)).balance, 0);
  assert.equal((await CompanyMembership.findById(membership.id)).balance, 300);
  assert.equal(await LedgerEntry.countDocuments({ transaction: paid.id }), 6);
  assert.equal(await LedgerEntry.countDocuments({ transaction: pending.id }), 2);
  assert.equal(await Receipt.countDocuments({ company: a.id }), 1);
});

test("a manager cannot pay or cancel a transaction belonging to a different company", async () => {
  const manager = await actor();
  const partner = await actor();
  const a = await company(manager, { balance: 1000 });
  const b = await company(await actor());
  await join(manager, a, "manager");
  await join(manager, b, "employee");
  const membership = await join(partner, b, "partner");
  const txn = await Transaction.create({
    company: b._id, membership: membership._id, createdBy: partner.user,
    transactionCode: "MT-TEST", idempotencyKey: "transfer", beneficiaryName: "Test",
    inputAmount: 100, inputCurrency: "FCFA", partnerAmount: 100, partnerCurrency: "FCFA",
    companyAmount: 100, companyCurrency: "FCFA",
  });
  await manager.call(a.id, "get", "/transactions/id/" + txn.id).expect(404);
  await manager.call(b.id, "get", "/transactions/id/" + txn.id).expect(200);
  for (const [method, path, status, code] of [
    ["post", "/transactions/pay/MT-TEST", 400, "NOT_PAYABLE"],
    ["put", "/transactions/MT-TEST/cancel", 404, "NOT_CANCELABLE"],
  ]) {
    const denied = await manager.call(a.id, method, path).send({ companyId: b.id }).expect(status);
    assert.equal(denied.body.errorCode, code);
    await manager.call(b.id, method, path).send({ role: "manager" }).expect(403);
  }
  assert.equal((await Transaction.findById(txn.id)).status, "pending");
  assert.equal((await Company.findById(a.id)).balance, 1000);
  assert.equal((await CompanyMembership.findById(membership.id)).balance, 500);
  assert.equal(await LedgerEntry.countDocuments({ transaction: txn.id }), 0);
});

test("a collection retry never returns a transaction linked from another company", async () => {
  const member = await actor();
  const a = await company(await actor());
  const b = await company(await actor());
  await join(member, a, "partner");
  await join(member, b, "partner");
  const fields = {
    collectedAmount: 100, collectedCurrency: "FCFA", beneficiaryName: "Test", idempotencyKey: "collection",
  };
  const submit = (tenant) => member.call(tenant.id, "post", "/transactions/collections").send(fields);
  const initial = await submit(a).expect(201);
  const other = await submit(b).expect(201);
  const replay = await submit(a).expect(201);
  assert.equal(replay.body.data.transaction.id, initial.body.data.transaction.id);
  await AccountOperation.updateOne({ company: a.id }, { linkedTransaction: other.body.data.transaction.id });
  const denied = await submit(a).expect(409);
  assert.equal(denied.body.errorCode, "IDEMPOTENT_COLLECTION_TRANSACTION_MISSING");
  assert.equal(await Transaction.countDocuments({ createdBy: member.user }), 2);
  assert.equal(await LedgerEntry.countDocuments({ createdBy: member.user }), 4);
});

test("a withdrawal target must belong to the manager's company", async () => {
  const manager = await actor();
  const a = await company(manager);
  const b = await company(await actor());
  await join(manager, a, "manager");
  const target = await join(await actor(), b, "partner");
  await manager.call(a.id, "post", "/operations/withdrawal-requests").send({
    targetMembershipId: target.id, collectorName: "Test", transactionPin: pin,
    currency: "FCFA", amount: 100, idempotencyKey: "withdrawal",
  }).expect(404);
  assert.equal(await AccountOperation.countDocuments({ targetMembership: target.id }), 0);
});

test("disabled transfers cannot debit a partner even with valid membership", async () => {
  const member = await actor();
  const tenant = await company(await actor(), { businessType: "gold_trading" });
  const membership = await join(member, tenant, "partner");
  await CompanyExchangeRate.create({
    company: tenant.id, rate: 85000, from: "FCFA", to: "GNF", setBy: tenant.manager,
  });
  await member.call(tenant.id, "post", "/transactions").send({
    approval: { rate: 85000, partnerCurrency: "FCFA", partnerAmount: 100 },
    beneficiaryName: "Test", inputAmount: 100, inputCurrency: "FCFA", idempotencyKey: "transfer",
  }).expect(403);
  assert.equal((await CompanyMembership.findById(membership.id)).balance, 500);
  assert.equal(await LedgerEntry.countDocuments({ company: tenant.id }), 0);
});

test("the reversal role is checked before requesting a PIN", async () => {
  const member = await actor();
  const tenant = await company(await actor());
  await join(member, tenant, "employee");
  await member.call(tenant.id, "post", "/transactions/TEST/reverse").send({}).expect(403);
});

test("five failed PIN checks share one user limit across companies and routes", async () => {
  const manager = await actor();
  const other = await actor();
  const a = await company(manager);
  const b = await company(manager);
  await join(manager, a, "manager");
  await join(manager, b, "manager");
  await join(other, b, "manager");
  for (const tenant of [a, b, a, b, a]) {
    const path = tenant === a ? "/cash/deposits" : "/operations/withdrawal-requests";
    const denial = await manager.call(tenant.id, "post", path)
      .send({ ...deposit, transactionPin: "999999" }).expect(401);
    assert.equal(denial.body.errorCode, "INVALID_TRANSACTION_PIN");
  }
  const blocked = await manager.call(b.id, "post", "/cash/deposits").send(deposit).expect(429);
  assert.equal(blocked.body.errorCode, "TRANSACTION_PIN_RATE_LIMITED");
  assert.ok(Number(blocked.headers["retry-after"]) > 0);
  assert.equal(await LedgerEntry.countDocuments({ company: { $in: [a.id, b.id] } }), 0);
  await other.call(b.id, "post", "/cash/deposits").send(deposit).expect(201);
  assert.equal((await Company.findById(b.id)).balance, 100);
});

test("valid PINs do not consume the failure limit, even if a business rule rejects the request", async () => {
  const manager = await actor();
  const tenant = await company(manager);
  await join(manager, tenant, "manager");
  for (let n = 0; n < 6; n += 1) {
    await manager.call(tenant.id, "post", "/cash/deposits")
      .send({ ...deposit, amount: 0 }).expect(400);
  }
  await manager.call(tenant.id, "post", "/cash/deposits").send(deposit).expect(201);
  assert.equal((await Company.findById(tenant.id)).balance, 100);
  // Audit entries are written after the HTTP response has finished.
  const filter = { companyId: tenant.id, userId: manager.user, action: "COMPANY_CASH_DEPOSIT" };
  for (let i = 0; i < 50 && !(await AuditLog.exists(filter)); i += 1) await delay(20);
  const records = await AuditLog.find(filter).lean();
  assert.equal(records.length, 1);
  assert.equal(records[0].details.transactionPin, undefined);
});

function intentKey(tenant, member, kind) {
  const nonce = randomUUID();
  const scope = JSON.stringify([tenant.id, String(member.user), kind, nonce]);
  return "r08." + nonce + "." + createHash("sha256").update(scope).digest("hex");
}

async function financialFixture() {
  const manager = await actor();
  const partner = await actor();
  const tenant = await company(manager, {
    transferWorkflows: ["correspondent_collection"], balance: 100_000,
  });
  await join(manager, tenant, "manager");
  const sender = await join(partner, tenant, "partner");
  const correspondent = await actor();
  const held = await join(correspondent, tenant, "partner");
  await CompanyMembership.updateOne({ _id: sender.id }, { balance: 100_000 });
  await CompanyMembership.updateOne({ _id: held.id }, { currency: "GNF", balance: 100_000 });
  const offer = await CompanyExchangeRate.create({
    company: tenant.id, rate: 82_000, from: "FCFA", to: "GNF", setBy: manager.user,
  });
  return { tenant, manager, partner, sender, correspondent, held, offer };
}

const operations = [
  {
    kind: "transaction", path: "/transactions", model: Transaction,
    owner: f => f.partner, role: "partner", account: f => f.sender, delta: -14_800,
    fields: () => ({
      inputAmount: 14_800, inputCurrency: "FCFA",
      approval: { rate: 82_000, partnerCurrency: "FCFA", partnerAmount: 14_800 },
    }),
  },
  {
    kind: "collection", path: "/correspondent-collections", model: CorrespondentCollection,
    owner: f => f.correspondent, role: "partner", account: f => f.held, delta: 164_000,
    fields: f => ({
      inputAmount: 164_000, inputCurrency: "GNF", inputSide: "account", transactionPin: pin,
      approval: {
        companyId: f.tenant.id, rate: 82_000, rateUpdatedAt: f.offer.updatedAt.toISOString(),
        inputSide: "account", conversionDirection: "GNF_TO_FCFA",
        amount: 164_000, currency: "GNF", payoutAmount: 10_000, payoutCurrency: "FCFA",
      },
    }),
  },
  {
    kind: "withdrawal", path: "/correspondent-deliveries", model: CorrespondentDelivery,
    owner: f => f.manager, role: "manager", account: f => f.held, delta: 0,
    fields: f => ({ amount: 20_000, currency: "GNF", correspondentMembershipId: f.held.id, transactionPin: pin }),
  },
];

async function assertJournal(tenant, count) {
  const entries = await LedgerEntry.find({ company: tenant.id });
  assert.equal(entries.length, count);
  assert.equal(entries.reduce((total, entry) => total + entry.debit - entry.credit, 0), 0);
}

for (const op of operations) {
  test(op.kind + " survives concurrent submissions, five retries, a rate change and a long absence", async () => {
    const f = await financialFixture();
    const { tenant } = f;
    const owner = op.owner(f);
    const key = intentKey(tenant, owner, op.kind);
    const submit = (change = {}) => owner.call(tenant.id, "post", op.path)
      .send({ ...op.fields(f), beneficiaryName: "Test R08", idempotencyKey: key, ...change });
    const resolve = () => owner.call(tenant.id, "get", op.path + "/intent").set("Idempotency-Key", key);
    const result = response => response.body.data.transaction ?? response.body.data;
    const responses = await Promise.all(Array.from({ length: 4 }, () => submit()));
    assert.deepEqual(responses.map(r => r.status), [201, 201, 201, 201]);
    const first = result(responses[0]);
    assert.ok(first.id);
    assert.ok(responses.every(r => result(r).id === first.id));
    if (op.kind === "withdrawal") {
      assert.match(first.deliveryCode, /^CDL-/);
      assert.equal(first.referenceCode, first.deliveryCode);
      const list = await owner.call(tenant.id, "get", op.path).expect(200);
      assert.equal(list.body.data[0].deliveryCode, first.deliveryCode);
    }
    if (op.kind === "collection") assert.equal(first.payoutAmount, 10_000);
    const nextRate = await CompanyExchangeRate.findOneAndUpdate(
      { company: tenant.id }, { rate: 99_000 }, { returnDocument: "after" },
    );
    // Age the business row well beyond every temporary cache. No TTL may remove it.
    await op.model.collection.updateOne({ _id: new mongoose.Types.ObjectId(first.id) },
      { $set: { createdAt: new Date("2001-01-01") } });
    const indexes = await op.model.collection.indexes();
    assert.ok(indexes.some(i => i.unique && i.key.idempotencyKey));
    assert.ok(indexes.every(i => i.expireAfterSeconds === undefined));
    for (let i = 0; i < 5; i++) {
      const retry = result(await submit().expect(201));
      assert.equal(retry.id, first.id);
      assert.equal(retry.exchangeRate ?? retry.rateValue ?? retry.deliveryCode,
        first.exchangeRate ?? first.rateValue ?? first.deliveryCode);
    }
    const change = op.kind === "withdrawal" ? { amount: 21_000 } : { inputAmount: 15_500 };
    const conflict = await submit(change).expect(409);
    assert.equal(conflict.body.errorCode, "IDEMPOTENCY_KEY_CONFLICT");
    const response = await resolve().expect(200).expect("Cache-Control", /no-store/);
    const restored = result(response);
    assert.equal(restored.id, first.id);
    assert.equal(restored.exchangeRate ?? restored.rateValue ?? restored.deliveryCode,
      first.exchangeRate ?? first.rateValue ?? first.deliveryCode);
    assert.equal(restored.createdBy, String(owner.user));
    assert.doesNotMatch(JSON.stringify(response.body), /transactionPin|idempotencyPayload|idempotencyKey/);
    const scope = { company: tenant.id };
    assert.equal(await op.model.countDocuments(scope), 1);
    assert.equal(await op.model.countDocuments({ ...scope, idempotencyKey: key }), 1);
    assert.equal(await AccountOperation.countDocuments(scope), op.kind === "collection" ? 1 : 0);
    assert.equal((await CompanyMembership.findById(op.account(f).id)).balance, 100_000 + op.delta);
    assert.equal(await Receipt.countDocuments(scope), 0);
    await assertJournal(tenant, op.delta ? 2 : 0);

    const independent = result(await submit({
      idempotencyKey: intentKey(tenant, owner, op.kind),
      ...(op.kind === "transaction" ? { approval: { ...op.fields(f).approval, rate: 99_000 } } : {}),
      ...(op.kind === "collection" ? { approval: {
        ...op.fields(f).approval, rate: 99_000, rateUpdatedAt: nextRate.updatedAt.toISOString(), payoutAmount: 8282,
      } } : {}),
    }).expect(201));
    assert.notEqual(independent.id, first.id);
    assert.notEqual(independent.transactionCode ?? independent.deliveryCode, first.transactionCode ?? first.deliveryCode);
    assert.equal(await op.model.countDocuments(scope), 2);
    assert.equal((await CompanyMembership.findById(op.account(f).id)).balance, 100_000 + 2 * op.delta);
    await assertJournal(tenant, op.delta ? 4 : 0);
  });

  test(op.kind + " recovery and replay are bound to the company, creator and operation", async () => {
    const f = await financialFixture();
    const owner = op.owner(f);
    const key = intentKey(f.tenant, owner, op.kind);
    const submit = (user, tenant, idempotencyKey) => user.call(tenant.id, "post", op.path)
      .send({ ...op.fields(f), beneficiaryName: "Test R08", idempotencyKey });
    const read = (user, tenant) => user.call(tenant.id, "get", op.path + "/intent").set("Idempotency-Key", key);
    const missing = await read(owner, f.tenant).expect(404);
    assert.equal(missing.body.errorCode, "FINANCIAL_INTENT_NOT_FOUND");
    await submit(owner, f.tenant, key).expect(201);
    const other = await actor();
    const second = await company(f.manager, { transferWorkflows: ["correspondent_collection"] });
    await join(other, f.tenant, op.role);
    await join(owner, second, op.role);
    for (const [user, tenant] of [[other, f.tenant], [owner, second]]) {
      const denied = await read(user, tenant).expect(404);
      assert.equal(denied.body.errorCode, missing.body.errorCode);
      const replay = await submit(user, tenant, key).expect(409);
      assert.equal(replay.body.errorCode, "FINANCIAL_INTENT_SCOPE_MISMATCH");
    }
    await submit(owner, f.tenant, intentKey(f.tenant, owner, "wrong-operation")).expect(409);
    await CompanyMembership.updateOne({ company: f.tenant.id, user: owner.user }, { status: "suspended" });
    await read(owner, f.tenant).expect(403);
    await submit(owner, f.tenant, key).expect(403);
    assert.equal(await op.model.countDocuments({ company: f.tenant.id }), 1);
    assert.equal(await op.model.countDocuments({ company: second.id }), 0);
  });
}

test("payment recovery is read-only, returns one receipt and forbids a second manager's replay", async () => {
  const { manager, partner, tenant } = await financialFixture();
  const other = await actor();
  await join(other, tenant, "manager");
  const created = await partner.call(tenant.id, "post", "/transactions").send({
    approval: { rate: 82_000, partnerCurrency: "FCFA", partnerAmount: 5000 },
    inputAmount: 5000, inputCurrency: "FCFA", beneficiaryName: "Test R08",
    idempotencyKey: intentKey(tenant, partner, "transaction"),
  }).expect(201);
  const { transactionCode, id } = created.body.data.transaction;
  const resolve = user => user.call(tenant.id, "get", "/transactions/payment/" + transactionCode);
  const pay = user => user.call(tenant.id, "post", "/transactions/pay/" + transactionCode).send({});
  const pending = await resolve(manager).expect(200);
  assert.equal(pending.body.data.transaction.status, "pending");
  assert.equal(pending.body.data.receipt, null);
  await resolve(partner).expect(403);
  const paid = await pay(manager).expect(200);
  for (let i = 0; i < 5; i++) {
    const result = await resolve(manager).expect(200).expect("Cache-Control", /no-store/);
    assert.deepEqual(result.body.data, paid.body.data);
    assert.equal(result.body.data.receipt.transaction, id);
    const retry = await pay(manager).expect(200);
    assert.equal(retry.body.data.receipt.id, paid.body.data.receipt.id);
  }
  await resolve(other).expect(404);
  await pay(other).expect(409);
  assert.equal((await Company.findById(tenant.id)).balance, 95_000);
  assert.equal(await Receipt.countDocuments({ company: tenant.id }), 1);
  await assertJournal(tenant, 6);
});

test("generated withdrawal references support confirmation and cancellation by code", async () => {
  const { tenant, manager, correspondent, held } = await financialFixture();
  const path = "/correspondent-deliveries";
  const create = async () => {
    const result = await manager.call(tenant.id, "post", path).send({
      amount: 20_000, currency: "GNF", transactionPin: pin, correspondentMembershipId: held.id,
      beneficiaryName: "Test R08", idempotencyKey: intentKey(tenant, manager, "withdrawal"),
    }).expect(201);
    return result.body.data;
  };
  const one = await create();
  const two = await create();
  const target = path + "/" + one.deliveryCode;
  const read = await correspondent.call(tenant.id, "get", target).expect(200);
  assert.equal(read.body.data.id, one.id);
  const confirmed = await correspondent.call(tenant.id, "post", target + "/confirm").send({
    transactionPin: pin, confirmationVersion: read.body.data.confirmationVersion,
  }).expect(200);
  assert.equal(confirmed.body.data.status, "confirmed");
  const canceled = await manager.call(tenant.id, "post", path + "/" + two.deliveryCode + "/cancel")
    .send({ transactionPin: pin }).expect(200);
  assert.equal(canceled.body.data.status, "canceled");
  assert.equal((await CompanyMembership.findById(held.id)).balance, 80_000);
  await assertJournal(tenant, 2);
  // The audit listener writes after the response. Wait for it before closing MongoDB.
  const filter = { companyId: tenant.id, userId: manager.user, action: "CORRESPONDENT_DELIVERY_CANCEL" };
  for (let i = 0; i < 50 && !(await AuditLog.exists(filter)); i += 1) await delay(20);
  assert.equal((await AuditLog.findOne(filter)).targetCode, two.deliveryCode);
});

for (const op of operations) {
  test(op.kind + " closes only the author's missing intent and prevents delayed execution", async () => {
    const f = await financialFixture();
    const { tenant } = f;
    const owner = op.owner(f);
    const key = intentKey(tenant, owner, op.kind);
    const close = (actor, k = key) => actor.call(tenant.id, "post", op.path + "/intent/close")
      .set("Idempotency-Key", k).send({ confirm: true });
    const submit = k => owner.call(tenant.id, "post", op.path)
      .send({ ...op.fields(f), beneficiaryName: "Test R08.1", idempotencyKey: k });
    for (let i = 0; i < 3; ++i) {
      await owner.call(tenant.id, "get", op.path + "/intent").set("Idempotency-Key", key).expect(404);
    }
    const other = await actor();
    await join(other, tenant, op.role);
    await close(other).expect(404);
    await close(owner, "legacy").expect(400);
    await owner.call(tenant.id, "post", op.path + "/intent/close")
      .set("Idempotency-Key", key).send({}).expect(400);
    for (const res of await Promise.all([close(owner), close(owner)])) {
      assert.equal(res.status, 200);
      assert.deepEqual(res.body.data, { closed: true, intentId: key.split(".")[1] });
    }
    const late = await submit(key).expect(409);
    assert.equal(late.body.errorCode, "FINANCIAL_INTENT_CLOSED");
    assert.equal(await op.model.countDocuments({ company: tenant.id }), 0);
    assert.equal((await CompanyMembership.findById(op.account(f).id)).balance, 100_000);
    await assertJournal(tenant, 0);
    assert.equal(await AuditLog.countDocuments({
      companyId: tenant.id, userId: owner.user, collectionName: "FinancialIntentClosure",
    }), 1);
    const next = intentKey(tenant, owner, op.kind);
    await submit(next).expect(201);
    await close(owner, next).expect(409);
    await submit(next).expect(201);
    assert.equal((await CompanyMembership.findById(op.account(f).id)).balance, 100_000 + op.delta);
  });

  test(op.kind + " creation racing with explicit closure has only one winner", async () => {
    const f = await financialFixture();
    const { tenant } = f;
    const owner = op.owner(f);
    const key = intentKey(tenant, owner, op.kind);
    const submit = () => owner.call(tenant.id, "post", op.path)
      .send({ ...op.fields(f), beneficiaryName: "Race R08.1", idempotencyKey: key });
    const [posted, closed] = await Promise.all([
      submit(), owner.call(tenant.id, "post", op.path + "/intent/close")
        .set("Idempotency-Key", key).send({ confirm: true }),
    ]);
    const created = posted.status === 201;
    assert.deepEqual([posted.status, closed.status], created ? [201, 409] : [409, 200]);
    await submit().expect(posted.status);
    assert.equal(await op.model.countDocuments({ company: tenant.id }), Number(created));
    assert.equal((await CompanyMembership.findById(op.account(f).id)).balance, 100_000 + (created ? op.delta : 0));
    await assertJournal(tenant, created && op.delta ? 2 : 0);
  });
}
