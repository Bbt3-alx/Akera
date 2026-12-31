import { amount, check, field, id } from "./core.js";
import { convert, correspondent, ref, requireTransfer } from "./paymentsBook.js";

export function requireOrigin(ctx, pin = true) {
  check(ctx.role === "correspondent", "Accès réservé au correspondant.", 403);
  if (pin) check(ctx.pinVerified === true, "Confirmation par PIN requise.", 403);
}

function localClients(s, memberId) {
  return (s.private.clients ?? []).filter((c) => c.correspondentId === memberId);
}

export function requireClient(s, memberId, clientId) {
  const client = localClients(s, memberId).find((c) => c.id === clientId);
  check(client, "Sélectionnez une fiche client de cet établissement.", 400);
  return client;
}

function saveClient(s, p, ctx) {
  requireOrigin(ctx, false);
  const member = correspondent(s, ctx.memberId);
  const name = field(p.name, "Nom complet", 100);
  const phone = field(p.phone, "Téléphone", 30);
  check(/^\+?[\d(). -]+$/.test(phone) && phone.replace(/\D/g, "").length >= 6, "Téléphone invalide.");
  const address = p.address ? field(p.address, "Adresse", 200) : "";
  const notes = p.notes ? field(p.notes, "Notes", 500) : "";
  const client =
    p.id == null ? { id: id(), correspondentId: member.id } : requireClient(s, member.id, p.id);
  Object.assign(client, { name, phone, address, notes });
  if (p.id == null) (s.private.clients ??= []).unshift(client);
  return { id: client.id };
}

const identity = (name) =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const ownTransfers = (s, memberId) => s.transfers.filter((t) => t.correspondentId === memberId);
const chronological = (a, b) => Date.parse(a.at) - Date.parse(b.at);
export const oldest = (rows) => [...rows].reverse().sort(chronological);
export const debtOf = (v) => Math.max(0, v.gross - v.repaid);
// Older versions could initialise a placeholder from company amounts on
// imported files. Only actual quotes or a verified reconciliation recorded
// the fixed amount and currency. Never treat that placeholder as evidence.
export function recordedTerms(s, t) {
  const terms = s.private.terms?.[t.id];
  return terms?.fixed && terms.currency ? terms : undefined;
}
const proRata = (value, part, whole) =>
  whole ? Number((BigInt(value) * BigInt(part)) / BigInt(whole)) : 0;

// A matching name is a prompt to verify the old reference, never a link.
// Keep earlier names in scope if a client card was subsequently amended.
function missingReferences(s, transfers) {
  const missing = new Map();
  const aliases = new Map();
  for (const t of transfers) {
    if (!t.advance) continue;
    const clientId = s.private.terms?.[t.id]?.clientId;
    const name = identity(t.client);
    if (!clientId) {
      if (!missing.has(name)) missing.set(name, []);
      missing.get(name).push(t.externalRef || t.ref);
    } else {
      if (!aliases.has(clientId)) aliases.set(clientId, new Set());
      aliases.get(clientId).add(name);
    }
  }
  return (client) => {
    const names = new Set(aliases.get(client.id));
    names.add(identity(client.name));
    return [...names].flatMap((name) => missing.get(name) ?? []);
  };
}

export function verifiedClient(s, memberId, clientId) {
  const c = requireClient(s, memberId, clientId);
  const missing = missingReferences(s, ownTransfers(s, memberId))(c);
  check(!missing.length, "Identifiez les anciennes avances de ce nom avant la répartition.", 409);
  return c;
}

// Floor once on the cumulative client payment. An amount covered by the
// holder is already included in t.held and cannot be credited a second time.
export function companyTarget(terms, share, repaid) {
  const paid = Math.min(terms.gross, repaid);
  const proportional = proRata(share - terms.loss, paid, terms.gross);
  return terms.loss + Math.min(proportional, paid - (terms.anchor?.earned ?? 0));
}

function progress(t, terms) {
  const share = terms.share ?? t.companyShare;
  const potential = Math.max(0, terms.gross - share);
  const total = terms.total ?? t.total;
  const paid = Math.min(t.paid, total);
  const anchor = terms.anchor ?? { paid: 0, earned: 0, margin: 0 };
  const paidMargin =
    anchor.margin + proRata(potential - anchor.margin, paid - anchor.paid, total - anchor.paid);
  const received = Math.min(terms.repaid, terms.gross);
  const collected = received + terms.loss - companyTarget(terms, share, received);
  const earned = Math.max(
    anchor.earned,
    Math.min(paidMargin, proRata(potential, received, terms.gross)),
  );
  return { earned, paidMargin, potential, collected };
}

// Preserve the margin attributable to already paid instalments, including
// the rounding on GNF-fixed transfers. Reprice only the unpaid remainder.
export function correctedTerms(t, terms, total, share, privatePreview = false) {
  const { earned, paidMargin } = progress(t, terms);
  const paidCost = convert(t.paid, t.rate);
  const paidGross = terms.loss ? convert(t.paid, terms.rate) : paidCost + paidMargin;
  const gross = amount(
    paidGross + convert(total - t.paid, terms.rate, "FCFA", terms.roundGNF ?? 1),
    "Contre-valeur",
    true,
  );
  const loss = Math.max(0, share - gross);
  if (loss > terms.loss) {
    const extra = (loss - terms.loss).toLocaleString("fr-FR");
    check(false, privatePreview
      ? "Cette demande créerait une perte supplémentaire de " + extra +
        " GNF à couvrir. Le transfert reste actif et la caisse est inchangée."
      : "Le correspondant doit couvrir la perte supplémentaire avant correction.");
  }
  check(
    Math.max(0, gross - share) >= paidMargin,
    "Écart d’arrondi sur les versements déjà réalisés.",
    409,
  );
  return {
    ...terms,
    gross,
    share,
    total,
    loss,
    anchor: { paid: t.paid, earned, margin: paidMargin },
  };
}

function projection(t, terms) {
  const { potential, earned, collected } = progress(t, terms);
  const withdrawn = terms.withdrawn ?? 0;
  const allocated = terms.allocated ?? 0;
  const incomplete = terms.openingLimit != null || (t.advance && !terms.clientId);
  const blocked = incomplete || t.status === "verify" || t.status === "incident";
  const available = blocked ? 0 : Math.max(0, earned - withdrawn - allocated);
  return {
    ...(terms.clientId && { clientId: terms.clientId }),
    currency: terms.currency ?? "FCFA",
    fixed: terms.fixed ?? t.total,
    rate: terms.rate,
    gross: terms.gross,
    repaid: terms.repaid,
    debt: debtOf(terms),
    loss: terms.loss,
    refund: terms.refund ?? 0,
    earned,
    potential,
    withdrawn,
    allocated,
    available,
    pending: Math.max(0, collected - withdrawn - allocated - available - (terms.openingLimit ?? 0)),
    covered: terms.covered ?? 0,
    recovered: terms.recovered ?? 0,
    incomplete,
  };
}

export function financeView(s, memberId) {
  const member = correspondent(s, memberId);
  const transfers = ownTransfers(s, memberId);
  const missing = missingReferences(s, transfers);
  const clients = localClients(s, memberId).map(({ id, name, phone, address, notes }) => ({
    id,
    name,
    phone,
    address,
    notes,
    debt: 0,
    unresolved: missing({ id, name }),
  }));
  const byClient = new Map(clients.map((c) => [c.id, c]));
  const ids = new Set(transfers.map((t) => t.id));
  const receipts = (s.private.clientReceipts ?? []).filter((r) => ids.has(r.transferId));
  const movements = (s.private.financeMovements ?? [])
    .filter((event) => event.correspondentId === memberId)
    .map((event) => event.row);
  const privateTerms = {};
  let available = 0,
    pending = 0,
    privateCash = 0,
    debt = 0,
    incomplete = 0;
  for (const t of transfers) {
    const terms = recordedTerms(s, t);
    if (!terms) {
      incomplete++;
      continue;
    }
    const v = projection(t, terms);
    privateTerms[t.id] = v;
    if (v.incomplete) incomplete++;
    const client = byClient.get(v.clientId);
    if (client) client.debt += v.debt;
    debt += v.debt;
    available += v.available;
    pending += v.pending;
    // Company money can already have been delivered on an order. Subtract
    // its original credit here, then add only the current company balance.
    privateCash +=
      v.repaid +
      (terms.contributedLoss ?? v.loss) +
      v.covered -
      (terms.refunded ?? 0) -
      t.held -
      v.withdrawn -
      v.allocated -
      (terms.openingLimit ?? 0);
  }
  const physical = member.gnf + privateCash;
  for (const n of [debt, available, pending, privateCash, physical]) amount(n, "Solde privé", true);
  return {
    clients,
    receipts,
    privateTerms,
    movements,
    available,
    pending,
    physical,
    privateCash,
    debt,
    incomplete,
  };
}

export function clientReceipt(s, t, ctx, kind, value, allocations = []) {
  const terms = s.private.terms[t.id];
  const balance =
    kind === "repayment"
      ? ownTransfers(s, ctx.memberId).reduce((total, row) => {
          const data = s.private.terms[row.id];
          return (
            total +
            (row.advance && data?.clientId === terms.clientId && (terms.clientId || row === t)
              ? debtOf(data)
              : 0)
          );
        }, 0)
      : debtOf(terms);
  const receipt = {
    id: id(),
    ref: ref("CLI"),
    kind,
    at: ctx.now,
    transferId: t.id,
    transferRef: t.ref,
    client: t.client,
    beneficiary: t.beneficiary,
    total: t.total,
    gross: terms.gross,
    amount: value,
    balance,
    allocations,
  };
  (s.private.clientReceipts ??= []).unshift(receipt);
  return receipt.id;
}

export function recordMovement(s, ctx, kind, t, value, profit = 0, allocations = []) {
  const row = {
    id: id(),
    ref: ref("PRV"),
    at: ctx.now,
    kind,
    ...(t && { transferId: t.id }),
    amount: value,
    profit,
    contribution: ["loss", "coverage"].includes(kind) ? value - profit : 0,
    allocations,
  };
  (s.private.financeMovements ??= []).unshift({ correspondentId: ctx.memberId, row });
  return row;
}

export function useProfit(s, memberId, value, key) {
  let remaining = value;
  const allocations = [];
  for (const t of oldest(ownTransfers(s, memberId))) {
    if (!remaining) break;
    const terms = recordedTerms(s, t);
    if (!terms) continue;
    const used = Math.min(remaining, projection(t, terms).available);
    if (used) {
      allocations.push({ transferId: t.id, ref: t.ref, amount: used });
      remaining -= used;
    }
  }
  check(!remaining, "Les bénéfices disponibles ne couvrent pas ce montant.", 409);
  for (const row of allocations) {
    const terms = s.private.terms[row.transferId];
    terms[key] = (terms[key] ?? 0) + row.amount;
  }
  return allocations;
}

function withdrawProfit(s, p, ctx) {
  requireOrigin(ctx);
  correspondent(s, ctx.memberId);
  const value = amount(p.amount);
  const allocations = useProfit(s, ctx.memberId, value, "withdrawn");
  const row = recordMovement(s, ctx, "withdrawal", null, value, value, allocations);
  return { id: row.id, ref: row.ref, amount: value };
}

function reconcileTransfer(s, p, ctx) {
  requireOrigin(ctx);
  const t = requireTransfer(s, p, ctx);
  check(
    field(p.reference, "Référence") === (t.externalRef || t.ref),
    "Vérifiez la référence d’origine.",
  );
  const records = (s.private.terms ??= {});
  const existing = recordedTerms(s, t);
  if (existing?.openingLimit != null) {
    const withdrawn = amount(p.withdrawn, "Bénéfices déjà retirés", true);
    check(withdrawn <= existing.openingLimit, "Retraits supérieurs à la marge d’origine.");
    existing.withdrawn = withdrawn;
    delete existing.openingLimit;
    return { ref: t.ref };
  }
  check(!existing || (t.advance && !existing.clientId), "Ce dossier est déjà rapproché.", 409);
  check(t.status !== "incident", "Régularisez le trop-versé avant la reprise.", 409);
  const client = t.advance || p.clientId ? requireClient(s, ctx.memberId, p.clientId) : null;
  const gross = amount(p.gross);
  const repaid = amount(p.repaid, "Montant déjà encaissé", true);
  const rate = Number(p.clientRate);
  check(repaid <= gross && (t.advance || repaid === gross), "Montant encaissé incohérent.");
  if (existing) {
    check(
      existing.gross === gross && existing.repaid === repaid && existing.rate === rate,
      "Les montants diffèrent de l’historique privé.",
      409,
    );
  } else {
    check(
      convert(t.total, p.clientRate) === gross ||
        convert(t.total, p.clientRate, "FCFA", s.settings.roundGNF) === gross ||
        convert(gross, p.clientRate, "GNF", s.settings.roundFCFA) === t.total,
      "Le taux client ne correspond pas aux montants saisis.",
    );
  }
  const share = t.status === "cancelled" ? convert(t.total, t.rate) : t.companyShare;
  let terms = {
    ...existing,
    fixed: existing?.fixed ?? t.total,
    currency: existing?.currency ?? "FCFA",
    ...(client && { clientId: client.id }),
    rate,
    gross,
    repaid,
    share,
    total: t.total,
    loss: Math.max(0, share - gross),
  };
  check(
    companyTarget(terms, share, repaid) === t.held,
    "La part entreprise ne correspond pas au registre.",
    409,
  );
  const atOpening = t.externalRef ? { ...t, paid: t.previous } : t;
  const limit = progress(atOpening, terms).earned;
  if (t.status === "cancelled") {
    const value = convert(t.paid, t.rate);
    const refund = s.refunds.find((r) => r.transferId === t.id && !r.paid);
    check(
      (refund?.amount ?? 0) === Math.max(0, t.held - value),
      "Vérifiez la restitution d’ouverture.",
      409,
    );
    terms = { ...correctedTerms(t, terms, t.paid, value), contributedLoss: terms.loss };
    terms.refund = Math.max(0, repaid - terms.gross);
  }
  if (p.withdrawn == null) terms.openingLimit = limit;
  else {
    terms.withdrawn = amount(p.withdrawn, "Bénéfices déjà retirés", true);
    check(terms.withdrawn <= limit, "Retraits supérieurs à la marge d’origine.");
  }
  records[t.id] = terms;
  return { ref: t.ref };
}

export const financeActions = { saveClient, reconcileTransfer, withdrawProfit };
