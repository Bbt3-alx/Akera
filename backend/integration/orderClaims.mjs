import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { blankState } from "../manager/core.js";
import { interruptOrders, orderView } from "../manager/orderClaims.js";
import { reservationsFor, treasuryActions as act } from "../manager/treasury.js";

const million = 1_000_000;
const id = "order-01";

function fixture() {
  const s = blankState();
  const owner = {
    id: "counter",
    name: "Moussa",
    userId: "owner",
    status: "active",
    membershipId: "owner-membership",
    role: "correspondent",
    gnf: 38 * million,
  };
  const members = ["Aïssatou", "Ibrahima"].map((name, i) => ({
    id: "local-" + i,
    userId: "user-" + i,
    name,
    status: "active",
    permissions: ["order"],
  }));
  const team = {
    memberId: owner.id,
    membershipId: owner.membershipId,
    ownerId: owner.userId,
    members,
  };
  s.private.teams = [team];
  s.members.push(owner);
  s.exchanges.push({ id: "exchange", gnf: 32 * million, delivered: 0 });
  const o = {
    id,
    ref: "RT-01",
    correspondentId: owner.id,
    recipient: "Destinataire fictif",
    amount: 30 * million,
    exchangeId: "exchange",
    sent: 0,
    deliveries: [],
    cancelled: false,
  };
  s.orders.push(o, { ...o, deliveries: [], id: "order-02", ref: "RT-02", amount: 2 * million });
  const actor = (member) => ({
    userId: member.userId,
    memberId: owner.id,
    actorName: member.name,
    role: "correspondent",
    delegated: member !== owner,
    member,
    permissions: member.permissions,
    pinVerified: true,
    authSession: { digest: randomUUID() },
    now: new Date().toISOString(),
  });
  const [a, b, holder] = [...members, owner].map(actor);
  function begin(user = a) {
    const token = randomUUID();
    const { claimId } = act.orderClaim(s, { id, token }, user);
    return { id, token, claimId, attested: true, amount: 10 * million };
  }
  function balances() {
    return [
      owner.gnf / million,
      o.sent / million,
      s.exchanges[0].delivered / million,
      reservationsFor(s, owner.id).available / million,
      o.deliveries.length,
    ];
  }
  return { s, o, a, b, holder, begin, balances, view: (viewer) => orderView(s, o, viewer) };
}

test("Une prise en charge bloque tous les autres appareils et l’annulation, jamais l’autre ordre", () => {
  const { s, a, b, holder, begin, balances, view } = fixture();
  const p = begin();
  for (const user of [holder, a, b]) assert.throws(() => begin(user));
  assert.throws(() => act.orderCancel(s, { id, reason: "Annulation" }, { role: "manager" }));
  assert.throws(() => act.orderDeliver(s, { id, amount: 1 }, holder));
  for (const call of [act.orderDeliver, act.orderReview, act.orderRelease]) {
    assert.throws(() => call(s, { ...p, token: randomUUID() }, a));
    assert.throws(() => call(s, p, { ...a, authSession: { digest: randomUUID() } }));
    assert.throws(() => call(s, p, b));
    assert.throws(() => call(s, p, holder));
  }
  act.orderClaim(s, { id: "order-02", token: randomUUID() }, b);
  assert.equal(view(holder).claim.actor, a.actorName);
  assert.equal(view(b).claim.actor, undefined);
  assert.equal(view(a).claim.mine, true);
  assert.equal(view(holder).claim.mine, false);
  assert.equal(JSON.stringify(view(a)).includes(p.token), false);
  assert.equal(JSON.stringify(s).includes(p.token), false);
  assert.deepEqual(balances(), [38, 0, 0, 6, 0]);
  act.orderRelease(s, p, a);
  assert.equal(view(holder).claim, undefined);
  assert.deepEqual(balances(), [38, 0, 0, 6, 0]);
  const next = begin(a);
  assert.throws(() => act.orderDeliver(s, p, a));
  assert.equal(view(holder).claim.id, next.claimId);
});

test("Deux auteurs successifs se partagent le reliquat, chacun ne voit que ses remises sans Rapports", () => {
  const { s, o, a, b, holder, begin, balances, view } = fixture();
  const p = begin();
  assert.throws(() => act.orderDeliver(s, p, { ...a, pinVerified: false }));
  assert.throws(() => act.orderDeliver(s, { ...p, attested: false }, a));
  assert.throws(() => act.orderDeliver(s, { ...p, amount: 31 * million }, a));
  act.orderDeliver(s, p, a);
  assert.throws(() => act.orderDeliver(s, p, a));
  assert.deepEqual(balances(), [28, 10, 10, 6, 1]);
  assert.equal(view(b).sent, 10 * million);
  assert.deepEqual(view(b).deliveries, []);
  assert.equal(view(a).deliveries[0].mine, true);
  const next = begin(b);
  act.orderDeliver(s, { ...next, amount: 20 * million }, b);
  assert.deepEqual(balances(), [8, 30, 30, 6, 2]);
  assert.throws(() => begin(holder));
  assert.deepEqual(
    view(holder).deliveries.map((d) => d.id),
    [p.claimId, next.claimId],
  );
  assert.deepEqual(
    view({ ...b, permissions: ["reports"] }).deliveries.map((d) => d.mine),
    [false, true],
  );
  assert.deepEqual(
    view(holder).deliveries.map((d) => d.actor),
    ["Aïssatou", "Ibrahima"],
  );
  assert.deepEqual(
    o.deliveries.map((d) => d.actor),
    ["Moussa", "Moussa"],
  );
  assert.equal(view({ ...a, member: { ...a.member, id: "invited-again" } }).deliveries.length, 0);
});

test("Interruption sans espèces remises : seul le titulaire vérifie et libère sans débit ni reprise tardive", () => {
  const { s, a, b, holder, begin, balances, view } = fixture();
  const p = begin();
  const decision = { id, claimId: p.claimId, reason: "Vérification de la caisse", amount: 0 };
  assert.throws(() => act.orderResolve(s, decision, holder));
  act.orderReview(s, p, a);
  assert.equal(view(a).claim.status, "review");
  for (const actor of [a, b, { ...holder, pinVerified: false }, { ...holder, role: "manager" }])
    assert.throws(() => act.orderResolve(s, decision, actor));
  assert.throws(() => act.orderResolve(s, { ...decision, reason: "  " }, holder));
  assert.throws(() => act.orderResolve(s, { ...decision, amount: 31 * million }, holder));
  assert.throws(() => act.orderRelease(s, p, a));
  assert.throws(() => act.orderDeliver(s, p, a));
  act.orderResolve(s, decision, holder);
  assert.deepEqual(balances(), [38, 0, 0, 6, 0]);
  assert.equal(view(holder).verifications[0].reason, decision.reason);
  assert.equal(view(a).verifications, undefined);
  begin(holder);
  assert.throws(() => act.orderResolve(s, decision, holder));
  assert.throws(() => act.orderDeliver(s, p, a));
});

test("Une session expirée reste bloquée et la régularisation unique distingue remise et vérification", () => {
  const { s, a, holder, begin, balances, view } = fixture();
  const future = new Date(Date.parse(a.now) + 10000);
  a.authSession.expiresAt = future;
  const p = begin();
  const later = { ...holder, now: future.toISOString() };
  const decision = { id, claimId: p.claimId, reason: "Espèces reçues", amount: 8 * million };
  assert.equal(view(holder).claim.verifyAt, later.now);
  assert.throws(() => begin(later));
  assert.throws(() => act.orderDeliver(s, p, { ...a, now: later.now }));
  act.orderResolve(s, decision, later);
  assert.throws(() => act.orderResolve(s, decision, later));
  assert.throws(() => act.orderDeliver(s, p, a));
  assert.deepEqual(balances(), [30, 8, 8, 6, 1]);
  assert.deepEqual(view(holder).verifications[0], {
    id: p.claimId,
    actor: a.actorName,
    claimedAt: a.now,
    at: later.now,
    amount: decision.amount,
    reason: decision.reason,
    verifiedBy: holder.actorName,
  });
  assert.equal(view(a).deliveries[0].mine, true);
  assert.equal(view(holder).deliveries[0].mine, false);
});

test("Retrait de droits ou interruption du titulaire : aucune réactivation ne débloque une remise douteuse", () => {
  const { s, a, holder, begin, view } = fixture();
  const p = begin();
  a.member.permissions = [];
  assert.equal(view(holder).claim.status, "review");
  assert.throws(() => act.orderDeliver(s, p, a));
  interruptOrders(s, holder.memberId, a.userId);
  a.member.permissions = ["order"];
  assert.throws(() => act.orderDeliver(s, p, a));
  act.orderResolve(s, { ...p, amount: 0, reason: "Aucune remise" }, holder);
  const next = begin(holder);
  interruptOrders(s, holder.memberId);
  assert.equal(view(holder).claim.status, "review");
  assert.throws(() => act.orderDeliver(s, next, holder));
});
