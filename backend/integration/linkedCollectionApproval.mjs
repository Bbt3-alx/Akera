import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { after, before, test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import AuditLog from "../models/AuditLog.js";
import AccountOperation from "../models/AccountOperation.js";
import Company from "../models/Company.js";
import CompanyMembership from "../models/CompanyMembership.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import routes from "../routes/transactionRoute.js";
import { upsertCompanyExchangeRate } from "../services/companyExchangeRate.service.js";

const campaign = randomUUID();
const app = express();
app.use(express.json());
app.use("/transactions", routes);
app.use(errorHandler);
const fingerprint = key => createHash("sha256").update(key).digest("hex").slice(0, 16);
let replica;
before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  replica = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 60000 }],
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
});
after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

async function fixture(code, currency = "GNF") {
  const user = await User.create({
    firstName: "Test", lastName: "Person", isVerified: true,
    email: randomUUID() + "@example.test", password: randomBytes(32).toString("hex"),
  });
  const payoutCurrency = currency === "GNF" ? "FCFA" : "GNF";
  const tenant = await Company.create({
    name: code, code, contact: "Test", address: "Test", baseCurrency: payoutCurrency,
    manager: new mongoose.Types.ObjectId(),
  });
  const company = tenant._id;
  await CompanyMembership.create({ company, user: tenant.manager, role: "manager", currency: payoutCurrency });
  const partner = await CompanyMembership.create({ company, user: user._id, role: "partner", currency, balance: 0 });
  const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  const key = randomUUID();
  const fields = { beneficiaryName: "Test", collectedAmount: 82000, collectedCurrency: currency, idempotencyKey: key };
  const requests = [];
  async function submit(payload) {
    const response = await request(app).post("/transactions/collections")
      .set("Authorization", "Bearer " + token).set("x-company-id", tenant.id).send(payload);
    const { approval } = payload;
    requests.push({
      intent: fingerprint(payload.idempotencyKey), input: payload.collectedAmount, currency,
      approval: approval && { ...approval, companyId: approval.companyId === tenant.id ? code : "different" },
      status: response.status, error: response.body.errorCode,
      result: response.body.data?.transaction?.transactionCode,
    });
    if (response.status === 201) {
      // The legacy HTTP middleware writes one access audit on response finish.
      // Do not disconnect a disposable replica while that write is in flight.
      const expected = requests.filter(r => r.status === 201).length;
      const deadline = Date.now() + 5000;
      while (await AuditLog.countDocuments({ companyId: company }) < expected) {
        assert.ok(Date.now() < deadline, "Missing HTTP audit");
        await wait(10);
      }
    }
    return response.status;
  }
  async function edit(rate) {
    return upsertCompanyExchangeRate({
      companyId: company, userId: tenant.manager, role: "manager", payload: { rate },
    });
  }
  function agreement(offer, amount, payoutAmount) {
    return {
      companyId: tenant.id, rate: offer.rate, rateUpdatedAt: offer.updatedAt.toISOString(),
      amount, currency, payoutAmount, payoutCurrency, inputSide: "account",
      conversionDirection: currency + "_TO_" + payoutCurrency,
    };
  }
  async function snapshot() {
    const rows = await Transaction.find({ company }).sort({ _id: 1 }).lean();
    const operations = await AccountOperation.find({ company }).sort({ _id: 1 }).lean();
    const ledger = await LedgerEntry.find({ company }).sort({ _id: 1 }).lean();
    const byOperation = new Map(operations.map(o => [String(o._id), fingerprint(o.idempotencyKey)]));
    return {
      company: code, currency, payoutCurrency,
      partner: (await CompanyMembership.findById(partner._id)).balance,
      cash: (await Company.findById(company)).balance,
      receipts: await Receipt.countDocuments({ company }),
      transactions: rows.map(r => ({
        intent: fingerprint(r.idempotencyKey), code: r.transactionCode, status: r.status,
        input: r.inputAmount, amount: r.partnerAmount, currency: r.partnerCurrency,
        payoutAmount: r.companyAmount, payoutCurrency: r.companyCurrency,
        rate: r.exchangeRate, approvedRateAt: r.approvedRateAt ?? null,
      })),
      operations: operations.map(o => ({
        intent: fingerprint(o.idempotencyKey), amount: o.amount, currency: o.currency,
        code: rows.find(r => r._id.equals(o.linkedTransaction))?.transactionCode,
      })),
      ledger: ledger.map(e => ({
        intent: byOperation.get(String(e.accountOperation)),
        currency: e.currency, account: e.accountCode, debit: e.debit, credit: e.credit,
      })),
    };
  }
  return { submit, fields, edit, agreement, snapshot, requests };
}

function evidence(scenario, fields) {
  console.log("R11-LINKED " + JSON.stringify({ campaign, scenario, ...fields }));
}

test("R11 linked HTTP collection requires the complete current approval and preserves the committed result", async () => {
  const f = await fixture("L1");
  const offer = await f.edit(82000);
  const approval = f.agreement(offer, 82000, 5000);
  const before = await f.snapshot();
  assert.equal(await f.submit(f.fields), 400);
  for (const changed of [
    { companyId: String(new mongoose.Types.ObjectId()) }, { rate: 82001 },
    { rateUpdatedAt: new Date(0).toISOString() }, { inputSide: "company" },
    { amount: 82001 }, { payoutAmount: 5001 }, { currency: "FCFA" },
    { payoutCurrency: "GNF" }, { conversionDirection: "FCFA_TO_GNF" },
  ]) {
    assert.equal(await f.submit({ ...f.fields, approval: { ...approval, ...changed } }), 409);
  }
  const refused = await f.snapshot();
  assert.deepEqual(refused, before);
  assert.equal(await f.submit({ ...f.fields, approval }), 201);
  const after = await f.snapshot();
  assert.equal(after.partner, 82000);
  assert.equal(after.transactions[0].payoutAmount, 5000);
  assert.equal(after.transactions[0].approvedRateAt.toISOString(), approval.rateUpdatedAt);
  assert.equal(after.ledger.length, 2);
  await f.edit(80000);
  // No new approval is needed to retrieve the exact previously accepted order.
  assert.equal(await f.submit(f.fields), 201);
  assert.equal(await f.submit({ ...f.fields, collectedAmount: 83000 }), 409);
  const replay = await f.snapshot();
  assert.deepEqual(replay, after);
  evidence("linked-approval", { requests: f.requests, before, refused, after, replay });
});

test("R11 linked HTTP deposit rechecks the rate after a code collision before any credit", async t => {
  const f = await fixture("L2");
  const offer = await f.edit(82000);
  const approval = f.agreement(offer, 82000, 5000);
  assert.equal(await f.submit({ ...f.fields, approval }), 201);
  const before = await f.snapshot();
  const request = { ...f.fields, idempotencyKey: randomUUID() };
  const create = Transaction.create;
  let next, attempts = 0;
  const hook = t.mock.method(Transaction, "create", async function (docs, options) {
    attempts++;
    docs[0].transactionCode = before.transactions[0].code;
    try {
      return await create.call(this, docs, options);
    } catch (error) {
      assert.equal(error.code, 11000);
      assert.deepEqual(error.keyPattern, { transactionCode: 1 });
      next = await f.edit(80000);
      throw error;
    }
  });
  assert.equal(await f.submit({ ...request, approval }), 409);
  hook.mock.restore();
  assert.equal(attempts, 1);
  assert.equal(f.requests.at(-1).error, "FINANCIAL_TERMS_CHANGED");
  const refused = await f.snapshot();
  assert.deepEqual(refused, before);
  assert.equal(await f.submit({ ...request, approval: f.agreement(next, 82000, 5125) }), 201);
  const after = await f.snapshot();
  assert.deepEqual(after.transactions.map(x => x.payoutAmount), [5000, 5125]);
  assert.equal(after.partner, 164000);
  assert.equal(after.ledger.length, 4);
  evidence("linked-retry", { requests: f.requests, attempts, before, refused, after });
});

test("R11 linked HTTP conversion from FCFA retains exact half-up rounding", async () => {
  const f = await fixture("L3", "FCFA");
  const offer = await f.edit(82500);
  const payload = { ...f.fields, collectedAmount: 1 };
  const before = await f.snapshot();
  assert.equal(await f.submit({ ...payload, approval: f.agreement(offer, 1, 16) }), 409);
  const refused = await f.snapshot();
  assert.deepEqual(refused, before);
  assert.equal(await f.submit({ ...payload, approval: f.agreement(offer, 1, 17) }), 201);
  const after = await f.snapshot();
  assert.equal(after.transactions[0].payoutAmount, 17);
  assert.equal(after.partner, 1);
  assert.equal(after.ledger.length, 2);
  evidence("linked-rounding", { requests: f.requests, before, refused, after });
});
