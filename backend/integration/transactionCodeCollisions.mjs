import assert from "node:assert/strict";
import crypto, { createHash, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import AccountOperation from "../models/AccountOperation.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import "../models/User.js";
import Decision from "../models/FinancialIntentDecision.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import Transaction from "../models/Transaction.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import { upsertCompanyExchangeRate } from "../services/companyExchangeRate.service.js";
import { changeMembership } from "../services/membershipAccess.service.js";
import { writeJournalEntries } from "../services/ledger.service.js";
import {
  createTransactionService, createCollectionTransactionService,
  getTransactionByCodeForContext, payTransactionService,
} from "../services/transaction.service.js";

const campaign = randomUUID();
const sha = value => createHash("sha256").update(value).digest("hex");
const id = () => new mongoose.Types.ObjectId();
let replica;
before(async () => {
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const indexes = await Transaction.collection.indexes();
  assert.ok(indexes.some(i => i.unique && Object.keys(i.key).join() === "transactionCode"));
  assert.ok(indexes.some(i => i.unique &&
    Object.keys(i.key).join() === "idempotencyKey,company,createdBy,membership"));
});
after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

async function fixture(code, opening = 120000) {
  const company = await Company.create({
    code, name: "Test " + code, address: "Test", contact: code, manager: id(), baseCurrency: "FCFA",
  });
  const companyId = company._id;
  const manager = await CompanyMembership.create({
    company: companyId, user: company.manager, role: "manager", currency: "FCFA",
  });
  const partner = await CompanyMembership.create({
    company: companyId, user: id(), role: "partner", currency: "FCFA", balance: opening,
  });
  await CompanyExchangeRate.create({ company: companyId, rate: 82000, from: "FCFA", to: "GNF", setBy: manager.user });
  await createCompanyCashDeposit({
    companyId, userId: manager.user,
    payload: { amount: 50000, currency: "FCFA", method: "cash", idempotencyKey: "initial-" + code },
  });
  await writeJournalEntries({
    companyId, userId: manager.user, entries: [
      { accountCode: "OPENING_BALANCE", currency: "FCFA", debit: opening, credit: 0 },
      { accountCode: "PARTNER_BALANCE", membership: partner._id, currency: "FCFA", debit: 0, credit: opening },
    ],
  });
  const scope = { companyId, membershipId: partner._id, userId: partner.user };
  const transfer = (amount, key = newKey()) => ({
    ...scope, payload: {
      approval: { rate: 82000, partnerCurrency: "FCFA", partnerAmount: amount },
      inputAmount: amount, inputCurrency: "FCFA", beneficiaryName: "Test", idempotencyKey: key,
    },
  });
  function newKey() {
    const nonce = randomUUID();
    return "r08." + nonce + "." + sha(JSON.stringify([company.id, String(partner.user), "transaction", nonce]));
  }
  return { code, companyId, manager, partner, scope, transfer };
}

// Supply two-byte draws for the business-code generator in this isolated test.
// A fixed UTC instant makes two attempts comparable even across midnight.
function forceCodes(t, ...suffixes) {
  const calls = [];
  const random = crypto.randomBytes;
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 21, 12) });
  t.mock.method(crypto, "randomBytes", function (size, ...rest) {
    if (size !== 2 || rest.length) return random(size, ...rest);
    if (calls.length === suffixes.length) return random(size, ...rest);
    const suffix = suffixes[calls.length];
    calls.push(suffix);
    return Buffer.from(suffix, "hex");
  });
  return calls;
}

async function snapshot(f) {
  const company = f.companyId;
  const rows = await Transaction.find({ company }).sort({ _id: 1 }).lean();
  const keys = new Map(rows.map(r => [String(r._id), r.transactionCode]));
  const operations = await AccountOperation.find({ company }).sort({ _id: 1 }).lean();
  const related = new Map(operations.map(o => [String(o._id), keys.get(String(o.linkedTransaction))]));
  const entries = await LedgerEntry.find({ company }).sort({ _id: 1 }).lean();
  const receipts = await Receipt.find({ company }).sort({ _id: 1 }).lean();
  const rate = await CompanyExchangeRate.findOne({ company }).select("+approvedTransfers").lean();
  const state = {
    company: f.code,
    partner: (await CompanyMembership.findById(f.partner._id)).balance,
    cash: (await Company.findById(company)).balance,
    currency: "FCFA", rate: rate.rate, approvals: rate.approvedTransfers ?? 0,
    transactions: rows.map(r => ({
      code: r.transactionCode, intent: sha(r.idempotencyKey).slice(0, 16),
      input: r.inputAmount, inputCurrency: r.inputCurrency, partnerAmount: r.partnerAmount,
      currency: r.partnerCurrency, rate: r.exchangeRate ?? null, source: r.sourceType, status: r.status,
    })),
    operations: operations.map(o => ({ code: keys.get(String(o.linkedTransaction)), amount: o.amount, currency: o.currency })),
    ledger: entries.map(e => ({
      code: keys.get(String(e.transaction)) ?? related.get(String(e.accountOperation)) ?? "opening",
      account: e.accountCode, currency: e.currency, debit: e.debit, credit: e.credit,
    })),
    receipts: receipts.map(r => ({
      code: r.snapshot.transactionCode, number: r.receiptNumber, digest: sha(JSON.stringify(r)),
    })),
  };
  assert.equal(entries.reduce((sum, e) => sum + e.debit - e.credit, 0), 0);
  return state;
}

function evidence(scenario, fields) {
  console.log("R11-CODES " + JSON.stringify({ campaign, scenario, ...fields }));
}

// Keep the evidence readable without exporting account IDs or idempotency keys.
async function observe(request, attempts) {
  const { idempotencyKey: key, approval } = request.payload;
  const decision = await Decision.findById(key).lean();
  const records = await Transaction.find({ company: request.companyId, idempotencyKey: key }).lean();
  return {
    intent: sha(key).slice(0, 16), approval, attempts, decision: decision?.state ?? null,
    committed: records.map(r => r.transactionCode),
  };
}

// Observe the actual insert boundary, including the session on every attempt.
function inserts(t, { beforeInsert, afterDuplicate } = {}) {
  const create = Transaction.create;
  const calls = [], sessions = new Set();
  t.mock.method(Transaction, "create", async function ([doc], options) {
    assert.equal(options.session.inTransaction(), true);
    assert.ok(!sessions.has(options.session), "Expected a fresh MongoDB session");
    sessions.add(options.session);
    beforeInsert?.(doc, calls.length);
    const attempt = { intent: sha(doc.idempotencyKey).slice(0, 16), code: doc.transactionCode };
    calls.push(attempt);
    try {
      return await create.call(this, [doc], options);
    } catch (error) {
      if (error.code === 11000) {
        attempt.duplicate = error.keyPattern;
        await afterDuplicate?.();
      }
      throw error;
    }
  });
  return calls;
}

test("R11 two distinct approvals survive one code collision without a caller retry", async t => {
  const f = await fixture("A1");
  const before = await snapshot(f);
  forceCodes(t, "A001", "A001", "B001");
  const attempts = inserts(t);
  const first = f.transfer(1000);
  const second = f.transfer(2200);
  const order = await createTransactionService(first);
  const middle = await snapshot(f);
  const next = await createTransactionService(second);
  const after = await snapshot(f);
  assert.equal(order.transactionCode, "A1-261221-A001");
  assert.equal(next.transactionCode, "A1-261221-B001");
  assert.deepEqual(attempts[1].duplicate, { transactionCode: 1 });
  assert.equal(attempts.length, 3);
  assert.deepEqual([before.partner, middle.partner, after.partner], [120000, 119000, 116800]);
  assert.equal(after.approvals, 2);
  assert.equal(after.transactions.length, 2);
  assert.equal(after.ledger.length, before.ledger.length + 4);
  assert.equal(after.receipts.length, 0);
  evidence("distinct", { before, middle, after, first: await observe(first, attempts.slice(0, 1)),
    second: await observe(second, attempts.slice(1)) });
});

test("R11 concurrent calls for one intent after three code collisions debit only once", async t => {
  const f = await fixture("A2");
  forceCodes(t, "1111", "1111", "1111", "1111", "2222");
  await createTransactionService(f.transfer(1000));
  const before = await snapshot(f);
  const attempts = inserts(t);
  const request = f.transfer(3700);
  const [one, two] = await Promise.all([createTransactionService(request), createTransactionService(request)]);
  assert.equal(one.id, two.id);
  assert.equal(one.transactionCode, "A2-261221-2222");
  await assert.rejects(createTransactionService(f.transfer(3701, request.payload.idempotencyKey)),
    { errorCode: "IDEMPOTENCY_KEY_CONFLICT" });
  const after = await snapshot(f);
  assert.equal(attempts.length, 4);
  assert.equal(after.partner, 115300);
  assert.equal(after.approvals, 2);
  assert.equal(after.ledger.length, before.ledger.length + 2);
  assert.equal(after.receipts.length, 0);
  evidence("concurrent", { before, after, ...await observe(request, attempts), codes: [one.transactionCode, two.transactionCode] });
});

test("R11 five code collisions leave no order, reservation, approved transfer, ledger entry or receipt", async t => {
  const f = await fixture("A3");
  forceCodes(t, ...Array(6).fill("DEAD"));
  await createTransactionService(f.transfer(1000));
  const before = await snapshot(f);
  const request = f.transfer(1600);
  const attempts = inserts(t);
  await assert.rejects(createTransactionService(request), { statusCode: 409, errorCode: "TRANSACTION_CODE_COLLISION" });
  assert.equal(attempts.length, 5);
  const after = await snapshot(f);
  const outcome = await observe(request, attempts);
  assert.equal(outcome.decision, null);
  assert.deepEqual(outcome.committed, []);
  assert.deepEqual(after, before);
  evidence("exhausted", { before, after, ...outcome, status: 409 });
});

// Model an old transfer without an idempotency hash and its original debit.
async function seedLegacy(f) {
  const row = await Transaction.create({
    transactionCode: "A4-230101-ABCD", company: f.companyId,
    membership: f.partner._id, createdBy: f.partner.user,
    inputAmount: 1200, inputCurrency: "FCFA", partnerAmount: 1200, partnerCurrency: "FCFA",
    companyAmount: 1200, companyCurrency: "FCFA", exchangeRate: 81500,
    idempotencyKey: "ancienne", beneficiaryName: "Test", date: new Date("2023-01-01T12:00:00Z"),
  });
  await writeJournalEntries({
    companyId: f.companyId, userId: f.partner.user, transactionId: row._id, entries: [
      { accountCode: "PARTNER_BALANCE", membership: f.partner._id, currency: "FCFA", debit: 1200, credit: 0 },
      { accountCode: "CLEARING", currency: "FCFA", debit: 0, credit: 1200 },
    ],
  });
  await CompanyMembership.updateOne({ _id: f.partner._id }, { $inc: { balance: -1200 } });
  return row.transactionCode;
}

test("R11 global collision with another company preserves a historic payment and its receipt", async t => {
  const owner = await fixture("A4");
  const f = await fixture("B4");
  const code = await seedLegacy(owner);
  const lookup = context => getTransactionByCodeForContext({
    companyId: context.companyId, userId: context.manager.user, role: "manager", transactionCode: code,
  });
  assert.equal((await lookup(owner)).status, "pending");
  await assert.rejects(lookup(f), { statusCode: 404 });
  const old = await snapshot(owner);
  const payment = { companyId: owner.companyId, managerId: owner.manager.user, transactionCode: code };
  await payTransactionService(payment);
  const paid = await snapshot(owner);
  assert.equal(paid.cash, 48800);
  assert.equal(paid.receipts.length, 1);
  assert.equal(paid.receipts[0].code, code);
  // Force the other company to propose that exact legacy string once.
  const attempts = inserts(t, { beforeInsert(doc, index) {
    if (!index) doc.transactionCode = code;
  } });
  const request = f.transfer(2100);
  const before = await snapshot(f);
  const next = await createTransactionService(request);
  const after = await snapshot(f);
  assert.match(next.transactionCode, /^B4-\d{6}-[A-F0-9]{4}$/);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].duplicate.transactionCode, 1);
  assert.equal(after.partner, 117900);
  assert.equal((await lookup(owner)).status, "completed");
  await assert.rejects(lookup(f), { statusCode: 404 });
  await payTransactionService(payment);
  const preserved = await snapshot(owner);
  assert.deepEqual(preserved, paid);
  evidence("historical", { old, paid, preserved, before, after, ...await observe(request, attempts), denied: 404 });
});

test("R11 linked legacy deposit retries the code once and preserves one operation and credit", async t => {
  const f = await fixture("A5");
  forceCodes(t, "1000", "1000", "2000");
  await createTransactionService(f.transfer(1000));
  const request = { ...f.scope, payload: {
    beneficiaryName: "Test", collectedCurrency: "FCFA", collectedAmount: 900,
    idempotencyKey: "linked-A5",
  } };
  const attempts = inserts(t);
  const before = await snapshot(f);
  const first = await createCollectionTransactionService(request);
  const second = await createCollectionTransactionService(request);
  const after = await snapshot(f);
  assert.equal(attempts.length, 2);
  assert.equal(first.transaction.transactionCode, "A5-261221-2000");
  assert.equal(String(first.transaction._id), String(second.transaction._id));
  assert.equal(String(first.accountOperation._id), String(second.accountOperation._id));
  assert.equal(after.operations.length, 1);
  assert.equal(after.partner, before.partner + 900);
  assert.equal(after.ledger.length, before.ledger.length + 2);
  assert.equal(after.receipts.length, 0);
  evidence("linked", { before, after, ...await observe(request, attempts) });
});

for (const action of ["rate", "freeze"]) {
  test("R11 a " + action + " change between collision and retry blocks the stale transaction", async t => {
    const f = await fixture(action === "rate" ? "A6" : "A7");
    forceCodes(t, "CAFE", "CAFE", "D00D");
    await createTransactionService(f.transfer(1000));
    const before = await snapshot(f);
    const request = f.transfer(5000);
    Object.assign(request.payload, { inputCurrency: "GNF", inputAmount: 82000 });
    const attempts = inserts(t, { afterDuplicate: () => action === "rate"
      ? upsertCompanyExchangeRate({
          companyId: f.companyId, role: "manager", userId: f.manager.user, payload: { rate: 80000 },
        })
      : changeMembership({
          action: "leave", userId: f.manager.user, id: f.manager.id,
          payload: { version: 0, confirmFreeze: true, commandId: randomUUID() },
        }) });
    const rejection = action === "rate"
      ? { statusCode: 409, errorCode: "FINANCIAL_TERMS_CHANGED" }
      : { statusCode: 403, errorCode: "COMPANY_FROZEN" };
    await assert.rejects(createTransactionService(request), rejection);
    const after = await snapshot(f);
    const state = (await Company.findById(f.companyId)).status;
    assert.equal(state, action === "rate" ? "active" : "inactive");
    assert.equal(attempts.length, 1);
    assert.deepEqual(after, action === "rate" ? { ...before, rate: 80000 } : before);
    const result = await observe(request, attempts);
    assert.equal(result.decision, null);
    evidence(action, { before, after, state, ...result, ...rejection, input: 82000, inputCurrency: "GNF" });
  });
}

test("R11 an unrelated MongoDB unique index aborts without a second insert", async t => {
  const f = await fixture("A8");
  forceCodes(t, "A101", "B202");
  const existing = await createTransactionService(f.transfer(1000));
  const before = await snapshot(f);
  const attempts = inserts(t, { beforeInsert(doc) { doc._id = existing._id; } });
  const request = f.transfer(1300);
  await assert.rejects(createTransactionService(request), { code: 11000, keyPattern: { _id: 1 } });
  assert.equal(attempts.length, 1);
  const after = await snapshot(f);
  assert.deepEqual(after, before);
  evidence("other-index", { before, after, ...await observe(request, attempts) });
});

test("R11 an apparent code error after insertion never restarts the command", async t => {
  const f = await fixture("A9");
  const before = await snapshot(f);
  const attempts = inserts(t);
  const request = f.transfer(2400);
  const simulated = Object.assign(new Error("Outcome writer failed"), {
    code: 11000, keyPattern: { transactionCode: 1 },
  });
  await assert.rejects(createTransactionService({
    ...request, recordOutcome: async () => { throw simulated; },
  }), error => error === simulated);
  assert.equal(attempts.length, 1);
  const after = await snapshot(f);
  assert.deepEqual(after, before);
  evidence("after-insert", { before, after, simulated: true, ...await observe(request, attempts) });
});

test("R11 ambiguous commit after a real collision is reconciled without automatic reissue", async t => {
  const f = await fixture("AA");
  forceCodes(t, "ABCD", "ABCD", "BCDE");
  await createTransactionService(f.transfer(1000));
  const before = await snapshot(f);
  const attempts = inserts(t);
  const request = f.transfer(1900);
  const prototype = mongoose.mongo.ClientSession.prototype;
  const run = prototype.withTransaction;
  const simulated = Object.assign(new Error("Commit response lost"), {
    code: 11000, keyPattern: { transactionCode: 1 }, errorLabels: ["UnknownTransactionCommitResult"],
  });
  let committed = 0;
  const hook = t.mock.method(prototype, "withTransaction", async function (...args) {
    await run.apply(this, args);
    committed++;
    throw simulated;
  });
  await assert.rejects(createTransactionService(request), e => e === simulated);
  hook.mock.restore();
  assert.equal(committed, 1);
  const readBack = await observe(request, attempts);
  assert.deepEqual(readBack.committed, ["AA-261221-BCDE"]);
  assert.equal(readBack.decision, "recorded");
  const after = await snapshot(f);
  assert.equal(after.partner, 117100);
  assert.equal(after.ledger.length, before.ledger.length + 2);
  const result = await createTransactionService(request);
  assert.equal(result.transactionCode, readBack.committed[0]);
  assert.equal(attempts.length, 2);
  const replay = await snapshot(f);
  assert.deepEqual(replay, after);
  evidence("lost", { before, after, replay, ...readBack, simulated: true, committedCalls: committed });
});
