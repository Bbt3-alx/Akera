import assert from "node:assert/strict";
import crypto, { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import AccountOperation from "../models/AccountOperation.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import CorrespondentCollection from "../models/CorrespondentCollection.js";
import CorrespondentReceipt from "../models/CorrespondentReceipt.js";
import Decision from "../models/FinancialIntentDecision.js";
import LedgerEntry from "../models/LedgerEntry.js";
import User from "../models/User.js";
import collections from "../routes/correspondentCollectionRoute.js";
import exchange from "../routes/companyExchangeRateRoute.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import { upsertCompanyExchangeRate } from "../services/companyExchangeRate.service.js";
import { createCorrespondentCollection } from "../services/correspondentCollection.service.js";
import { changeMembership } from "../services/membershipAccess.service.js";
import { hashPin } from "../utils/hashPin.js";

const app = express().use(express.json())
  .use("/api/v1/correspondent-collections", collections).use("/api/v1/company/exchange-rate", exchange).use(errorHandler);
const pin = String(crypto.randomInt(100000, 1000000));
const run = randomUUID();
let replica, manager, partner;

before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const transactionPinHash = await hashPin(pin);
  [manager, partner] = await User.create(["Manager", "Partner"].map(firstName => ({
    firstName, lastName: "Test", email: firstName + "@example.test",
    password: randomBytes(32).toString("hex"), isVerified: true, transactionPinHash,
  })));
});

after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function intent(company, actor) {
  const nonce = randomUUID();
  return "r08." + nonce + "." + digest(JSON.stringify([company.id, actor.id, "collection", nonce]));
}

function approve(offer, payout = 5000, changes = {}) {
  return {
    companyId: String(offer.company), rate: offer.rate,
    rateUpdatedAt: new Date(offer.updatedAt).toISOString(),
    inputSide: "account", conversionDirection: "GNF_TO_FCFA",
    amount: 82000, currency: "GNF", payoutAmount: payout, payoutCurrency: "FCFA",
    ...changes,
  };
}

async function fixture(scenario, author = partner) {
  const company = await Company.create({
    name: "Demo", address: "Test", contact: "Test", code: String(new mongoose.Types.ObjectId()),
    manager: manager.id, baseCurrency: "FCFA", transferWorkflows: ["correspondent_collection"],
  });
  const companyId = company.id;
  const filter = { company: companyId };
  const [owner, member] = await CompanyMembership.create([
    { ...filter, role: "manager", user: manager.id, currency: "FCFA" },
    { ...filter, role: "partner", user: partner.id, currency: "GNF" },
  ]);
  const managerScope = { companyId, userId: manager.id, role: "manager", membershipId: owner.id };
  const scope = { companyId, userId: partner.id, role: "partner", membershipId: member.id };
  const setRate = rate => upsertCompanyExchangeRate({ ...managerScope, payload: { rate } });
  await setRate(82000);
  await createCompanyCashDeposit({
    companyId, userId: manager.id,
    payload: { amount: 20000, currency: "FCFA", method: "cash", idempotencyKey: randomUUID() },
  });
  const key = intent(company, author);
  function api(user, method, url) {
    const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
    return request(app)[method](url).set("Authorization", "Bearer " + token).set("x-company-id", companyId);
  }
  const read = () => api(partner, "get", "/api/v1/company/exchange-rate").expect(200).then(r => r.body.data);
  const initial = await read();
  const order = {
    beneficiaryName: "Demo", idempotencyKey: key, inputAmount: 82000,
    inputCurrency: "GNF", inputSide: "account", approval: approve(initial),
  };
  const create = patch => createCorrespondentCollection({ ...scope, payload: { ...order, ...patch } });
  const post = patch => api(partner, "post", "/api/v1/correspondent-collections").send({ ...order, ...patch, transactionPin: pin });
  const lookup = () => api(partner, "get", "/api/v1/correspondent-collections/intent").set("Idempotency-Key", key);
  const freeze = () => changeMembership({
    action: "leave", userId: manager.id, id: owner.id,
    payload: { commandId: randomUUID(), confirmFreeze: true, version: 0 },
  });
  const proof = { run, scenario, company: digest(companyId).slice(0, 12), key: digest(key).slice(0, 12),
    offer: { rate: initial.rate, version: initial.updatedAt, accountGNF: author === manager ? 3526 : 82000, payoutFCFA: author === manager ? 215 : 5000 },
    events: [], states: [] };
  async function snap(label) {
    const [firm, held, rate, decision, rows, ledger, movements, receipts] = await Promise.all([
      Company.findById(companyId), CompanyMembership.findById(member.id), CompanyExchangeRate.findOne(filter),
      Decision.findById(key), CorrespondentCollection.find(filter).sort({ _id: 1 }),
      LedgerEntry.find(filter).sort({ _id: 1 }), AccountOperation.find(filter).sort({ _id: 1 }),
      CorrespondentReceipt.find(filter).select("+pdfData"),
    ]);
    const byId = new Map(rows.map(row => [String(row._id), row.transactionCode]));
    const byOp = new Map(rows.map(row => [String(row.accountOperation), row.transactionCode]));
    const state = {
      label, status: firm.status, cashFCFA: firm.balance, heldGNF: held.balance,
      rate: rate.rate, version: rate.updatedAt.toISOString(), decision: decision?.state ?? null,
      orders: rows.map(row => ({
        key: digest(row.idempotencyKey).slice(0, 12), code: row.transactionCode, status: row.status,
        rate: row.rateValue, version: row.approvedRateAt?.toISOString() ?? null,
        account: row.amount, currency: row.currency, payout: row.payoutAmount, paidIn: row.payoutCurrency,
      })),
      movements: movements.map(row => [byId.get(String(row.linkedCorrespondentCollection)),
        row.currency, row.amount, row.previousBalance, row.currentBalance]),
      ledger: ledger.map(row => [
        byId.get(String(row.correspondentCollection)) ?? byOp.get(String(row.accountOperation)) ?? "funding",
        row.currency, row.accountCode, row.debit, row.credit,
      ]),
      receipts: receipts.map(receipt => [byId.get(String(receipt._id)), digest(receipt.pdfData)]),
    };
    proof.states.push(state);
    return state;
  }
  const report = () => console.log("R11-TAUX " + JSON.stringify(proof));
  const first = await snap("initial");
  assert.deepEqual([first.cashFCFA, first.heldGNF, first.orders.length, first.ledger.length], [20000, 0, 0, 2]);
  return { company, scope, managerScope, freeze, key, order, create, post, read, setRate,
    lookup, api, snap, first, events: proof.events, report };
}

// Keep the winner's real write lock until the other session has actually
// received MongoDB WriteConflict. Delay propagation of that error until commit,
// then the driver's withTransaction retries the real callback on a new snapshot.
async function overlap(t, f, win, lose) {
  const original = Company.findByIdAndUpdate;
  const locked = Promise.withResolvers();
  const conflict = Promise.withResolvers();
  const committed = Promise.withResolvers();
  const timer = setTimeout(() => conflict.reject(new Error("Missing write conflict")), 8000);
  let winner;
  const hook = t.mock.method(Company, "findByIdAndUpdate", async function (id, update, options) {
    const perform = () => original.call(this, id, update, options);
    if (!update?.$inc?.operationRevision || String(id) !== f.company.id) return perform();
    const { session } = options;
    if (!winner) {
      winner = session;
      const result = await perform();
      f.events.push("winner-locked");
      locked.resolve();
      await conflict.promise;
      return result;
    }
    if (session === winner) return perform();
    try {
      const result = await perform();
      f.events.push("other-locked");
      return result;
    } catch (error) {
      if (error.code !== 112 || !error.hasErrorLabel("TransientTransactionError")) throw error;
      f.events.push("mongo-112");
      conflict.resolve();
      await committed.promise;
      throw error;
    }
  });
  try {
    const first = win().then(() => f.events.push("winner-committed")).finally(committed.resolve);
    const second = locked.promise.then(lose).then(() => "committed", error => error.errorCode ?? Promise.reject(error));
    const [, result] = await Promise.all([first, second]);
    assert.deepEqual(f.events.slice(0, 4), ["winner-locked", "mongo-112", "winner-committed", "other-locked"]);
    f.events.push(result);
    return result;
  } finally {
    clearTimeout(timer);
    hook.mock.restore();
  }
}

function unchanged(f, state) {
  for (const name of ["decision", "heldGNF", "cashFCFA", "orders", "movements", "ledger", "receipts"]) {
    assert.deepEqual(state[name], f.first[name], name);
  }
}

function deposited(f, state, payout) {
  assert.equal(state.decision, "recorded");
  assert.equal(state.orders.length, 1);
  const [row] = state.orders;
  assert.deepEqual([row.key, row.account, row.currency, row.payout, row.paidIn, row.status],
    [digest(f.key).slice(0, 12), 82000, "GNF", payout, "FCFA", "pending"]);
  assert.equal(row.rate, payout === 5000 ? 82000 : 80000);
  assert.deepEqual([state.cashFCFA, state.heldGNF, state.ledger.length, state.receipts.length], [20000, 82000, 4, 0]);
  assert.deepEqual(state.movements, [[row.code, "GNF", 82000, 0, 82000]]);
  assert.deepEqual(state.ledger.slice(2).map(([code, unit, , debit, credit]) => [code, unit, debit, credit]),
    [[row.code, "GNF", 82000, 0], [row.code, "GNF", 0, 82000]]);
}

test("collection requires explicit approval for a new legacy or dual-currency request", async t => {
  const f = await fixture("accord");
  t.after(f.report);
  const missing = await f.post({ approval: undefined });
  const legacy = { inputAmount: undefined, inputSide: undefined, inputCurrency: undefined,
    idempotencyKey: intent(f.company, partner), amount: 82000, currency: "GNF" };
  const old = await f.post({ ...legacy, approval: undefined });
  f.events.push(missing.status, old.status);
  const rejected = await f.snap("missing");
  assert.deepEqual([missing.status, old.status], [400, 400]);
  assert.equal(missing.body.errorCode, "FINANCIAL_APPROVAL_REQUIRED");
  assert.equal(old.body.errorCode, "FINANCIAL_APPROVAL_REQUIRED");
  unchanged(f, rejected);
  const created = await f.post(legacy).expect(201);
  const restored = await f.post({ ...legacy, approval: undefined }).expect(201);
  assert.equal(restored.body.data.id, created.body.data.id);
  const committed = await f.snap("legacy-replayed");
  assert.deepEqual([committed.orders.length, committed.heldGNF, committed.ledger.length], [1, 82000, 4]);
});

test("collection validates both sides, company, direction, rate convention and version under the lock", async t => {
  const f = await fixture("offre");
  t.after(f.report);
  const original = f.order.approval;
  for (const patch of [
    { companyId: String(new mongoose.Types.ObjectId()) }, { rate: 80000 }, { inputSide: "company" },
    { amount: 81999 }, { payoutAmount: 5125 }, { currency: "FCFA" }, { payoutCurrency: "GNF" },
    { conversionDirection: "FCFA_TO_GNF" }, { rateUpdatedAt: "2001-01-01T00:00:00.000Z" },
  ]) {
    const response = await f.post({ approval: { ...original, ...patch } });
    f.events.push([Object.keys(patch)[0], response.status]);
    if (response.status !== 409) await f.snap("unexpected");
    assert.equal(response.body.errorCode, "FINANCIAL_TERMS_CHANGED");
    assert.equal(response.status, 409);
  }
  const malformed = await f.post({ approval: { ...original, amount: "82000" } }).expect(400);
  assert.equal(malformed.body.errorCode, "FINANCIAL_APPROVAL_REQUIRED");
  const reversed = await CompanyExchangeRate.findOneAndUpdate({ company: f.company.id },
    { from: "GNF", to: "FCFA" }, { returnDocument: "after" });
  const response = await f.post({ approval: approve(reversed) }).expect(409);
  assert.equal(response.body.errorCode, "FINANCIAL_TERMS_CHANGED");
  unchanged(f, await f.snap("inconsistent"));
});

test("collection floors a fractional quote and rejects the same rounded amount on a different offer", async t => {
  const f = await fixture("arrondi");
  t.after(f.report);
  const now = await f.setRate(82000.07);
  const input = { inputAmount: 82001 };
  const mismatch = await f.post({ ...input, approval: { ...f.order.approval, amount: 82001 } });
  f.events.push(mismatch.status);
  const rejected = await f.snap("old-same-floor");
  assert.equal(mismatch.status, 409);
  unchanged(f, rejected);
  const approved = { ...input, approval: approve(now, 5000, { amount: 82001 }) };
  await f.post(approved).expect(201);
  const state = await f.snap("floor");
  assert.deepEqual([state.heldGNF, state.orders.length, state.orders[0].payout, state.ledger.length], [82001, 1, 5000, 4]);
  assert.equal(state.orders[0].version, state.version);
});

test("rate commits first on overlapping creation: 409, no residual effect, explicit 5125 then payment", async t => {
  const f = await fixture("taux-avant");
  t.after(f.report);
  const result = await overlap(t, f, () => f.setRate(80000), () => f.create());
  const rejected = await f.snap("after-conflict");
  assert.equal(result, "FINANCIAL_TERMS_CHANGED");
  unchanged(f, rejected);
  const stale = await f.post().expect(409);
  assert.equal(stale.body.errorCode, "FINANCIAL_TERMS_CHANGED");
  await f.lookup().expect(404);
  const offer = await f.read();
  f.events.push(stale.status, ["approved", offer.rate, 5125]);
  const accepted = await f.post({ approval: approve(offer, 5125) }).expect(201);
  const recorded = await f.snap("approved");
  deposited(f, recorded, 5125);
  assert.equal(recorded.orders[0].version, offer.updatedAt);
  await payExactlyOnce(f, accepted.body.data, 5125);
});

test("collection commits first on overlapping rate change: lost response, lookup and replay preserve 5000", async t => {
  const f = await fixture("collecte-avant");
  t.after(f.report);
  const result = await overlap(t, f, () => f.create(), () => f.setRate(80000));
  assert.equal(result, "committed");
  const state = await f.snap("lost");
  deposited(f, state, 5000);
  assert.equal(state.rate, 80000);
  // The service result was discarded. The authenticated author recovers the
  // existing row without knowing its ID or trusting any new price.
  const found = await f.lookup().expect(200);
  const replay = await f.post({ approval: undefined }).expect(201);
  const current = await f.post({ approval: approve(await f.read(), 5125) }).expect(201);
  f.events.push(["lookup", found.status], ["replays", replay.status, current.status]);
  for (const response of [found, replay, current]) {
    assert.equal(response.body.data.transactionCode, state.orders[0].code);
    assert.equal(response.body.data.payoutAmount, 5000);
  }
  deposited(f, await f.snap("replayed"), 5000);
  await payExactlyOnce(f, found.body.data, 5000);
});

async function payExactlyOnce(f, row, amount) {
  const pay = () => f.api(manager, "post", "/api/v1/correspondent-collections/" + row.transactionCode + "/pay")
    .send({ transactionPin: pin, confirmationVersion: row.confirmationVersion });
  await pay().expect(200);
  const state = await f.snap("paid");
  assert.deepEqual([state.cashFCFA, state.heldGNF, state.ledger.length, state.receipts.length],
    [20000 - amount, 82000, 6, 1]);
  assert.equal(state.receipts[0][0], row.transactionCode);
  assert.equal(state.orders[0].status, "paid");
  assert.equal(state.orders[0].payout, amount);
  await pay().expect(400);
  assert.deepEqual(await f.snap("repeat-denied"), { ...state, label: "repeat-denied" });
}

test("a freeze winning a write conflict prevents collection and rate change", async t => {
  const f = await fixture("gel-avant");
  t.after(f.report);
  const result = await overlap(t, f, f.freeze, () => f.create());
  assert.equal(result, "COMPANY_FROZEN");
  await assert.rejects(f.setRate(80000), { errorCode: "COMPANY_FROZEN" });
  const denied = await f.snap("frozen");
  assert.equal(denied.status, "inactive");
  assert.equal(denied.rate, 82000);
  unchanged(f, denied);
});

test("a freeze after an overlapping committed collection keeps its prior proof but blocks payment", async t => {
  const f = await fixture("collecte-gel");
  t.after(f.report);
  await overlap(t, f, () => f.create(), f.freeze);
  const frozen = await f.snap("frozen");
  assert.equal(frozen.status, "inactive");
  deposited(f, frozen, 5000);
  const found = await f.lookup().expect(200);
  assert.equal(found.body.data.transactionCode, frozen.orders[0].code);
  await f.api(manager, "post", "/api/v1/correspondent-collections/" + frozen.orders[0].code + "/pay")
    .send({ transactionPin: pin, confirmationVersion: found.body.data.confirmationVersion }).expect(403);
  assert.deepEqual(await f.snap("payment-denied"), { ...frozen, label: "payment-denied" });
});

test("a declined stale quote can be closed; a delayed creation cannot revive it", async t => {
  const f = await fixture("cloture");
  t.after(f.report);
  const now = await f.setRate(80000);
  const stale = await f.post();
  f.events.push(stale.status);
  const rejected = await f.snap("stale");
  assert.equal(stale.status, 409);
  unchanged(f, rejected);
  const closed = await f.api(partner, "post", "/api/v1/correspondent-collections/intent/close")
    .set("Idempotency-Key", f.key).send({ confirm: true }).expect(200);
  const late = await f.post({ approval: approve(now, 5125) }).expect(409);
  f.events.push(closed.status, late.body.errorCode);
  assert.equal(late.body.errorCode, "FINANCIAL_INTENT_CLOSED");
  const state = await f.snap("closed");
  assert.equal(state.decision, "closed");
  unchanged(f, { ...state, decision: null });
});

// The first collection occupies the TX code. The next command gets a real
// duplicate on the compound index, then a fresh session with the same intent.
for (const change of ["stable", "taux", "gel"]) {
  test("a collection code collision rechecks approval and authority on retry: " + change, async t => {
    const f = await fixture("collision-" + change);
    t.after(f.report);
    const original = crypto.randomInt;
    const codes = [12345678, 12345678, 12345679];
    t.mock.method(crypto, "randomInt", (...args) =>
      args[0] === 0 && args[1] === 100000000 ? codes.shift() : original(...args));
    await f.create({ idempotencyKey: intent(f.company, partner) });
    const first = await f.snap("occupied");
    assert.equal(first.orders[0].code, "TX-12345678");
    const insert = CorrespondentCollection.create;
    const start = mongoose.startSession;
    let previous, intervene = false;
    t.mock.method(CorrespondentCollection, "create", async function (...args) {
      try {
        return await insert.apply(this, args);
      } catch (error) {
        assert.equal(error.code, 11000);
        assert.deepEqual(error.keyPattern, { company: 1, transactionCode: 1 });
        previous = args[1].session;
        intervene = true;
        f.events.push("mongo-11000");
        throw error;
      }
    });
    t.mock.method(mongoose, "startSession", async function (...args) {
      if (intervene) {
        intervene = false;
        assert.equal(previous.inTransaction(), false);
        assert.ok(previous.hasEnded);
        f.events.push("aborted");
        if (change === "taux") await f.setRate(80000);
        if (change === "gel") await f.freeze();
        f.events.push(change);
      }
      return start.apply(this, args);
    });
    const outcome = await f.create().then(() => "recorded", e => e.errorCode);
    f.events.push(outcome);
    const state = await f.snap("retry");
    const expected = { stable: "recorded", taux: "FINANCIAL_TERMS_CHANGED", gel: "COMPANY_FROZEN" }[change];
    assert.deepEqual(f.events, ["mongo-11000", "aborted", change, expected]);
    if (change === "stable") {
      assert.deepEqual(state.orders.map(r => r.code), ["TX-12345678", "TX-12345679"]);
      assert.deepEqual([state.heldGNF, state.movements.length, state.ledger.length], [164000, 2, 6]);
    } else {
      for (const field of ["heldGNF", "movements", "orders", "ledger", "decision"]) {
        assert.deepEqual(state[field], first[field]);
      }
    }
    assert.equal(state.receipts.length, 0);
    assert.equal(state.cashFCFA, 20000);
  });
}

test("automatic manager collections require consent and bind the company-side amount", async t => {
  const f = await fixture("inverse", manager);
  t.after(f.report);
  const API = "/api/v1/correspondent-collections";
  const submit = approval => f.api(manager, "post", API).send({
    beneficiaryName: "Demo", idempotencyKey: key, inputAmount: 215, inputCurrency: "FCFA",
    inputSide: "company", correspondentMembershipId: f.scope.membershipId, transactionPin: pin, approval,
  });
  const key = f.key;
  const missing = await submit();
  f.events.push(missing.status);
  const first = await f.snap("missing");
  assert.equal(missing.status, 400);
  unchanged(f, first);
  const agreement = approve(await f.read(), 215, { amount: 3526, inputSide: "company", conversionDirection: "FCFA_TO_GNF" });
  const mismatch = await submit({ ...agreement, inputSide: "account" }).expect(409);
  const result = await submit(agreement).expect(201);
  f.events.push(mismatch.status, result.status);
  const recorded = await f.snap("recorded");
  assert.deepEqual([recorded.heldGNF, recorded.orders.length, recorded.orders[0].payout, recorded.ledger.length],
    [3526, 1, 215, 4]);
  assert.equal((await Decision.findById(key)).state, "recorded");
});
