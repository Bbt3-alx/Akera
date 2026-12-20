import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import AccountOperation from "../models/AccountOperation.js";
import Company from "../models/Company.js";
import CompanyBranding from "../models/CompanyBranding.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import transactionRoutes from "../routes/transactionRoute.js";
import { confirmWithdrawalRequest, createWithdrawalRequest } from "../services/accountOperation.service.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import { getAccountBalance, writeJournalEntries } from "../services/ledger.service.js";
import {
  cancelPendingTransactionService, createTransactionService,
  payTransactionService, reverseCompletedTransactionService,
} from "../services/transaction.service.js";

const app = express();
app.use(express.json());
app.use("/transactions", transactionRoutes);
app.use(errorHandler);

const id = () => new mongoose.Types.ObjectId();
let replica;
before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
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

async function fixture({ reserved = 0, cash = 1500 } = {}) {
  const company = await Company.create({
    name: "Test", address: "Test", contact: "Test", code: String(id()),
    manager: id(), baseCurrency: "FCFA",
  });
  const companyId = company._id;
  const manager = await CompanyMembership.create({
    company: companyId, user: company.manager, role: "manager", currency: "FCFA",
  });
  const partner = await CompanyMembership.create({
    company: companyId, user: id(), role: "partner", currency: "FCFA",
    balance: 5000,
  });
  if (reserved) await CompanyMembership.collection.updateOne({ _id: partner._id }, { $set: { reservedBalance: reserved } });
  await CompanyExchangeRate.create({
    company: companyId, rate: 85000, from: "FCFA", to: "GNF", setBy: manager.user,
  });
  await createCompanyCashDeposit({
    companyId, userId: manager.user,
    payload: { amount: cash, currency: "FCFA", method: "cash", idempotencyKey: "initial" },
  });
  await writeJournalEntries({
    companyId, userId: manager.user, entries: [
      { accountCode: "OPENING_BALANCE", currency: "FCFA", debit: 5000, credit: 0 },
      { accountCode: "PARTNER_BALANCE", membership: partner._id, currency: "FCFA", debit: 0, credit: 5000 },
    ],
  });

  const partnerContext = { companyId, membershipId: partner._id, userId: partner.user };
  const transfer = (key = "tx") => createTransactionService({
    ...partnerContext, payload: {
      approval: { rate: 85000, partnerCurrency: "FCFA", partnerAmount: 1000 },
      inputAmount: 1000, inputCurrency: "FCFA", beneficiaryName: "Test recipient", idempotencyKey: key,
    },
  });
  async function withdrawal() {
    const operation = await createWithdrawalRequest({
      companyId, membershipId: manager._id, userId: manager.user, role: "manager",
      payload: {
        amount: 1000, currency: "FCFA", targetMembershipId: partner.id,
        collectorName: "Test", idempotencyKey: "withdrawal",
      },
    });
    const confirm = () => confirmWithdrawalRequest({
      ...partnerContext, operationCode: operation.operationCode,
    });
    return { operation, confirm };
  }
  async function balances(expectedPartner, expectedCash) {
    const saved = await CompanyMembership.findById(partner._id);
    assert.equal(saved.balance, expectedPartner);
    if (reserved) assert.equal((await CompanyMembership.collection.findOne({ _id: partner._id })).reservedBalance, reserved);
    assert.equal((await Company.findById(companyId)).balance, expectedCash);
    const scope = { companyId, currency: "FCFA" };
    assert.equal(await getAccountBalance({
      ...scope, accountCode: "PARTNER_BALANCE", membershipId: partner._id,
    }), 0 - expectedPartner);
    assert.equal(await getAccountBalance({ ...scope, accountCode: "COMPANY_CASH" }), expectedCash);
    const entries = await LedgerEntry.find({ company: companyId }).lean();
    assert.equal(entries.reduce((net, row) => net + row.debit - row.credit, 0), 0);
  }
  const payment = (tx) => ({ companyId, managerId: manager.user, transactionCode: tx.transactionCode });
  const pay = (tx) => payTransactionService(payment(tx));
  return { companyId, manager, partner, transfer, withdrawal, balances, payment, pay };
}

test("six transfers cannot overspend the real balance despite legacy reservations", async () => {
  const f = await fixture({ reserved: 4000 });
  const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => f.transfer("transfer-" + i)));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 5);
  assert.equal(results.find((r) => r.status === "rejected").reason.errorCode, "INSUFFICIENT_BALANCE");
  await f.balances(0, 1500);
  assert.equal(await Transaction.countDocuments({ company: f.companyId }), 5);
  assert.equal(await LedgerEntry.countDocuments({ company: f.companyId, transaction: { $exists: true } }), 10);
});

test("a legacy reservation cannot block a funded withdrawal", async () => {
  const f = await fixture({ reserved: 4001 });
  const { operation, confirm } = await f.withdrawal();
  await confirm();
  assert.equal((await AccountOperation.findById(operation._id)).status, "completed");
  assert.equal(await LedgerEntry.countDocuments({ accountOperation: operation._id }), 2);
  await f.balances(4000, 1500);
});

test("parallel confirmations debit once for a legacy membership without reservedBalance", async () => {
  const f = await fixture();
  const { operation, confirm } = await f.withdrawal();
  const results = await Promise.all(Array.from({ length: 6 }, confirm));
  assert.ok(results.every((row) => row.status === "completed" && row.id === operation.id));
  assert.equal(await LedgerEntry.countDocuments({ accountOperation: operation._id }), 2);
  await f.balances(4000, 1500);
});

// Keep any filesystem side effects of a failed payment out of the real uploads directory.
async function isolateFiles(t) {
  const previous = process.cwd();
  const dir = await mkdtemp(join(tmpdir(), "akera-payment-"));
  process.chdir(dir);
  t.after(async () => {
    process.chdir(previous);
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

async function checkPayment(tx, status, entries, receipts) {
  const saved = await Transaction.findById(tx._id);
  assert.equal(saved.status, status);
  assert.equal(await LedgerEntry.countDocuments({ transaction: tx._id }), entries);
  assert.equal(await Receipt.countDocuments({ transaction: tx._id }), receipts);
  if (status === "pending") {
    assert.equal(saved.processedAt, undefined);
    assert.equal(saved.processedBy, undefined);
  }
}

test("a rejected receipt insert rolls back cash, journal, transaction, counter and PDF", async (t) => {
  const dir = await isolateFiles(t);
  const f = await fixture();
  const tx = await f.transfer();
  // Reject only this fixture's receipt in the disposable database, after all financial writes.
  const collection = Receipt.collection.name;
  const db = mongoose.connection.db;
  await db.command({ collMod: collection, validator: { transaction: { $ne: tx._id } } });
  try {
    await assert.rejects(f.pay(tx), { code: 121 });
  } finally {
    await db.command({ collMod: collection, validator: {} });
  }
  await checkPayment(tx, "pending", 2, 0);
  await f.balances(4000, 1500);
  assert.equal(await CompanyBranding.countDocuments({ company: f.companyId }), 0);
  assert.deepEqual(await readdir(dir, { recursive: true }), []);
  await f.pay(tx);
  await checkPayment(tx, "completed", 6, 1);
  await f.balances(4000, 500);
});

test("12 parallel HTTP payments and a retry return the same receipt and debit once", async (t) => {
  await isolateFiles(t);
  const f = await fixture();
  const tx = await f.transfer();
  const user = await User.create({
    _id: f.manager.user, firstName: "Test", lastName: "Manager", isVerified: true,
    email: id() + "@example.test", password: randomBytes(32).toString("hex"),
  });
  const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  const authorize = (req) => req.set("Authorization", "Bearer " + token)
    .set("x-company-id", String(f.companyId));
  const pay = () => authorize(request(app).post("/transactions/pay/" + tx.transactionCode)).send({});
  const responses = await Promise.all(Array.from({ length: 12 }, pay));
  responses.push(await pay());
  for (const { status, body } of responses) {
    assert.equal(status, 200, JSON.stringify(body));
    assert.equal(body.data.transaction.id, tx.id);
    assert.equal(body.data.transaction.status, "completed");
    assert.ok(body.data.receipt.id);
    assert.equal(body.data.receipt.pdfData, undefined);
    assert.equal(body.data.receipt.id, responses[0].body.data.receipt.id);
  }
  await checkPayment(tx, "completed", 6, 1);
  await f.balances(4000, 500);
  assert.equal((await CompanyBranding.findOne({ company: f.companyId })).receiptCounter, 1);
  const receipt = await Receipt.findOne({ transaction: tx._id });
  assert.equal(receipt.id, responses[0].body.data.receipt.id);
  assert.equal(receipt.pdfData, undefined);
  assert.equal(receipt.pdfPath, undefined);
  const stored = await Receipt.findById(receipt.id).select("+pdfData");
  assert.ok(Buffer.isBuffer(stored.pdfData));
  const download = await authorize(request(app).get("/transactions/receipt/" + receipt.id))
    .expect(200).expect("Content-Type", /application\/pdf/).expect("Cache-Control", "private, no-store");
  assert.deepEqual(download.body, Buffer.from(stored.pdfData));
  assert.equal(download.body.subarray(0, 5).toString(), "%PDF-");
  assert.match(download.body.subarray(-16).toString(), /%%EOF/);
});

test("two different payments competing for cash leave one untouched and retryable", async (t) => {
  await isolateFiles(t);
  const f = await fixture();
  const txs = [await f.transfer("a"), await f.transfer("b")];
  const results = await Promise.allSettled(txs.map(f.pay));
  const winner = results.findIndex((r) => r.status === "fulfilled");
  assert.notEqual(winner, -1);
  assert.equal(results[1 - winner].reason?.errorCode, "INSUFFICIENT_COMPANY_BALANCE");
  await checkPayment(txs[winner], "completed", 6, 1);
  await checkPayment(txs[1 - winner], "pending", 2, 0);
  await f.balances(3000, 500);
});

test("concurrent payment and cancellation have only one terminal outcome", async (t) => {
  await isolateFiles(t);
  const f = await fixture();
  const tx = await f.transfer();
  const [pay, cancel] = await Promise.allSettled([
    f.pay(tx), cancelPendingTransactionService(f.payment(tx)),
  ]);
  if (pay.status === "fulfilled") {
    assert.equal(cancel.reason?.errorCode, "NOT_CANCELABLE");
    await checkPayment(tx, "completed", 6, 1);
    await f.balances(4000, 500);
  } else {
    assert.equal(cancel.status, "fulfilled");
    assert.equal(pay.reason.errorCode, "TX_CANCELED");
    await checkPayment(tx, "canceled", 4, 0);
    await f.balances(5000, 1500);
  }
});

test("a transient interruption after receipt insertion retries the whole payment once", async (t) => {
  await isolateFiles(t);
  const f = await fixture();
  const tx = await f.transfer();
  const insert = Receipt.create.bind(Receipt);
  const attempts = t.mock.method(Receipt, "create", async (...args) => {
    await insert(...args);
    const interruption = new mongoose.mongo.MongoServerError({ message: "transient interruption" });
    interruption.addErrorLabel("TransientTransactionError");
    throw interruption;
  }, { times: 1 });
  await f.pay(tx);
  assert.equal(attempts.mock.callCount(), 1);
  await checkPayment(tx, "completed", 6, 1);
  await f.balances(4000, 500);
  assert.equal((await CompanyBranding.findOne({ company: f.companyId })).receiptCounter, 1);
});

test("parallel reversals restore both balances once and cannot reopen the payment", async (t) => {
  await isolateFiles(t);
  const f = await fixture();
  const tx = await f.transfer();
  await f.pay(tx);
  const reverse = () => reverseCompletedTransactionService({ ...f.payment(tx), reason: "Test" });
  const results = await Promise.allSettled(Array.from({ length: 6 }, reverse));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  for (const r of results.filter((r) => r.status === "rejected")) {
    assert.equal(r.reason.errorCode, "TX_ALREADY_REVERSED");
  }
  await assert.rejects(f.pay(tx), { errorCode: "NOT_PAYABLE" });
  await checkPayment(tx, "reversed", 12, 1);
  await f.balances(5000, 1500);
});
