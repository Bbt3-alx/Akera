import assert from "node:assert/strict";
import { test } from "node:test";
import { blankState } from "../manager/core.js";
import {
  initializeTreasury,
  moveCash,
  rebalance,
  reservationsFor,
  treasuryActions,
} from "../manager/treasury.js";

const manager = {
  role: "manager",
  memberId: "manager",
  actorName: "Bréhima",
  userId: "01",
  now: "2026-01-02T00:00:00Z",
};
const employee = { ...manager, role: "employee", memberId: "worker", actorName: "Fatou", userId: "02" };
const correspondent = {
  ...manager,
  role: "correspondent",
  memberId: "moussa",
  actorName: "Moussa",
  userId: "03",
};
const later = { ...manager, now: "2026-02-01T00:00:00Z" };
const million = 1_000_000;

function fixture(held = 100 * million) {
  const s = blankState();
  s.members.push(
    { id: "worker", role: "employee", status: "active", permissions: ["pay", "collect"] },
    { id: "moussa", role: "correspondent", status: "active", gnf: held },
  );
  s.cash.worker = 0;
  s.cash.main = million;
  s.cost = 16.3;
  s.buyers.push({ id: "bakary", name: "Bakary", ref: "AC-BA" });
  return s;
}

function run(s, action, p, ctx = manager) {
  const result = treasuryActions[action](s, p, ctx);
  rebalance(s);
  return result;
}
function exchange(s, gnf = 80 * million, fcfa = 5 * million, allowOverdraft = false) {
  return run(s, "exchangeCreate", { buyerId: "bakary", gnf, fcfa, allowOverdraft }).id;
}
function order(s, exchangeId, value) {
  return run(s, "orderCreate", {
    correspondentId: "moussa",
    recipient: "Bakary",
    amount: value,
    exchangeId,
  }).id;
}

test("The GNF pool is reserved once, including during partial delivery and order cancellation", () => {
  const s = fixture();
  const ref = exchange(s);
  const a = order(s, ref, 50 * million);
  order(s, ref, 30 * million);
  assert.equal(s.reserves.free, 20 * million);
  assert.equal(s.reserves.global, 0);
  assert.throws(() => order(s, ref, 1));
  assert.throws(() => run(s, "orderDeliver", { id: a, amount: 20 * million }, manager));
  run(s, "orderDeliver", { id: a, amount: 20 * million }, correspondent);
  run(s, "orderCancel", { id: a, reason: "Réaffectation" });
  assert.deepEqual(
    [s.reserves.held, s.reserves.locked, s.reserves.global, s.reserves.free],
    [80 * million, 30 * million, 30 * million, 20 * million],
  );
  assert.equal(s.exchanges[0].received, 0);
  assert.equal(s.exchanges[0].delivered, 20 * million);
  assert.throws(() => run(s, "orderDeliver", { id: a, amount: 1 }, correspondent));
});

test("An uncovered commitment cannot finance physical withdrawals. Coverage follows approvals across types.", () => {
  const s = fixture(20 * million);
  assert.throws(() => exchange(s, 30 * million));
  const ref = exchange(s, 30 * million, million, true);
  assert.equal(s.reserves.free, 0);
  assert.throws(() => order(s, ref, 30 * million));
  order(s, ref, 20 * million);
  s.refunds.push({ id: "ref1", amount: 6 * million, paid: 0, correspondentId: "moussa", at: later.now });
  s.members[1].gnf += 6 * million;
  rebalance(s);
  assert.deepEqual(
    s.reserves.entries.map((e) => e.covered),
    [26 * million, 0],
  );
  assert.throws(() => run(s, "priority", { id: "ref1" }));
  run(s, "priority", { id: "ref1", reason: "Restitution approuvée" }, later);
  assert.deepEqual(
    s.reserves.entries.map((e) => e.covered),
    [6 * million, 20 * million],
  );
  assert.equal(s.reserves.locked, 20 * million);
  assert.equal(reservationsFor(s, "moussa").available, 0);
  s.members[1].gnf += 15 * million;
  assert.equal(rebalance(s).free, 5 * million);
});

test("A local refund cannot use the holdings of a different correspondent", () => {
  const s = fixture(2 * million);
  s.members.push({ id: "another", role: "correspondent", gnf: 10 * million });
  s.refunds.push({ id: "r", amount: 5 * million, paid: 0, correspondentId: "moussa", at: manager.now });
  const ref = exchange(s, 10 * million);
  assert.equal(s.reserves.entries.find((e) => e.id === "r").missing, 3 * million);
  assert.throws(() => order(s, ref, 1));
});

test("A cancelled remainder returns to its own change until a new explicit reallocation", () => {
  const s = fixture(20 * million);
  const ref = exchange(s, 20 * million);
  const a = order(s, ref, 20 * million);
  s.refunds.push({ id: "r", amount: 10 * million, paid: 0, correspondentId: "moussa", at: later.now });
  run(s, "priority", { id: "r", reason: "Urgence" }, later);
  run(s, "orderCancel", { id: a, reason: "Répartir le retrait" }, later);
  assert.deepEqual(
    s.reserves.entries.map((e) => e.covered),
    [0, 20 * million],
  );
  order(s, ref, 5 * million);
  run(s, "priority", { id: "r", reason: "Réaffectation" }, later);
  assert.deepEqual(
    s.reserves.entries.map((e) => e.covered),
    [10 * million, 10 * million],
  );
  assert.equal(s.reserves.locked, 5 * million);
  assert.equal(s.reserves.free, 0);
});

test("Two confirmations credit a collection only once. An internal shortage never reopens partner debt.", () => {
  const s = fixture();
  const ref = exchange(s);
  const { id } = run(s, "cashPickup", { exchangeId: ref, employeeId: "worker", amount: 3 * million });
  assert.equal(s.exchanges[0].received, 0);
  assert.throws(() => run(s, "cashCollect", { id, amount: 3 * million }, manager));
  run(s, "cashCollect", { id, amount: 3 * million }, employee);
  assert.equal(s.cost, 16.075);
  assert.equal(s.cash.main, million);
  assert.throws(() => run(s, "cashCollect", { id, amount: 3 * million }, employee));
  run(s, "cashReceive", { id, counted: 2950000 });
  assert.equal(s.transits[0].status, "blocked");
  assert.equal(s.cash.main, million);
  assert.equal(s.exchanges[0].received, 3 * million);
  run(s, "cashResolve", { id, operation: "complete", reason: "Complément" });
  assert.throws(() => run(s, "cashResolve", { id, operation: "complete", accept: true }, manager));
  run(s, "cashResolve", { id, operation: "complete", accept: true }, employee);
  assert.equal(s.cash.main, 4 * million);
  assert.equal(s.cost, 16.075);
  run(s, "cashPickup", { exchangeId: ref, amount: 2 * million });
  assert.equal(s.cash.main, 6 * million);
  assert.equal(s.cost, 16.05);
  assert.throws(() => run(s, "cashPickup", { exchangeId: ref, amount: 1 }));
});

for (const [operation, received] of [
  ["complete", 500000],
  ["rectify", 450000],
  ["cancel", 0],
]) {
  test("Cash handed to an employee stays locked until dual approval · " + operation, () => {
    const s = fixture();
    const { id } = run(s, "cashSend", { employeeId: "worker", amount: 500000 });
    assert.deepEqual(s.cash, { main: 500000, worker: 0 });
    assert.throws(() => run(s, "cashReceive", { id, counted: 450000 }));
    run(s, "cashReceive", { id, counted: 450000 }, employee);
    assert.equal(s.transits[0].status, "blocked");
    const decision = { id, operation, reason: "Écart constaté", returned: true, accept: true };
    run(s, "cashResolve", decision);
    assert.deepEqual(s.cash, { main: 500000, worker: 0 });
    run(s, "cashResolve", decision, employee);
    assert.deepEqual(s.cash, { main: million - received, worker: received });
    assert.equal(s.cost, 16.3);
    assert.throws(() => run(s, "cashResolve", decision, employee));
  });
}

test("Deposits preserve balance evidence and never double-credit the same reference", () => {
  const s = fixture();
  const p = { amount: million, method: "cash", reference: "D-01", cost: 16.1 };
  run(s, "cashDeposit", p);
  assert.deepEqual(
    s.movements.map((m) => [m.before, m.after]),
    [[million, 2 * million]],
  );
  assert.ok(Math.abs(s.cost - 16.2) < 1e-10);
  assert.throws(() => run(s, "cashDeposit", p));
  assert.throws(() => moveCash(s, manager, "main", -3 * million, "Versement", "BAD"));
});

test("Corrections are posted as a delta in the active period and leave the source unchanged", () => {
  const s = fixture();
  const p = {
    id: "p1",
    ref: "P1",
    at: manager.now,
    cost: 16.3,
    rate: 16.5,
    amount: million,
    margin: 200000,
  };
  s.payments.push({ ...p });
  const correction = { paymentId: "p1", cost: 16.4, reason: "Rapprochement" };
  run(s, "costCorrect", correction, later);
  assert.equal(s.adjustments[0].delta, -100000);
  assert.equal(s.adjustments[0].at, later.now);
  assert.deepEqual(s.payments[0], p);
  assert.throws(() => run(s, "costCorrect", correction, later));
  run(s, "costCorrect", { ...correction, cost: 16.35 }, later);
  assert.equal(s.adjustments[1].delta, 50000);
});

test("Buyer statements are limited to the invited account and can be revoked", () => {
  const s = fixture();
  exchange(s);
  run(s, "buyerAccess", { id: "bakary", email: "buyer@example.org" });
  const b = s.members.at(-1);
  const ctx = { role: "buyer", memberId: b.id };
  assert.throws(() => run(s, "buyerStatement", {}, ctx));
  b.status = "active";
  const { id } = run(s, "buyerSave", { name: "Other" });
  run(s, "exchangeCreate", { buyerId: id, gnf: 1, fcfa: 1 });
  const result = run(s, "buyerStatement", {}, ctx);
  assert.equal(result.exchanges.length, 1);
  assert.deepEqual(Object.keys(result.exchanges[0]), [
    "ref",
    "at",
    "gnf",
    "fcfa",
    "delivered",
    "received",
  ]);
  run(s, "buyerAccess", { id: "bakary", revoke: true });
  assert.throws(() => run(s, "buyerStatement", {}, ctx));
});

test("Opening imports orders without charging balances again and rejects duplicate references", () => {
  const s = fixture();
  const opening = {
    buyers: [{ id: "buyer001", name: "Bakary" }],
    exchanges: [
      {
        id: "change01",
        ref: "CH1",
        at: "2025-01-01",
        buyerId: "buyer001",
        gnf: 80 * million,
        fcfa: 5 * million,
        received: 3 * million,
      },
    ],
    orders: [
      {
        id: "order001",
        ref: "RT1",
        at: "2025-01-02",
        exchangeId: "change01",
        correspondentId: "moussa",
        recipient: "Bakary",
        amount: 50 * million,
      },
    ],
    transits: [
      {
        id: "transit1",
        ref: "TR1",
        at: "2025-01-02",
        direction: "in",
        employeeId: "worker",
        amount: 3 * million,
        exchangeId: "change01",
      },
    ],
  };
  initializeTreasury(s, opening, manager);
  assert.equal(rebalance(s).global, 30 * million);
  assert.equal(s.reserves.locked, 50 * million);
  assert.equal(s.cash.main, million);
  assert.equal(s.movements.length, 0);
  opening.transits[0].ref = "RT1";
  assert.throws(() => initializeTreasury(fixture(), opening, manager));
});
