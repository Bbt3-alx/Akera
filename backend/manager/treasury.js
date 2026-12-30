import { amount, check, field, id } from "./core.js";
import { cashActions, findItem, stamp } from "./treasuryCash.js";
import { orderRest, reservationsFor, reserves } from "./treasuryReserves.js";
export { reserves, rebalance, reservationsFor } from "./treasuryReserves.js";
export { moveCash } from "./treasuryCash.js";
export { initializeTreasury, importLegacyTreasury } from "./treasuryOpening.js";

function buyerSave(s, p, ctx) {
  const b = { ...stamp(ctx, "AC"), name: field(p.name, "Acheteur") };
  s.buyers.push(b);
  return { id: b.id, ref: b.ref };
}

function buyerAccess(s, p) {
  const b = findItem(s.buyers, p.id, "Acheteur");
  let account = s.members.find((m) => m.id === b.memberId && m.role === "buyer");
  if (p.revoke === true) {
    check(account && account.status !== "revoked", "Accès déjà retiré.", 409);
    account.status = "revoked";
    delete account.invitationId;
    delete account.invitationCode;
    delete account.expiresAt;
  } else {
    check(!account || account.status === "revoked", "Un accès est déjà associé à cet acheteur.", 409);
    const email = field(p.email, "Adresse e-mail", 254).toLowerCase();
    check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Adresse e-mail invalide.");
    check(
      !s.members.some((m) => m.email === email && m.id !== account?.id),
      "Cette adresse appartient déjà à un autre compte.",
    );
    if (!account) {
      account = { id: id(), role: "buyer", permissions: [], gnf: 0, name: b.name };
      b.memberId = account.id;
      s.members.push(account);
    }
    delete account.userId;
    account.email = email;
    account.status = "invited";
  }
  return { ref: b.ref };
}

// This projection is also used for the read-only buyer access. No internal
// author, correspondent, available balance or margin is exposed.
function buyerStatement(s, _p, ctx) {
  const account = findItem(s.members, ctx.memberId, "Compte");
  check(account.role === "buyer" && account.status === "active", "Accès retiré.", 403);
  const b = s.buyers.find((b) => b.memberId === account.id);
  check(b, "Accès acheteur indisponible.", 403);
  return {
    buyer: b.name,
    ref: b.ref,
    exchanges: s.exchanges
      .filter((e) => e.buyerId === b.id)
      .map(({ ref, at, gnf, fcfa, delivered, received }) => ({
        ref,
        at,
        gnf,
        fcfa,
        delivered,
        received,
      })),
  };
}

function exchangeCreate(s, p, ctx) {
  const buyer = findItem(s.buyers, p.buyerId, "Acheteur");
  const gnf = amount(p.gnf, "GNF à remettre");
  const fcfa = amount(p.fcfa, "FCFA à recevoir");
  if (gnf > reserves(s).free) {
    check(
      ctx.role === "manager" && p.allowOverdraft === true,
      "Les GNF libres ne couvrent pas ce change. Accord explicite du gestionnaire requis.",
      409,
    );
  }
  const e = {
    ...stamp(ctx, "CH"),
    buyerId: buyer.id,
    gnf,
    fcfa,
    received: 0,
    delivered: 0,
    overdraft: p.allowOverdraft === true && ctx.role === "manager",
  };
  s.exchanges.push(e);
  return { id: e.id, ref: e.ref };
}

function priority(s, p, ctx) {
  const e = findItem(reserves(s).entries, p.id, "Engagement");
  check(e.amount > e.locked, "Toutes les sommes sont protégées par un ordre.");
  s.priorities.push({
    id: e.id,
    reason: field(p.reason, "Motif", 300),
    actor: ctx.actorName,
    at: ctx.now,
  });
  for (const exchange of s.exchanges) exchange.returned = 0;
  return { ref: e.id };
}

function orderCreate(s, p, ctx) {
  const e = findItem(s.exchanges, p.exchangeId, "Change");
  const m = findItem(s.members, p.correspondentId, "Correspondant");
  check(m.role === "correspondent" && m.status === "active", "Correspondant inactif.", 409);
  const commitment = findItem(reserves(s).entries, e.id, "Réservation du change");
  const value = amount(p.amount);
  check(value <= commitment.covered - commitment.locked, "Réservation globale insuffisante.", 409);
  const { available } = reservationsFor(s, m.id);
  check(value <= available, "Avoir local insuffisant ou fonds déjà affectés.", 409);
  const order = {
    ...stamp(ctx, "RT"),
    exchangeId: e.id,
    correspondentId: m.id,
    recipient: field(p.recipient, "Destinataire"),
    amount: value,
    sent: 0,
    cancelled: false,
    deliveries: [],
  };
  e.returned = Math.max(0, (e.returned ?? 0) - value);
  s.orders.push(order);
  return { id: order.id, ref: order.ref };
}

function orderDeliver(s, p, ctx) {
  const o = findItem(s.orders, p.id, "Ordre");
  check(
    ctx.role === "correspondent" && o.correspondentId === ctx.memberId,
    "Ordre non attribué à ce correspondant.",
    403,
  );
  const m = findItem(s.members, ctx.memberId, "Correspondant");
  const value = amount(p.amount);
  check(value <= orderRest(o) && value <= m.gnf, "Remise supérieure au reliquat disponible.", 409);
  if (o.exchangeId) {
    const e = findItem(s.exchanges, o.exchangeId, "Change");
    check(e.delivered + value <= e.gnf, "Change déjà réglé.", 409);
    e.delivered += value;
  }
  m.gnf -= value;
  o.sent += value;
  o.deliveries.push({ at: ctx.now, actor: ctx.actorName, amount: value });
  return { ref: o.ref };
}

function orderCancel(s, p, ctx) {
  const o = findItem(s.orders, p.id, "Ordre");
  check(orderRest(o) > 0, "Cet ordre est déjà soldé.", 409);
  const reason = field(p.reason, "Motif", 300);
  if (o.exchangeId) {
    const change = findItem(s.exchanges, o.exchangeId, "Change");
    change.returned = (change.returned ?? 0) + orderRest(o);
  }
  Object.assign(o, { cancelled: true, cancelledAt: ctx.now, reason, cancelledBy: ctx.actorName });
  return { ref: o.ref };
}

export const treasuryAccess = {
  buyerStatement: { roles: ["buyer"], pin: false },
  exchangeCreate: { roles: ["manager", "employee"], permission: "exchange" },
  cashCollect: { roles: ["employee"], permission: "collect" },
  cashReceive: { roles: ["manager", "employee"], permission: "pay" },
  cashResolve: { roles: ["manager", "employee"] },
  orderDeliver: { roles: ["correspondent"] },
};

export const treasuryActions = {
  ...cashActions,
  buyerSave,
  buyerAccess,
  buyerStatement,
  exchangeCreate,
  priority,
  orderCreate,
  orderDeliver,
  orderCancel,
};
