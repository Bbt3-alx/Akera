import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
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
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import accountRoutes from "../routes/accountOperationRoute.js";
import cashRoutes from "../routes/companyCashRoute.js";
import transactionRoutes from "../routes/transactionRoute.js";

const app = express();
app.use(express.json());
app.use("/transactions", transactionRoutes);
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
