import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import QRCode from "qrcode";
import receiptRouter from "../routes/receiptRoute.js";

import { errorHandler } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import CorrespondentCollection from "../models/CorrespondentCollection.js";
import CorrespondentReceipt from "../models/CorrespondentReceipt.js";
import {
  approveCorrespondentModificationRequest, createCorrespondentCollectionModificationRequest,
} from "../services/correspondentModificationRequest.service.js";
import LedgerEntry from "../models/LedgerEntry.js";
import User from "../models/User.js";
import router from "../routes/correspondentCollectionRoute.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import { getAccountBalance } from "../services/ledger.service.js";
import { hashPin } from "../utils/hashPin.js";

const path = "/api/v1/correspondent-collections";
const app = express().use(express.json()).use(path, router)
  .use("/api/v1/receipts", receiptRouter).use(errorHandler);
const pin = String(randomInt(100000, 1000000));
let replica, manager, partner;

before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  const transactionPinHash = await hashPin(pin);
  [manager, partner] = await User.create(["manager", "partner"].map((name) => ({
    firstName: name, lastName: "Test", email: name + "@example.test",
    password: randomBytes(32).toString("hex"), isVerified: true, transactionPinHash,
  })));
});

after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

async function fixture({ cash = 50_000_000, baseCurrency = "FCFA" } = {}) {
  const company = await Company.create({
    name: "Test", address: "Test", contact: "Test", code: String(new mongoose.Types.ObjectId()),
    baseCurrency, manager: manager._id, transferWorkflows: ["correspondent_collection"],
  });
  const companyId = company._id;
  const scope = { company: companyId };
  const [, membership] = await CompanyMembership.create([
    { ...scope, user: manager._id, role: "manager", currency: baseCurrency },
    { ...scope, user: partner._id, role: "partner", currency: "GNF" },
  ]);
  const offer = await CompanyExchangeRate.create({
    ...scope, rate: 82000, from: "FCFA", to: "GNF", setBy: manager._id,
  });
  await createCompanyCashDeposit({
    companyId, userId: manager._id,
    payload: { amount: cash, currency: baseCurrency, method: "cash", idempotencyKey: "initial" },
  });

  function post(user, suffix, body = {}) {
    const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
    return request(app).post(path + suffix)
      .set("Authorization", "Bearer " + token).set("x-company-id", company.id)
      .send({ ...body, transactionPin: pin });
  }

  const cashLedger = () => getAccountBalance({ companyId, accountCode: "COMPANY_CASH", currency: baseCurrency });
  const balance = async () => (await Company.findById(companyId)).balance;
  const held = async () => (await CompanyMembership.findById(membership._id)).balance;
  const entries = () => LedgerEntry.find(scope).sort({ _id: 1 }).lean();

  assert.equal(await balance(), cash);
  assert.equal(await cashLedger(), cash);
  assert.equal(await held(), 0);
  const created = await post(partner, "", {
    approval: {
      companyId: company.id, rate: 82000, rateUpdatedAt: offer.updatedAt.toISOString(),
      inputSide: "account", conversionDirection: "GNF_TO_FCFA",
      amount: 328_000_000, currency: "GNF", payoutAmount: 20_000_000, payoutCurrency: "FCFA",
    },
    amount: 328_000_000, currency: "GNF", beneficiaryName: "Kadidia",
    beneficiaryPhone: "+22370000000", idempotencyKey: "create-27e",
  }).expect(201);
  const { transactionCode, payoutAmount, payoutCurrency } = created.body.data;
  assert.deepEqual([payoutAmount, payoutCurrency], [20_000_000, "FCFA"]);
  const collection = await CorrespondentCollection.findOne({ ...scope, transactionCode }).lean();
  assert.equal(collection.status, "pending");
  const original = await entries();
  const current = () => CorrespondentCollection.findById(collection._id).lean();
  const version = created.body.data.confirmationVersion;
  const pay = (confirmationVersion = version) => post(manager, "/" + transactionCode + "/pay", { confirmationVersion });
  const payById = (confirmationVersion = version) => post(manager, "/id/" + collection._id + "/pay", { confirmationVersion });
  const lookup = async () => {
    const token = jwt.sign({ sub: manager.id, tokenVersion: manager.tokenVersion }, process.env.JWT_SECRET);
    const response = await request(app).get(path + "/" + transactionCode)
      .set("Authorization", "Bearer " + token).set("x-company-id", company.id).expect(200);
    return response.body.data;
  };
  async function correct(requestedValues) {
    const edit = await createCorrespondentCollectionModificationRequest({
      companyId, membershipId: membership._id, role: "partner", userId: partner._id,
      collectionId: collection._id, payload: { requestedValues, reason: "Correction" },
    });
    const mgr = await CompanyMembership.findOne({ ...scope, user: manager._id });
    await approveCorrespondentModificationRequest({
      companyId, membershipId: mgr._id, userId: manager._id, role: "manager", requestId: edit._id,
    });
  }

  async function unchanged() {
    assert.equal(await balance(), cash);
    assert.equal(await cashLedger(), cash);
    assert.equal(await held(), 328_000_000);
    assert.deepEqual(await entries(), original);
    assert.deepEqual(await current(), collection);
  }

  async function paidOnce(expectedCash) {
    const saved = await current();
    assert.equal(saved.status, "paid");
    assert.ok(saved.paidBy.equals(manager._id));
    assert.equal(await balance(), expectedCash);
    assert.equal(await cashLedger(), expectedCash);
    assert.equal(await held(), 328_000_000);
    assert.equal(await getAccountBalance({
      companyId, accountCode: "PARTNER_BALANCE", membershipId: membership._id, currency: "GNF",
    }), -328_000_000);
    const rows = await entries();
    assert.deepEqual(rows.slice(0, original.length), original);
    const payment = rows.slice(original.length);
    assert.equal(payment.length, 2);
    for (const row of payment) {
      assert.ok(row.correspondentCollection.equals(collection._id));
      assert.ok(row.createdBy.equals(manager._id));
      assert.equal(row.currency, "FCFA");
    }
    assert.deepEqual(payment.map(({ accountCode, debit, credit }) => [accountCode, debit, credit]).sort(), [
      ["COMPANY_CASH", 0, 20_000_000],
      ["FX_POSITION", 20_000_000, 0],
    ]);
    return { saved, rows };
  }

  await unchanged();
  const receipt = (user = manager, id = collection._id) => {
    const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
    return request(app).post(path + "/id/" + id + "/receipt")
      .set("Authorization", "Bearer " + token).set("x-company-id", company.id);
  };
  return { companyId, id: collection._id, receipt, pay, payById, paidOnce, unchanged,
    lookup, correct, balance, entries, held, current };
}

for (const method of ["pay", "payById"]) {
  test("27E.7 " + method + " rejects missing and stale confirmations before posting", async () => {
    const f = await fixture();
    const initial = await f.lookup();
    await f[method](null).expect(409);
    await f.unchanged();
    await f.correct({ payoutAmount: 25_000_000 });
    const changed = await f.lookup();
    const journal = await f.entries();
    const stale = await f[method](initial.confirmationVersion).expect(409);
    assert.equal(stale.body.errorCode, "CONFIRMATION_STALE");
    await f.correct({ beneficiaryName: "Fatou" });
    await f[method](changed.confirmationVersion).expect(409);
    assert.equal((await f.current()).status, "pending");
    assert.equal(await f.balance(), 50_000_000);
    assert.equal(await f.held(), 328_000_000);
    assert.deepEqual(await f.entries(), journal);
    assert.equal(await CorrespondentReceipt.countDocuments({ _id: f.id }), 0);
    const fresh = await f.lookup();
    assert.equal(fresh.beneficiaryName, "Fatou");
    assert.equal(fresh.payoutAmount, 25_000_000);
    await f[method](fresh.confirmationVersion).expect(200);
    await f[method](fresh.confirmationVersion).expect(400);
    assert.equal(await f.balance(), 25_000_000);
    assert.equal((await f.entries()).length, journal.length + 2);
    assert.equal(await CorrespondentReceipt.countDocuments({ _id: f.id }), 1);
  });
}

test("AT-27E-05: manager reprints the same verifiable PDF without posting again", async (t) => {
  const f = await fixture();
  const other = await fixture();
  await f.receipt().expect(409);
  const qr = t.mock.method(QRCode, "toDataURL");
  await f.pay().expect(200);
  const paid = await f.paidOnce(30_000_000);
  assert.equal(qr.mock.callCount(), 1);
  const verify = new URL(qr.mock.calls[0].arguments[0]).pathname;
  await request(app).get(verify).expect(200, { success: true, valid: true });
  await request(app).get(verify + "x").expect(404);
  await f.receipt(partner).expect(403);
  await other.receipt(manager, f.id).expect(404);
  const first = await f.receipt().expect(200).expect("Content-Type", /pdf/).expect("Cache-Control", /no-store/);
  assert.equal(first.body.subarray(0, 5).toString(), "%PDF-");
  assert.deepEqual((await f.receipt().expect(200)).body, first.body);
  assert.equal(qr.mock.callCount(), 1);
  assert.deepEqual(await f.paidOnce(30_000_000), paid);
  await other.unchanged();
});

test("historical first editions race safely and become invalid if the payment changes", async (t) => {
  const f = await fixture();
  await f.payById().expect(200);
  const paid = await f.paidOnce(30_000_000);
  await CorrespondentReceipt.deleteOne({ _id: f.id });
  const qr = t.mock.method(QRCode, "toDataURL");
  const copies = await Promise.all([f.receipt().expect(200), f.receipt().expect(200)]);
  assert.deepEqual(copies[0].body, copies[1].body);
  assert.equal(await CorrespondentReceipt.countDocuments({ company: f.companyId }), 1);
  assert.deepEqual(await f.paidOnce(30_000_000), paid);
  const paths = qr.mock.calls.map(call => new URL(call.arguments[0]).pathname);
  const checks = await Promise.all(paths.map(url => request(app).get(url)));
  assert.equal(checks.filter(r => r.status === 200).length, 1);
  await CorrespondentCollection.updateOne({ _id: f.id }, { $inc: { payoutAmount: 1 } });
  for (const url of paths) await request(app).get(url).expect(404);
  await f.receipt().expect(409);
});

test("receipt write failure rolls back the payment, cash and journal", async (t) => {
  const f = await fixture();
  const write = t.mock.method(CorrespondentReceipt, "create", async () => {
    throw new Error("Simulated receipt failure");
  });
  await f.payById().expect(500);
  await f.unchanged();
  write.mock.restore();
  await f.payById().expect(200);
  await f.paidOnce(30_000_000);
  await f.receipt().expect(200);
});

test("AT-27E-01: paying by code reduces cash once from 50M to 30M and preserves 328M GNF", async () => {
  const f = await fixture();
  const other = await fixture();
  await f.pay().expect(200);
  const paid = await f.paidOnce(30_000_000);
  const retry = await f.pay().expect(400);
  assert.equal(retry.body.errorCode, "CORRESPONDENT_COLLECTION_PAY_NOT_ALLOWED");
  assert.deepEqual(await f.paidOnce(30_000_000), paid);
  await other.unchanged();
});

test("concurrent code and ID confirmations commit one payout, even with exact cash", async () => {
  const f = await fixture({ cash: 20_000_000 });
  const responses = await Promise.all([f.pay(), f.payById()]);
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 400]);
  await f.paidOnce(0);
});

test("insufficient cash leaves the collection pending and the journal unchanged", async () => {
  const f = await fixture({ cash: 19_000_000 });
  const response = await f.pay().expect(400);
  assert.equal(response.body.errorCode, "INSUFFICIENT_COMPANY_BALANCE");
  await f.unchanged();
});

test("an FCFA payout cannot debit a GNF cash balance", async () => {
  const f = await fixture({ baseCurrency: "GNF" });
  const response = await f.payById().expect(400);
  assert.equal(response.body.errorCode, "PAYOUT_CURRENCY_MISMATCH");
  await f.unchanged();
});

test("journal insertion failure rolls back both cash and status, allowing a clean retry", async () => {
  const f = await fixture();
  const db = mongoose.connection.db;
  const collMod = LedgerEntry.collection.name;
  await db.command({ collMod, validator: { company: { $ne: f.companyId } } });
  try {
    await f.pay().expect(500);
    await f.unchanged();
  } finally {
    await db.command({ collMod, validator: {} });
  }
  await f.pay().expect(200);
  await f.paidOnce(30_000_000);
});
