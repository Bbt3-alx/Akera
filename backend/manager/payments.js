import { amount, check, field, id } from "./core.js";
import { moveCash } from "./treasuryCash.js";
import { reservationsFor, reserves } from "./treasuryReserves.js";
import { issueReceipt } from "./paymentsReceipt.js";
import {
  clientReceipt,
  companyTarget,
  correctedTerms,
  debtOf,
  oldest,
  recordedTerms,
  recordMovement,
  requireClient,
  requireOrigin,
  useProfit,
  verifiedClient,
} from "./privateFinance.js";
import {
  activateCode,
  convert,
  correspondent,
  createTransfer,
  log,
  openIncident,
  ref,
  rebuildStatus,
  requireTransfer,
  revokeCode,
  trackAdvance,
} from "./paymentsBook.js";

export { importCollections, initializePayments } from "./paymentsBook.js";

const payable = (t) => ["pending", "partial"].includes(t.status);
const evidenceKey = (text) =>
  text
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[^\p{Letter}\p{Number}]/gu, "");
const advanceFor = (s, t) => s.advances.find((a) => a.transferId === t.id);
const origin = { roles: ["correspondent"] };

export const paymentAccess = {
  collectTransfer: origin,
  repayAdvance: origin,
  coverAdvance: origin,
  reportDefault: origin,
  refundTransfer: origin,
  requestChange: { roles: ["correspondent", "manager"] },
  payTransfer: { roles: ["employee", "manager"], permission: "pay" },
};

function collectTransfer(s, p, ctx, mobileId) {
  if (ctx.correspondentWorkspace) requireOrigin(ctx);
  const member = correspondent(s, ctx.memberId);
  const currency = p.currency ?? "FCFA";
  const rate = member.rate ?? s.settings.rate;
  check(
    p.expectedRate == null || Number(p.expectedRate) === rate,
    "Le taux entreprise a changé. Relisez les conditions.",
    409,
  );
  check(["GNF", "FCFA"].includes(currency), "Devise invalide.");
  const fixed = amount(p.amount);
  const clientRate = p.clientRate ?? rate;
  const total = currency === "FCFA" ? fixed : convert(fixed, clientRate, "GNF", s.settings.roundFCFA);
  const gross = currency === "GNF" ? fixed : convert(fixed, clientRate, "FCFA", s.settings.roundGNF);
  check(p.advance == null || typeof p.advance === "boolean", "Mode de transfert invalide.");
  const advance = p.advance === true;
  const client = advance && ctx.correspondentWorkspace
    ? verifiedClient(s, member.id, p.clientId)
    : p.clientId ? requireClient(s, member.id, p.clientId) : null;
  const share = convert(total, rate);
  const loss = Math.max(0, share - gross);
  check(!ctx.delegated || !loss,
    "Ce taux nécessite l’intervention de votre correspondant. Veuillez le contacter pour poursuivre.");
  check(!loss || !ctx.correspondentWorkspace || p.acceptLoss === true,
    "Acceptez explicitement la perte avant de confirmer.");
  check(
    amount(p.coverage ?? 0, "Couverture", true) === loss,
    "Couvrez exactement la perte avant de confirmer cette opération.",
  );
  const t = createTransfer(s, { ...p, client: client?.name ?? p.client, correspondentId: member.id },
    ctx.now, total, rate, advance);
  t.held = advance ? loss : share;
  member.gnf = amount(member.gnf + t.held, "Avoir", true);
  if (advance) trackAdvance(s, t);
  // Private terms never enter the manager response, journal or receipt.
  const terms = (s.private.terms ??= {});
  terms[t.id] = {
    fixed, currency, rate: Number(clientRate), gross, share, total, loss, repaid: advance ? 0 : gross,
    ...(client && { clientId: client.id }), roundGNF: s.settings.roundGNF,
  };
  if (loss) recordMovement(s, ctx, "loss", t, loss);
  // Mobile deposits are settled by the company, never by a withdrawal code.
  if (mobileId) t.mobileId = mobileId;
  else activateCode(s, t);
  t.shareable = false;
  log(t, ctx, advance ? "Avance confirmée" : "Collecte confirmée");
  const receiptId = clientReceipt(s, t, ctx, advance ? "advance" : "cash", advance ? 0 : gross);
  return { id: t.id, ref: t.ref, code: t.code, total: t.total, receiptId };
}

function privateTerms(s, t) {
  const terms = recordedTerms(s, t);
  check(terms, "Le correspondant doit d’abord compléter ce dossier.", 409);
  return terms;
}

function repayAdvance(s, p, ctx) {
  if (ctx.correspondentWorkspace) requireOrigin(ctx);
  const source = requireTransfer(s, p, ctx);
  check(source.advance, "Aucune avance pour ce transfert.");
  const { clientId } = privateTerms(s, source);
  if (ctx.correspondentWorkspace || clientId) verifiedClient(s, ctx.memberId, clientId);
  const member = correspondent(s, ctx.memberId);
  const candidates = oldest(s.transfers.filter((t) =>
    t.advance && t.correspondentId === member.id &&
    (clientId ? s.private.terms?.[t.id]?.clientId === clientId : t === source) &&
    t.status !== "incident" && t.status !== "verify",
  ));
  const byId = new Map(candidates.map((t) => [t.id, t]));
  const allocations = p.allocations;
  check(allocations == null || Array.isArray(allocations), "Répartition invalide.");
  const value = amount(p.amount);
  let remaining = value;
  const rows = allocations ?? candidates.map((t) => ({ transferId: t.id }));
  const plan = [];
  for (const row of rows) {
    if (!remaining && !allocations) break;
    const t = byId.get(row?.transferId);
    check(t, "Avance répétée ou étrangère à cette fiche client.");
    byId.delete(t.id);
    const terms = privateTerms(s, t);
    const debt = debtOf(terms);
    const paid = allocations ? amount(row.amount) : Math.min(remaining, debt);
    if (!paid) continue;
    check(paid <= debt && paid <= remaining, "Répartition supérieure à la dette.");
    remaining -= paid;
    const target = companyTarget(terms, terms.share ?? t.companyShare, terms.repaid + paid);
    const delta = Math.max(0, target - t.held);
    const entry = advanceFor(s, t);
    check(entry && delta <= entry.due, "Créance incohérente.", 409);
    const recovered = Math.max(0, (terms.covered ?? 0) - Math.max(0, t.held - target));
    plan.push({ t, entry, terms, paid, delta, recovered });
  }
  check(!remaining, "Répartition incomplète ou supérieure à la dette.");
  member.gnf = amount(plan.reduce((n, r) => n + r.delta, member.gnf), "Avoir", true);
  const details = [];
  for (const { t, entry, terms, paid, delta, recovered } of plan) {
    if (delta) {
      t.held += delta;
      entry.due -= delta;
      log(t, ctx, "Encaissement entreprise · " + delta + " GNF");
    }
    terms.repaid += paid;
    if (recovered > (terms.recovered ?? 0)) {
      recordMovement(s, ctx, "recovery", t, recovered - (terms.recovered ?? 0));
      terms.recovered = recovered;
    }
    details.push({ transferId: t.id, ref: t.ref, amount: paid, balance: debtOf(terms) });
  }
  const receiptId = clientReceipt(s, source, ctx, "repayment", value, details);
  return { ref: source.ref, receiptId };
}

function reportDefault(s, p, ctx) {
  if (ctx.correspondentWorkspace) requireOrigin(ctx);
  const t = requireTransfer(s, p, ctx);
  check(!["incident", "verify"].includes(t.status), "Ce dossier est en vérification.", 409);
  const entry = advanceFor(s, t);
  check(entry?.due > 0 && !entry.unrecoverable, "Aucune nouvelle créance à signaler.");
  entry.unrecoverable = true;
  log(t, ctx, "Impayé signalé · créance maintenue sur le correspondant");
  return { ref: t.ref };
}

function coverAdvance(s, p, ctx) {
  if (ctx.correspondentWorkspace) requireOrigin(ctx);
  const t = requireTransfer(s, p, ctx);
  check(!["incident", "verify"].includes(t.status), "Ce dossier est en vérification.", 409);
  const a = advanceFor(s, t);
  const value = amount(p.amount);
  const profit = amount(p.profit ?? 0, "Bénéfices affectés", true);
  check(a?.unrecoverable && value <= a.due && profit <= value, "Couverture invalide.");
  const terms = privateTerms(s, t);
  const member = correspondent(s, ctx.memberId);
  const after = amount(member.gnf + value, "Avoir");
  const allocations = useProfit(s, ctx.memberId, profit, "allocated");
  terms.covered = (terms.covered ?? 0) + value;
  member.gnf = after;
  t.held += value;
  a.due -= value;
  recordMovement(s, ctx, "coverage", t, value, profit, allocations);
  log(t, ctx, "Créance régularisée · " + value + " GNF");
  return { ref: t.ref };
}

function verifyTransfer(s, p, ctx) {
  const t = requireTransfer(s, p, ctx);
  check(t.status === "verify", "Ce dossier n’est pas à vérifier.", 409);
  const installment = t.installments?.find((row) => !row.proof && !row.verified);
  check(!installment || p.reference === installment.reference, "Relisez le versement à vérifier.", 409);
  const list = p.proofs;
  check(
    Array.isArray(list) && (list.length === 2 || (list.length === 1 && list[0]?.original === true)),
    "Présentez l’original ou deux preuves concordantes.",
  );
  const proofs = list.map((item) => {
    check(
      item && amount(item.amount, "Montant de la pièce", true) === (installment?.amount ?? t.previous),
      "Les justificatifs ne correspondent pas au cumul déclaré.",
    );
    return field(item.reference, "Référence du justificatif");
  });
  const keys = proofs.map(evidenceKey);
  check(keys.every(Boolean) && new Set(keys).size === proofs.length, "Choisissez des pièces distinctes.");
  if (installment) installment.verified = true;
  if (!t.installments?.some((row) => !row.proof && !row.verified)) {
    rebuildStatus(s, t);
    if (payable(t)) activateCode(s, t);
  }
  const label =
    list.length === 1 ? "Justificatif original vérifié" : "Deux preuves concordantes vérifiées";
  log(t, ctx, label + (installment ? " · " + installment.reference : ""), { proofs });
  return { ref: t.ref };
}

async function payTransfer(s, p, ctx) {
  const t = requireTransfer(s, p, ctx);
  check(
    !t.mobileId && payable(t) && t.code && t.code === field(p.code, "Code").toUpperCase(),
    "Code invalide ou dossier non payable.",
    409,
  );
  const value = amount(p.amount);
  const remaining = t.total - t.paid - value;
  check(remaining >= 0, "Le montant dépasse le reste à payer.", 409);
  check(!remaining || p.agreement === true, "L’accord du bénéficiaire est nécessaire pour une tranche.");
  check(p.identityChecked === true, "Contrôlez la pièce du bénéficiaire à chaque passage.");
  const document =
    t.initial >= s.settings.threshold
      ? {
          documentType: field(p.documentType, "Type de pièce", 60),
          documentNumber: field(p.documentNumber, "Numéro de pièce", 80),
        }
      : {};
  return postPayment(s, t, ctx, value, { ...document, identityChecked: true, agreement: !!remaining });
}

// Internal posting after checking either the withdrawal code and identity or
// the company's Mobile Money confirmation. Only the former accepts instalments.
export async function postPayment(s, t, ctx, value, details, mobileRef) {
  const remaining = t.total - t.paid - value;
  const cashId = ctx.role === "employee" ? ctx.memberId : "main";
  const line = moveCash(s, ctx, cashId, -value, mobileRef ? "Dépôt Mobile Money" : "Versement", mobileRef ?? ref("VRS"));
  const margin = Math.round(value * t.rate - value * s.cost);
  check(Number.isSafeInteger(margin), "Marge hors limites.");
  const row = {
    ...line,
    ...details,
    transferId: t.id,
    amount: value,
    remaining,
    rate: t.rate,
    cost: s.cost,
    margin,
  };
  s.payments.unshift(row);
  t.paid += value;
  rebuildStatus(s, t);
  await issueReceipt(s, t, row, ctx);
  return { id: row.id, ref: row.ref, amount: value, cumulative: t.paid, remaining, cash: row.after };
}

function requestChange(s, p, ctx) {
  const t = requireTransfer(s, p, ctx);
  check(!t.mobileId, "Traitez ce dépôt depuis Mobile Money.", 409);
  check(payable(t), "Ce dossier ne peut plus recevoir de demande.", 409);
  const kind = p.kind;
  check(["cancel", "amount", "name", "replace", "hold"].includes(kind), "Type de demande inconnu.");
  check(kind !== "hold" || ctx.role === "manager", "Suspension non autorisée.", 403);
  check(kind !== "replace" || !t.paid, "Le bénéficiaire a déjà reçu un versement.");
  const change = { kind, at: ctx.now, actor: ctx.actorName, reason: field(p.reason, "Motif", 300) };
  if (kind === "amount") change.total = amount(p.total, "Nouveau total");
  if (ctx.correspondentWorkspace && (kind === "cancel" || (kind === "amount" && change.total >= t.paid))) {
    const total = kind === "cancel" ? t.paid : change.total;
    const terms = recordedTerms(s, t);
    if (terms || kind === "amount") {
      const proposed = correctedTerms(t, privateTerms(s, t), total, convert(total, t.rate), true);
      check(kind === "cancel" || !t.advance || proposed.repaid <= proposed.gross,
        "Le montant corrigé est inférieur au montant déjà encaissé.");
    }
  }
  if (kind === "name" || kind === "replace") {
    change.beneficiary = field(p.beneficiary, "Nouveau nom", 100);
    check(change.beneficiary !== t.beneficiary, "Nom identique.");
    if (!t.paid && kind === "name" && ctx.role === "correspondent") {
      log(t, ctx, t.beneficiary + " → " + change.beneficiary, { reason: change.reason });
      t.beneficiary = change.beneficiary;
      return { ref: t.ref };
    }
  }
  t.request = change;
  t.status = "suspended";
  log(t, ctx, "Paiement suspendu", { reason: change.reason });
  return { ref: t.ref };
}

export function approveCancellation(s, t, ctx) {
  const value = Math.min(t.companyShare, convert(t.paid, t.rate));
  const refund = Math.max(0, t.held - value);
  const advance = advanceFor(s, t);
  const terms = recordedTerms(s, t);
  if (terms) {
    const corrected = correctedTerms(t, terms, t.paid, value);
    corrected.refund = Math.max(0, terms.repaid - corrected.gross);
    corrected.contributedLoss = terms.loss;
    s.private.terms[t.id] = corrected;
  }
  if (advance) advance.due = Math.max(0, value - t.held);
  t.status = "cancelled";
  revokeCode(s, t);
  // The GNF remain held until actual restitution. Reserve only the excess.
  t.companyShare = Math.max(value, t.held);
  if (refund)
    s.refunds.push({
      id: id(),
      transferId: t.id,
      correspondentId: t.correspondentId,
      amount: refund,
      paid: 0,
      at: ctx.now,
    });
}

function adjustTotal(s, t, total, ctx, reason) {
  if (total < t.paid) {
    openIncident(s, t, total, ctx, reason);
    return;
  }
  const next = convert(total, t.rate);
  const terms = privateTerms(s, t);
  const corrected = correctedTerms(t, terms, total, next);
  check(
    !t.advance || terms.repaid <= corrected.gross,
    "Le montant corrigé est inférieur au montant déjà encaissé.",
  );
  if (!t.advance) corrected.repaid = corrected.gross;
  const alreadyCovered = (terms.covered ?? 0) - (terms.recovered ?? 0);
  const held = t.advance
    ? Math.min(next, companyTarget(corrected, next, terms.repaid) + alreadyCovered)
    : next;
  const delta = held - t.held;
  if (delta < 0) {
    check(
      -delta <= Math.min(reservationsFor(s, t.correspondentId).available, reserves(s).free),
      "La correction entamerait des fonds réservés.",
      409,
    );
  }
  const member = correspondent(s, t.correspondentId);
  member.gnf = amount(member.gnf + delta, "Avoir", true);
  const a = advanceFor(s, t);
  if (a) a.due = next - held;
  s.private.terms[t.id] = corrected;
  t.held = held;
  t.companyShare = next;
  log(t, ctx, "Montant corrigé · " + t.total + " → " + total + " FCFA", { reason });
  t.total = total;
}

function decideChange(s, p, ctx) {
  const t = requireTransfer(s, p, ctx);
  if (payable(t) && p.kind === "cancel" && p.approve === true) requestChange(s, p, ctx);
  const change = t.request;
  check(
    t.status === "suspended" && change && typeof p.approve === "boolean",
    "Aucune demande en attente.",
    409,
  );
  const reason = field(p.reason, "Motif de décision", 300);
  if (p.approve) {
    if (change.kind === "cancel" || (change.kind === "hold" && p.kind === "cancel")) {
      approveCancellation(s, t, ctx);
    } else if (change.kind === "amount") {
      adjustTotal(s, t, change.total, ctx, reason);
    } else if (change.kind === "name" || change.kind === "replace") {
      const proofs = [];
      if (t.paid) {
        check(
          change.kind === "name" && p.samePerson === true,
          "Vérifiez qu’il s’agit du même bénéficiaire.",
        );
        const previous = s.payments.filter((row) => row.transferId === t.id && row.documentNumber);
        if (p.originalProof) proofs.push(field(p.originalProof, "Justificatif d’origine"));
        else
          check(
            previous.some(
              (row) => row.documentType === p.documentType && row.documentNumber === p.documentNumber,
            ),
            "La pièce ne concorde pas. Le dossier reste suspendu.",
          );
      }
      if (change.kind === "replace") activateCode(s, t);
      log(t, ctx, t.beneficiary + " → " + change.beneficiary, { reason, proofs });
      t.beneficiary = change.beneficiary;
    } else check(false, "Levez la suspension ou annulez le reliquat.");
  }
  if (t.status === "suspended") rebuildStatus(s, t);
  // The stored request is authoritative. A standalone hold has no request to refuse.
  const decision = { reason };
  if (!p.approve && change.kind !== "hold") decision.refusedKind = change.kind;
  log(
    t,
    ctx,
    !p.approve ? "Suspension levée" : t.status === "cancelled" ? "Solde annulé" : "Demande approuvée",
    decision,
  );
  delete t.request;
  return { ref: t.ref };
}

async function refundTransfer(s, p, ctx) {
  if (ctx.correspondentWorkspace) requireOrigin(ctx);
  const t = requireTransfer(s, p, ctx);
  const r = s.refunds.find((r) => r.transferId === t.id && !r.paid);
  const terms = ctx.correspondentWorkspace ? privateTerms(s, t) : recordedTerms(s, t);
  const value = terms?.refund ?? 0;
  check((r || value) && t.status === "cancelled", "Aucun remboursement à remettre.", 409);
  if (r) {
    const coverage = reserves(s).entries.find((e) => e.id === r.id);
    check(coverage?.missing === 0, "Réservation insuffisante pour ce remboursement.", 409);
    const member = correspondent(s, ctx.memberId);
    member.gnf -= r.amount;
    t.held -= r.amount;
    t.companyShare -= r.amount;
    r.paid = r.amount;
    r.receipt = ref("RMB");
    await issueReceipt(s, t, { ref: r.receipt, amount: r.amount }, ctx, true);
    if (terms) {
      const returned = Math.min(r.amount, (terms.covered ?? 0) - (terms.recovered ?? 0));
      const lossReturned = Math.min(r.amount - returned, (terms.contributedLoss ?? terms.loss) - terms.loss);
      if (returned) terms.recovered = (terms.recovered ?? 0) + returned;
      if (returned + lossReturned > 0) recordMovement(s, ctx, "recovery", t, returned + lossReturned);
    }
    log(t, ctx, "Restitution confirmée");
  }
  const result = { id: t.id, ref: r?.receipt ?? t.ref };
  if (value) {
    terms.refund = 0;
    terms.refunded = value;
    result.receiptId = clientReceipt(s, t, ctx, "refund", value);
  }
  return result;
}

function resolveOverpayment(s, p, ctx) {
  const t = requireTransfer(s, p, ctx);
  const incident = s.incidents.find((r) => r.transferId === t.id && r.remaining);
  check(incident && ["loss", "recovery"].includes(p.kind), "Incident introuvable ou clôturé.", 409);
  const value = amount(p.amount);
  const reason = field(p.reason, "Motif", 300);
  check(value <= incident.remaining, "Le montant dépasse le solde à régulariser.");
  const recovery = p.kind === "recovery";
  if (recovery) moveCash(s, ctx, "main", value, "Récupération", incident.ref, reason);
  incident[recovery ? "recovered" : "loss"] += value;
  incident.remaining -= value;
  if (!incident.remaining) {
    incident.closedAt = ctx.now;
    t.status = "paid";
  }
  log(t, ctx, (recovery ? "Récupération" : "Perte justifiée") + " · " + value + " FCFA", { reason });
  return { ref: incident.ref };
}

export const paymentActions = {
  collectTransfer,
  repayAdvance,
  reportDefault,
  coverAdvance,
  verifyTransfer,
  payTransfer,
  requestChange,
  decideChange,
  refundTransfer,
  resolveOverpayment,
};
