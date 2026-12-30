import { amount, check } from "./core.js";

export const orderRest = (o) => (o.cancelled ? 0 : o.amount - o.sent);

// Only an actual order pins GNF to a location. A global change commitment
// can be covered across all counters. A refund is local to its origin.
export function reserves(s) {
  const local = new Map();
  let held = 0;
  for (const member of s.members.filter((m) => m.role === "correspondent")) {
    held += amount(member.gnf, "Avoir", true);
    local.set(member.id, member.gnf);
  }
  amount(held, "Avoir global", true);
  const onOrder = new Map();
  let locked = 0;
  for (const o of s.orders) {
    const rest = orderRest(o);
    if (!rest) continue;
    const available = local.get(o.correspondentId);
    check(rest > 0 && available >= rest, "Un ordre transmis doit rester intégralement couvert.", 409);
    local.set(o.correspondentId, available - rest);
    locked += rest;
    onOrder.set(o.exchangeId, (onOrder.get(o.exchangeId) ?? 0) + rest);
  }
  const entries = [];
  for (const e of s.exchanges) {
    const pinned = onOrder.get(e.id) ?? 0;
    const due = e.gnf - e.delivered;
    check(due >= pinned, "Le montant des ordres dépasse le solde du change.", 409);
    if (due) entries.push({ type: "exchange", id: e.id, at: e.at, amount: due, locked: pinned });
  }
  for (const r of s.refunds) {
    const due = r.amount - r.paid;
    check(due >= 0, "Remboursement incohérent.", 409);
    if (due)
      entries.push({
        type: "refund",
        id: r.id,
        at: r.at,
        amount: due,
        correspondentId: r.correspondentId,
        locked: 0,
      });
  }
  const rank = new Map(s.priorities.map((p, i) => [p.id, i + 1]));
  entries.sort(
    (a, b) =>
      (rank.get(b.id) ?? 0) - (rank.get(a.id) ?? 0) ||
      Date.parse(a.at) - Date.parse(b.at) ||
      a.id.localeCompare(b.id),
  );
  // Cancelling an order returns the remainder to that particular agreement,
  // even if another obligation was given priority while the order was locked.
  // The manager can explicitly change this allocation in a subsequent decision.
  const returned = new Map(s.exchanges.map((e) => [e.id, e.returned ?? 0]));
  let global = 0;
  for (const e of entries) {
    const value = returned.get(e.id) ?? 0;
    check(value >= 0 && value <= e.amount - e.locked, "Réservation retournée incohérente.", 409);
    global += value;
  }
  let free = held - locked - global;
  check(free >= 0, "Les engagements protégés dépassent les avoirs.", 409);
  for (const e of entries) {
    const available = e.type === "refund" ? (local.get(e.correspondentId) ?? 0) : free;
    const restored = returned.get(e.id) ?? 0;
    const cover = Math.min(e.amount - e.locked - restored, available, free);
    if (e.type === "refund") local.set(e.correspondentId, available - cover);
    else global += cover;
    free -= cover;
    e.covered = cover + e.locked + restored;
    e.missing = e.amount - e.covered;
  }
  return { held, reserved: held - free, free, locked, global, entries };
}

export function rebalance(s) {
  s.reserves = reserves(s);
  return s.reserves;
}

export function reservationsFor(s, correspondentId) {
  const r = reserves(s);
  const held = s.members.find((m) => m.role === "correspondent" && m.id === correspondentId)?.gnf ?? 0;
  const locked = s.orders
    .filter((o) => o.correspondentId === correspondentId)
    .reduce((n, o) => n + orderRest(o), 0);
  const refund = r.entries
    .filter((e) => e.correspondentId === correspondentId)
    .reduce((n, e) => n + e.covered, 0);
  // Maximal assignable amount here. The global cap for a new order is
  // checked separately against its parent agreement.
  return { held, locked, refund, available: held - locked - refund };
}
