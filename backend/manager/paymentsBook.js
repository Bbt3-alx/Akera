import { randomBytes, randomInt } from "node:crypto";
import { amount, check, field, id } from "./core.js";

export const ref = (prefix) => prefix + "-" + randomBytes(8).toString("hex").toUpperCase();

export function requireTransfer(s, p, ctx) {
  const t = s.transfers.find((row) => row.id === p.transferId);
  check(
    t && (ctx.role !== "correspondent" || t.correspondentId === ctx.memberId),
    "Transfert introuvable.",
    404,
  );
  return t;
}

export function correspondent(s, memberId) {
  const member = s.members.find((m) => m.id === memberId && m.role === "correspondent");
  check(member, "Correspondant introuvable.", 404);
  return member;
}

export function log(t, ctx, label, details = {}) {
  t.history.push({
    at: ctx.now, actor: ctx.holderName ?? ctx.actorName, label, ...details,
    ...(ctx.localEvent && { localEvent: ctx.localEvent }),
  });
}

export function activateCode(s, t) {
  // Keep retired and external references out of the pool of valid codes.
  const retired = (s.private.retired ??= []);
  if (t.code) retired.push(t.code);
  for (let attempt = 0; attempt < 16; attempt++) {
    const code = "TX-" + String(randomInt(100000000)).padStart(8, "0");
    if (!retired.includes(code) && !s.transfers.some((r) => r.code === code || r.externalRef === code)) {
      t.code = code;
      t.shareable = true;
      return;
    }
  }
  check(false, "Code indisponible. Veuillez réessayer.", 409);
}

export function revokeCode(s, t) {
  if (t.code) (s.private.retired ??= []).push(t.code);
  delete t.code;
  t.shareable = false;
}

export function rebuildStatus(s, t) {
  t.status = !t.paid ? "pending" : t.paid < t.total ? "partial" : "paid";
  if (t.status === "paid") revokeCode(s, t);
}

// Exact decimal unit rates. Perform only one rounding, directly to the requested multiple.
function ratio(value) {
  const n = Number(value);
  check(
    typeof value !== "object" &&
      typeof value !== "boolean" &&
      Number.isFinite(n) &&
      n > 0 &&
      n <= Number.MAX_SAFE_INTEGER,
    "Taux invalide.",
  );
  const [mantissa, exponent = "0"] = String(n).split("e");
  const [units, fraction = ""] = mantissa.split(".");
  const scale = fraction.length - Number(exponent);
  const digits = BigInt(units + fraction);
  return [digits * 10n ** BigInt(Math.max(0, -scale)), 10n ** BigInt(Math.max(0, scale))];
}

export function convert(value, rate, currency = "FCFA", multiple = 1) {
  if (value === 0) return 0;
  const [numerator, denominator] = ratio(rate);
  const step = BigInt(multiple);
  const fromFcfa = currency === "FCFA";
  const dividend = BigInt(value) * (fromFcfa ? numerator : denominator);
  const divisor = step * (fromFcfa ? denominator : numerator);
  return amount(
    Number(((dividend + (fromFcfa ? divisor - 1n : 0n)) / divisor) * step),
    "Montant converti",
  );
}

export function createTransfer(s, p, at, total, rate, advance) {
  const t = {
    id: id(),
    ref: ref("TR"),
    at,
    rate,
    total,
    initial: total,
    paid: 0,
    previous: 0,
    correspondentId: p.correspondentId,
    beneficiary: field(p.beneficiary, "Bénéficiaire", 100),
    client: field(p.client, "Expéditeur", 100),
    advance,
    status: "pending",
    history: [],
    companyShare: convert(total, rate),
    held: 0,
  };
  s.transfers.unshift(t);
  return t;
}

export function trackAdvance(s, t) {
  const row = {
    id: id(),
    transferId: t.id,
    client: t.client,
    correspondentId: t.correspondentId,
    at: t.at,
    due: t.companyShare - t.held,
  };
  s.advances.push(row);
  return row;
}

function historicalDate(value, now) {
  const ms = Date.parse(value);
  check(Number.isFinite(ms) && ms <= Date.parse(now), "La date de reprise doit être valide et passée.");
  return new Date(ms).toISOString();
}

function historicalPayments(p, at, ctx, previous) {
  if (p.installments == null) return [];
  check(Array.isArray(p.installments), "Historique des versements invalide.");
  const seen = new Set();
  const rows = p.installments.map((row) => {
    check(row && typeof row === "object", "Versement à compléter.");
    const date = historicalDate(row.at, ctx.now);
    check(date.slice(0, 10) >= at.slice(0, 10), "Un versement précède le transfert.");
    const reference = field(row.reference, "Référence du versement", 80);
    const key = reference.toUpperCase();
    check(!seen.has(key), "La référence d’un versement apparaît deux fois.");
    seen.add(key);
    return {
      at: date,
      reference,
      actor: field(row.actor, "Payeur d’origine", 100),
      amount: amount(row.amount, "Versement passé"),
      proof: typeof row.proof === "string" && row.proof.trim() ? field(row.proof, "Justificatif") : "",
    };
  });
  if (rows.length)
    check(
      rows.reduce((n, row) => n + row.amount, 0) === previous,
      "La somme des versements diffère du cumul déclaré.",
    );
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}

export function initializePayments(s, opening, ctx) {
  for (const [key, advance] of [
    ["transfers", false],
    ["advances", true],
  ]) {
    const rows = opening[key] ?? [];
    check(Array.isArray(rows), "Liste de transferts invalide.");
    for (const p of rows) {
      check(p && typeof p === "object", "Transfert à compléter.");
      const member = correspondent(s, p.correspondentId);
      const externalRef = field(p.externalRef, "Référence du registre", 80).toUpperCase();
      check(
        !s.transfers.some((t) => [t.externalRef, t.ref, t.code].includes(externalRef)),
        "Cette référence existe déjà. Vérifiez les reprises.",
      );
      const total = amount(p.total);
      const previous = amount(p.paid || 0, "Cumul déjà versé", true);
      check(previous <= total, "Les versements passés dépassent le total.");
      const at = historicalDate(p.at, ctx.now);
      const rate = Number(p.rate || member.rate || s.settings.rate);
      const t = createTransfer(s, p, at, total, rate, advance);
      Object.assign(t, { externalRef, previous, paid: previous });
      t.held = advance ? amount(p.held, "Part entreprise déjà encaissée", true) : t.companyShare;
      check(t.held <= t.companyShare, "L’encaissement dépasse la part entreprise.");
      if (advance) trackAdvance(s, t);
      // Amounts already belong to the opening balances. No cash, credit or income is posted.
      const proof = typeof p.proof === "string" ? p.proof.trim() : "";
      const installments = historicalPayments(p, at, ctx, previous);
      if (installments.length) t.installments = installments;
      if (previous && (installments.length ? installments.some((r) => !r.proof) : !proof)) {
        t.status = "verify";
      } else {
        rebuildStatus(s, t);
        if (t.status !== "paid") activateCode(s, t);
      }
      log(t, ctx, "Reprise du registre · " + externalRef, {
        proofs: !installments.length && proof ? [field(proof, "Justificatif")] : [],
      });
    }
  }
  for (const p of opening.paymentIncidents ?? []) {
    const t = s.transfers.find((t) => t.externalRef === String(p.externalRef).trim().toUpperCase());
    check(
      t && t.status !== "verify" && t.status !== "incident",
      "Choisissez un transfert repris et justifié.",
    );
    const correction = amount(p.total, "Total corrigé");
    check(correction < t.paid, "Le trop-versé doit être positif.");
    openIncident(s, t, correction, ctx, field(p.reason, "Motif"));
  }
  for (const p of opening.paymentRefunds ?? []) {
    const t = s.transfers.find((t) => t.externalRef === String(p.externalRef).trim().toUpperCase());
    check(
      t && ["partial", "pending"].includes(t.status),
      "Transfert à rembourser introuvable ou bloqué.",
    );
    const value = amount(p.amount);
    check(
      value <= Math.max(0, t.held - convert(t.paid, t.rate)),
      "Restitution supérieure à la part entreprise encaissée en trop.",
    );
    t.status = "cancelled";
    revokeCode(s, t);
    s.refunds.push({
      id: id(),
      transferId: t.id,
      correspondentId: t.correspondentId,
      amount: value,
      paid: 0,
      at: historicalDate(p.at, ctx.now),
    });
    // The source still holds the money. Its balance changes only when it
    // confirms the actual refund, independently of the opening declaration.
    t.companyShare = t.held;
    const entry = s.advances.find((a) => a.transferId === t.id);
    if (entry) entry.due = 0;
    log(t, ctx, "Remboursement à effectuer à l’ouverture");
  }
}

export function openIncident(s, t, newTotal, ctx, reason) {
  const excess = t.paid - newTotal;
  const record = {
    id: id(),
    transferId: t.id,
    ref: ref("INC"),
    at: ctx.now,
    amount: excess,
    remaining: excess,
    recovered: 0,
    loss: 0,
  };
  s.incidents.unshift(record);
  t.total = newTotal;
  t.status = "incident";
  revokeCode(s, t);
  log(t, ctx, "Trop-versé · " + excess + " FCFA", { reason });
}

export function importCollections(s, rows, ctx) {
  for (const row of rows) {
    const legacyId = String(row._id);
    if (s.transfers.some((t) => t.legacyId === legacyId)) continue;
    check(row.payoutCurrency === "FCFA", "Une collecte historique ne peut pas être réglée en FCFA.", 409);
    const total = amount(row.payoutAmount);
    const rate =
      row.currency === "GNF" ? row.rateValue / row.rateBaseAmount || row.amount / total : s.settings.rate;
    const t = createTransfer(
      s,
      {
        beneficiary: row.beneficiaryName || row.customerName,
        client: row.customerName,
        correspondentId: String(row.correspondentMembership),
      },
      new Date(row.createdAt || ctx.now).toISOString(),
      total,
      rate,
      false,
    );
    t.legacyId = legacyId;
    t.ref = row.referenceCode || "AK-" + legacyId.toUpperCase();
    t.companyShare = t.held = row.currency === "GNF" ? row.amount : t.companyShare;
    const code = row.transactionCode || row.collectionCode;
    if (row.status === "pending" && code) {
      t.code = code;
    } else {
      if (code) (s.private.retired ??= []).push(code);
      if (row.status === "canceled") {
        t.status = "cancelled";
        t.held = 0;
        t.companyShare = 0;
      } else if (["paid", "confirmed"].includes(row.status)) {
        t.status = "paid";
        t.previous = t.paid = total;
        s.receipts.push({
          id: id(),
          ref: "COR-" + legacyId.toUpperCase(),
          transferId: t.id,
          amount: total,
          at: new Date(row.paidAt || row.confirmedAt || t.at).toISOString(),
          cumulative: total,
          remaining: 0,
          beneficiary: t.beneficiary,
          kind: "payment",
          currency: "FCFA",
        });
      } else t.status = "verify";
    }
    log(t, ctx, "Historique Akera conservé");
  }
}
