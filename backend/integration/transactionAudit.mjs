import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import bcrypt from "bcrypt";
import express from "express";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import AuditLog from "../models/AuditLog.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import auditRoutes from "../routes/auditTimelineRoute.js";
import transactionRoutes from "../routes/transactionRoute.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import { getAccountBalance, writeJournalEntries } from "../services/ledger.service.js";

const app = express();
app.use(express.json());
app.use("/transactions", transactionRoutes);
app.use("/audit-logs", auditRoutes);
app.use(errorHandler);

const id = () => new mongoose.Types.ObjectId();
const pin = String(randomInt(100000, 1000000));
let replica;
before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: {
      count: 1,
      args: ["--wiredTigerCacheSizeGB", "0.25", ...(process.platform === "win32" ? [] : ["--nounixsocket"])],
    },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
});

after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

async function fixture() {
  async function actor(role) {
    const user = await User.create({
      firstName: "Audit", lastName: role, email: id() + "@example.test",
      isVerified: true, password: randomBytes(32).toString("hex"),
      transactionPinHash: await bcrypt.hash(pin, 4),
    });
    const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
    return { id: user._id, authorize: req => req.set("Authorization", "Bearer " + token) };
  }
  const manager = await actor("Manager");
  const partner = await actor("Partner");
  const company = await Company.create({
    name: "Test", address: "Test", contact: "Test", code: String(id()),
    manager: manager.id, baseCurrency: "FCFA",
  });
  const companyId = company._id;
  await CompanyMembership.create({ company: companyId, user: manager.id, role: "manager", currency: "FCFA" });
  const membership = await CompanyMembership.create({
    company: companyId, user: partner.id, role: "partner", currency: "FCFA", balance: 30000,
  });
  await CompanyExchangeRate.create({ company: companyId, rate: 82000, from: "FCFA", to: "GNF", setBy: manager.id });
  await createCompanyCashDeposit({
    companyId, userId: manager.id, payload: { amount: 50000, currency: "FCFA", method: "cash", idempotencyKey: "cash" },
  });
  await writeJournalEntries({
    companyId, userId: manager.id,
    entries: [
      { accountCode: "OPENING_BALANCE", currency: "FCFA", debit: 30000 },
      { accountCode: "PARTNER_BALANCE", membership: membership._id, currency: "FCFA", credit: 30000 },
    ],
  });
  const payload = {
    inputAmount: 12500, inputCurrency: "FCFA", beneficiaryName: "Test", idempotencyKey: randomUUID(),
    approval: { rate: 82000, partnerCurrency: "FCFA", partnerAmount: 12500 },
  };
  const call = (actor, method, path) => actor.authorize(request(app)[method](path)).set("x-company-id", company.id);
  const create = (extra = {}) => call(partner, "post", "/transactions").send({ ...payload, ...extra });
  const log = async (query = {}) => {
    const res = await call(manager, "get", "/audit-logs").query(query).expect(200);
    assert.ok(!JSON.stringify(res.body).includes(payload.idempotencyKey));
    return res.body.data;
  };
  async function balances(expectedPartner, expectedCompany) {
    assert.equal((await Company.findById(companyId)).balance, expectedCompany);
    assert.equal((await CompanyMembership.findById(membership._id)).balance, expectedPartner);
    const scope = { companyId, currency: "FCFA" };
    assert.equal(await getAccountBalance({ ...scope, accountCode: "COMPANY_CASH" }), expectedCompany);
    assert.equal(await getAccountBalance({
      ...scope, accountCode: "PARTNER_BALANCE", membershipId: membership._id,
    }), -expectedPartner);
  }
  const managerCall = (path, body = {}) => call(manager, "post", "/transactions/" + path).send(body);
  return { companyId, manager, partner, create, call, log, balances, managerCall };
}

test("one HTTP creation and five concurrent replays retain six distinct attempts and one journal entry pair", async () => {
  const f = await fixture();
  const results = await Promise.all(Array.from({ length: 6 }, () => f.create().expect(201)));
  const search = results[0].body.data.transaction.transactionCode;
  assert.ok(results.every(r => r.body.data.transaction.transactionCode === search));
  const { logs, summary } = await f.log({ search });
  assert.equal(summary.total, 6);
  assert.equal(new Set(logs.map(l => l.id)).size, 6);
  const recorded = logs.filter(l => l.outcome === "recorded");
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].entries.length, 2);
  assert.equal(logs.filter(l => l.outcome === "replay" && !l.entries).length, 5);
  assert.equal((await f.log({ search, outcome: "replay" })).summary.total, 5);
  assert.equal((await f.log({ search, outcome: "recorded" })).summary.total, 1);
  assert.equal(await Transaction.countDocuments({ company: f.companyId }), 1);
  assert.equal(await LedgerEntry.countDocuments({ company: f.companyId, transaction: { $exists: true } }), 2);
  await f.balances(17500, 50000);
  const second = await f.create({ idempotencyKey: randomUUID() }).expect(201);
  assert.notEqual(second.body.data.transaction.transactionCode, search);
  assert.equal((await f.log({ outcome: "recorded" })).summary.total, 2);
  await f.balances(5000, 50000);
  await f.call(f.partner, "get", "/audit-logs").expect(403);
});

test("payment replays do not duplicate receipts and reversal shows the six true counter-entries", async () => {
  const f = await fixture();
  const tx = (await f.create().expect(201)).body.data.transaction;
  const search = tx.transactionCode;
  const pay = () => f.managerCall("pay/" + search).expect(200);
  const [a, b] = await Promise.all([pay(), pay()]);
  assert.equal(a.body.data.receipt.id, b.body.data.receipt.id);
  await f.balances(17500, 37500);
  const payments = (await f.log({ search, action: "TRANSACTION_PAY" })).logs;
  assert.deepEqual(payments.map(l => l.outcome).sort(), ["recorded", "replay"]);
  assert.equal(payments.find(l => l.outcome === "recorded").details.receiptNumber, a.body.data.receipt.receiptNumber);
  await f.managerCall(search + "/reverse", { transactionPin: pin }).expect(200);
  await f.managerCall(search + "/reverse", { transactionPin: pin }).expect(400);
  await f.balances(30000, 50000);
  const { logs } = await f.log({ search, outcome: "recorded" });
  const lines = logs.flatMap(l => l.entries);
  const pick = action => logs.find(l => l.action === action).entries;
  assert.equal(pick("TRANSACTION_CREATE").length, 2);
  assert.equal(pick("TRANSACTION_PAY").length, 4);
  assert.equal(pick("TRANSACTION_REVERSE").length, 6);
  assert.equal(await Receipt.countDocuments({ transaction: tx.id }), 1);
  const rows = await LedgerEntry.find({ transaction: tx.id }).lean();
  const key = line => [line.accountCode, line.currency, line.debit, line.credit].join("/");
  assert.deepEqual(lines.map(key).sort(), rows.map(key).sort());
  assert.equal((await f.log({ search, outcome: "rejected" })).summary.total, 1);
  assert.equal(await AuditLog.countDocuments({ companyId: f.companyId, "details.transactionPin": { $exists: true } }), 0);
});

test("insufficient funds are a rejection without a fabricated transaction and a cancellation has its own entries", async () => {
  const f = await fixture();
  await f.create({
    inputAmount: 40000, approval: { rate: 82000, partnerCurrency: "FCFA", partnerAmount: 40000 },
  }).expect(400);
  await f.balances(30000, 50000);
  const search = (await f.create().expect(201)).body.data.transaction.transactionCode;
  await f.call(f.manager, "put", "/transactions/" + search + "/cancel").send({}).expect(200);
  const { logs } = await f.log({ outcome: "rejected" });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].targetId, undefined);
  assert.equal(logs[0].targetCode, undefined);
  assert.equal(logs[0].entries, undefined);
  const canceled = await f.log({ action: "TRANSACTION_CANCEL", search });
  assert.equal(canceled.logs[0].entries.length, 2);
  await f.balances(30000, 50000);
});

test("failure to bind evidence aborts the posting and leaves an uncertain attempt", async () => {
  const f = await fixture();
  const collMod = AuditLog.collection.name;
  const db = mongoose.connection.db;
  await db.command({ collMod, validator: { outcome: { $ne: "recorded" } } });
  try {
    await f.create().expect(500);
    for (let i = 0; i < 30 && !(await AuditLog.exists({ companyId: f.companyId, outcome: "unknown" })); i++) await wait(20);
    const { logs } = await f.log({ outcome: "unknown" });
    assert.equal(logs.length, 1);
    assert.equal(logs[0].entries, undefined);
    await f.balances(30000, 50000);
    assert.equal(await Transaction.countDocuments({ company: f.companyId }), 0);
  } finally {
    await db.command({ collMod, validator: {} });
  }
});

test("a payment cannot borrow creation rows or show incomplete evidence from its own transaction", async () => {
  const f = await fixture();
  const tx = (await f.create().expect(201)).body.data.transaction;
  const search = tx.transactionCode;
  await f.managerCall("pay/" + search).expect(200);
  const payment = await AuditLog.findOne({ targetId: tx.id, action: "TRANSACTION_PAY" });
  const creation = await AuditLog.findOne({ targetId: tx.id, action: "TRANSACTION_CREATE" });
  for (const ids of [creation.ledgerEntryIds, payment.ledgerEntryIds.slice(0, 2)]) {
    await AuditLog.updateOne({ _id: payment._id }, { $set: { ledgerEntryIds: ids } });
    const { logs } = await f.log({ search });
    const row = logs.find(l => l.action === "TRANSACTION_PAY");
    assert.equal(row.outcome, "unknown");
    assert.equal(row.entries, undefined);
    assert.equal(logs.find(l => l.action === "TRANSACTION_CREATE").outcome, "recorded");
  }
  await f.balances(17500, 37500);
});

test("legacy rows remain distinct and the timeline refuses cross-company and wrong-transaction ledger pointers", async () => {
  const f = await fixture();
  const other = await fixture();
  const search = (await f.create().expect(201)).body.data.transaction.transactionCode;
  const foreign = (await other.create().expect(201)).body.data.transaction;
  const second = (await f.create({ idempotencyKey: randomUUID() }).expect(201)).body.data.transaction;
  const victim = await Transaction.findOne({ company: f.companyId, transactionCode: search });
  const historical = {
    companyId: f.companyId, userId: f.partner.id, targetId: victim._id, targetCode: search,
    action: "TRANSACTION_CREATE", collectionName: "Transaction",
  };
  await AuditLog.create([historical, historical]);
  const legacy = await f.log({ search, outcome: "legacy" });
  assert.equal(legacy.logs.length, 2);
  assert.ok(legacy.logs.every(l => l.outcome === "legacy" && !l.entries));
  assert.equal((await f.log({ search: foreign.transactionCode })).summary.total, 0);
  const foreignIds = await LedgerEntry.find({ transaction: { $in: [foreign.id, second.id] } }).distinct("_id");
  await AuditLog.updateOne({ targetId: victim._id, outcome: "recorded" }, { $set: { ledgerEntryIds: foreignIds } });
  const row = (await f.log({ search })).logs.find(l => l.outcome !== "legacy");
  assert.equal(row.outcome, "unknown");
  assert.equal(row.entries, undefined);
  assert.equal(await AuditLog.countDocuments({ targetId: victim._id }), 3);
});
