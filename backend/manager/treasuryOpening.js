import { amount, check, field, id } from "./core.js";
import { findItem } from "./treasuryCash.js";
import { reserves } from "./treasuryReserves.js";

function rows(data) {
  if (data === undefined) return [];
  check(
    Array.isArray(data) && data.every((r) => r && typeof r === "object"),
    "Liste de reprise invalide.",
  );
  return data;
}

// All entries describe prior activity. Their effects have already been
// counted in the opening cash, stock cost and correspondent balances.
export function initializeTreasury(s, opening, ctx) {
  const keys = new Set(s.refunds.map((r) => r.id));
  const refs = new Set();
  function source(r, prefix) {
    const key = field(r.id, "Identifiant de reprise", 64);
    check(/^[0-9a-z-]{6,64}$/i.test(key) && !keys.has(key), "Identifiant de reprise en double.");
    const at = prefix === "AC" ? ctx.now : field(r.at, "Date", 40);
    check(
      Number.isFinite(Date.parse(at)) && Date.parse(at) <= Date.parse(ctx.now),
      "Date de reprise invalide ou future.",
    );
    const ref =
      prefix === "AC" ? prefix + "-" + key.slice(0, 10) : field(r.ref, "Référence de reprise", 80);
    check(!refs.has(ref.toLowerCase()), "Cette référence de reprise existe déjà.");
    keys.add(key);
    refs.add(ref.toLowerCase());
    return { id: key, at: new Date(at).toISOString(), ref, actor: ctx.actorName, opening: true };
  }
  for (const r of rows(opening.buyers)) {
    s.buyers.push({ ...source(r, "AC"), name: field(r.name, "Acheteur") });
  }
  for (const r of rows(opening.exchanges)) {
    const buyer = findItem(s.buyers, r.buyerId, "Acheteur");
    const e = {
      ...source(r, "CH"),
      buyerId: buyer.id,
      gnf: amount(r.gnf, "GNF convenus"),
      fcfa: amount(r.fcfa, "FCFA convenus"),
      delivered: amount(r.delivered || 0, "GNF remis", true),
      received: amount(r.received || 0, "FCFA collectés", true),
    };
    check(e.delivered <= e.gnf && e.received <= e.fcfa, "Le règlement dépasse le change convenu.");
    s.exchanges.push(e);
  }
  for (const r of rows(opening.orders)) {
    const e = findItem(s.exchanges, r.exchangeId, "Change");
    const m = findItem(s.members, r.correspondentId, "Correspondant");
    check(m.role === "correspondent", "Ce compte ne détient pas les GNF.");
    const o = {
      ...source(r, "RT"),
      exchangeId: e.id,
      correspondentId: m.id,
      recipient: field(r.recipient, "Destinataire"),
      amount: amount(r.amount),
      sent: amount(r.sent || 0, "Déjà remis", true),
      cancelled: false,
      deliveries: [],
    };
    const prior = s.orders.filter((x) => x.exchangeId === e.id).reduce((sum, x) => sum + x.sent, 0);
    check(
      o.sent <= o.amount && prior + o.sent <= e.delivered,
      "Les remises de ces ordres dépassent le montant livré du change.",
    );
    check(Date.parse(o.at) >= Date.parse(e.at), "Cet ordre précède son accord de change.");
    s.orders.push(o);
  }
  for (const r of rows(opening.transits)) {
    const m = findItem(s.members, r.employeeId, "Employé");
    const outgoing = r.direction === "out";
    check(
      ["in", "out"].includes(r.direction) &&
        m.role === "employee" &&
        m.permissions.includes(outgoing ? "pay" : "collect"),
      "Vérifiez le sens de la remise et les droits de son détenteur.",
    );
    const t = {
      ...source(r, "TR"),
      employeeId: m.id,
      direction: r.direction,
      amount: amount(r.amount),
      status: "pending",
    };
    if (r.counted !== "" && r.counted != null) {
      t.counted = amount(r.counted, "Montant compté", true);
      check(t.counted !== t.amount, "Une remise conforme ne reste pas en transit.");
      t.status = "blocked";
    }
    if (!outgoing && r.exchangeId) {
      const e = findItem(s.exchanges, r.exchangeId, "Change");
      const prior = s.transits.filter((x) => x.exchangeId === e.id).reduce((sum, x) => sum + x.amount, 0);
      check(
        prior + t.amount <= e.received,
        "Les fonds en transit dépassent les montants déjà collectés.",
      );
      t.exchangeId = e.id;
    }
    s.transits.push(t);
  }
  reserves(s);
}

export function importLegacyTreasury(s, deliveries, ctx) {
  for (const d of deliveries) {
    check(
      d.currency === "GNF" || d.status !== "pending",
      "Un ancien ordre hors GNF doit être traité avant la reprise.",
      409,
    );
    const ref = d.deliveryCode || d.referenceCode || String(d._id);
    s.orders.push({
      id: d._id ? String(d._id) : id(),
      ref,
      at: d.createdAt ? new Date(d.createdAt).toISOString() : ctx.now,
      actor: "Registre Akera",
      correspondentId: String(d.correspondentMembership),
      recipient: d.beneficiaryName,
      amount: d.amount,
      sent: d.status === "confirmed" ? d.amount : 0,
      cancelled: d.status === "canceled",
      currency: d.currency,
      opening: true,
      deliveries: [],
    });
  }
}
