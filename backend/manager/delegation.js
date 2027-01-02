import { createHash } from "node:crypto";
import { check } from "./core.js";
import { mobileView } from "./mobileMoney.js";
import { localPermissions } from "./localTeam.js";
import { canReveal, counterRevision, refusalLabels } from "./correspondent.js";
import { financeView, oldest, recordedTerms } from "./privateFinance.js";
import { orderView } from "./orderClaims.js";

const denied = "Cette opération n’est pas autorisée dans cet établissement.";
const allow = (ok) => check(ok, denied, 403);
const orderActions = ["orderClaim", "orderRelease", "orderReview", "orderDeliver"];
const permissions = {
  saveClient: "advance",
  repayAdvance: "repay",
  reportDefault: "advance",
  ...Object.fromEntries(orderActions.map((action) => [action, "order"])),
};

export function delegatedSession(s, memberId, userId) {
  const rights = localPermissions(s, memberId, userId);
  allow(rights.length);
  const owner = s.members.find((m) => m.id === memberId);
  const team = s.private.teams.find(
    (row) =>
      !row.retired &&
      row.memberId === memberId &&
      row.membershipId === owner.membershipId &&
      row.ownerId === owner.userId,
  );
  const member = team?.members.find(
    (row) => row.userId === String(userId) && row.status === "active",
  );
  allow(member && member.id);
  return { owner, member, userId: String(userId), memberId, permissions: rights, delegated: true };
}

function attribution(s, key) {
  return Object.hasOwn(s.private.localAuthors ?? {}, key) ? s.private.localAuthors[key] : undefined;
}
function ownTransfer(s, viewer, t) {
  return t?.correspondentId === viewer.memberId && attribution(s, t.id)?.id === viewer.member.id;
}
function clientRate(s, m) {
  return s.private.clientRates?.[m.id] ?? m.rate ?? s.settings.rate;
}

// Re-publishing a rate, even unchanged, requires new consent. Creating a
// customer or recording a repayment does not change the quote itself.
function offerVersion(s, memberId) {
  const global = s.audit.find(
    (e) => e.action === "settings" || (e.action === "member" && e.ref === memberId),
  );
  const local = s.private.journals?.[memberId]?.find((e) => e.action === "setClientRate");
  return [global?.id, local?.id].join("/");
}

// Explicit allow-list, independent of the much broader rights of the account holder.
export function authorizeLocal(s, viewer, action, p) {
  const has = (right) => viewer.permissions.includes(right);
  if (action === "requestMobile") {
    allow(has("transfer") && !p.acceptLoss && !p.coverage && p.expectedRate == null);
    check(
      p.offerVersion === offerVersion(s, viewer.memberId) &&
        p.clientRate === clientRate(s, viewer.owner),
      "Le taux a changé. Relisez la demande.",
      409,
    );
    return;
  }
  if (action === "collectTransfer") {
    allow(has(p.advance === true ? "advance" : "transfer"));
    allow(!p.clientId || has("advance"));
    allow(!p.acceptLoss && !p.coverage && p.expectedRate == null);
    check(
      Number.isFinite(p.clientRate) &&
        p.clientRate > 0 &&
        p.clientRate * 5000 <= Number.MAX_SAFE_INTEGER,
      "Taux client invalide.",
    );
    allow(has("rate") || p.clientRate === clientRate(s, viewer.owner));
    return;
  }
  if (["requestChange", "revealCode", "reportDefault"].includes(action)) {
    const t = s.transfers.find((t) => t.id === p.transferId);
    allow(ownTransfer(s, viewer, t) && has(t.advance ? "advance" : "transfer"));
    if (action === "requestChange") allow(p.kind === "name" && !t.paid && t.status === "pending");
    if (action === "reportDefault") allow(t.advance);
    return;
  }
  allow(Object.hasOwn(permissions, action) && has(permissions[action]));
  if (action === "saveClient") allow(p.id == null && !p.notes && !p.address);
  if (action === "repayAdvance") {
    const t = s.transfers.find(
      (t) => t.id === p.transferId && t.correspondentId === viewer.memberId,
    );
    allow(
      t?.advance && !["incident", "verify"].includes(t.status) && recordedTerms(s, t)?.clientId,
    );
  }
}

// Attribution belongs to this particular delegation, not to an email or a display name.
export function recordLocal(s, viewer, action, p, result, ctx) {
  const author = { id: viewer.member.id, name: viewer.member.name };
  const authors = (s.private.localAuthors ??= {});
  if (action === "collectTransfer" || action === "requestMobile") authors[result.id] = author;
  if (action === "requestMobile") authors[result.transferId] = author;
  if (result.receiptId) authors[result.receiptId] = author;
  if (action === "reportDefault" || action === "requestChange") {
    (s.private.localEvents ??= []).unshift({
      id: ctx.localEvent,
      transferId: p.transferId,
      at: ctx.now,
      author,
      kind: action === "reportDefault" ? "default" : "name",
    });
  }
}

function history(t) {
  // Private and company-side movements include confidential amounts in free text.
  return t.history
    .filter((h) => !/entreprise|créance régularisée|perte justifiée|récupération/i.test(h.label))
    .map((h) => ({
      at: h.at,
      actor: h.actor,
      label: Object.hasOwn(refusalLabels, h.refusedKind) ? refusalLabels[h.refusedKind] : h.label,
    }));
}

export function delegatedView(s, v) {
  const has = (right) => v.permissions.includes(right);
  const reports = has("reports");
  // Scope the public key to this establishment and the original delegation.
  // Entries predating delegation belong to the holder, even after a name change.
  const actorKey = (delegateId) =>
    createHash("sha256")
      .update(JSON.stringify([s.companyId, v.memberId, delegateId ?? null]))
      .digest("hex")
      .slice(0, 24);
  const local = (row) => row.correspondentId === v.memberId;
  const rows = s.transfers.filter(local);
  const byId = new Map(rows.map((t) => [t.id, t]));
  const advances = new Map(s.advances.filter(local).map((a) => [a.transferId, a]));
  const finance = financeView(s, v.memberId);
  const receipts = [],
    activity = [];
  const transfers = rows
    .filter((t) => ownTransfer(s, v, t))
    .map((t) => {
      const a = advances.get(t.id);
      const terms = recordedTerms(s, t);
      const enabled = has(t.advance ? "advance" : "transfer");
      const id = t.id;
      const debt = finance.privateTerms[id].debt;
      return {
        id,
        ref: t.ref,
        client: t.client,
        beneficiary: t.beneficiary,
        at: t.at,
        total: t.total,
        paid: t.paid,
        status: t.status,
        advance: t.advance,
        history: history(t),
        canReveal: enabled && canReveal(t),
        ...(t.mobileId && { mobileId: t.mobileId }),
        canCorrect: !t.mobileId && enabled && t.status === "pending" && !t.paid,
        canReport:
          enabled &&
          !!a &&
          debt > 0 &&
          a.due > 0 &&
          !a.unrecoverable &&
          !["verify", "incident"].includes(t.status),
        reported: !!a?.unrecoverable && debt > 0,
        rate: terms.rate,
        gross: terms.gross,
        repaid: terms.repaid,
        debt,
        clientId: terms.clientId,
        refunded: terms.refunded ? true : terms.refund ? false : undefined,
      };
    });
  for (const r of finance.receipts) {
    const t = byId.get(r.transferId);
    const author = attribution(s, r.id);
    const mine = author?.id === v.member.id;
    if (mine) {
      // A repayment receipt only describes this payment and its allocation.
      receipts.push(r.kind === "repayment" ? { ...r, beneficiary: "", total: 0, gross: 0 } : r);
    }
    if (!reports && !mine) continue;
    activity.push({
      id: r.id,
      at: r.at,
      ref: r.kind === "repayment" || r.kind === "refund" ? r.ref : r.transferRef,
      name: r.client,
      kind: r.kind,
      amount: r.kind === "advance" ? r.gross : r.amount,
      status: ["advance", "cash"].includes(r.kind) ? t.status : "done",
      mine,
      actor: author?.name ?? v.owner.name,
      actorKey: actorKey(author?.id),
      receipt: mine ? r.id : undefined,
      transferId: ownTransfer(s, v, t) ? t.id : undefined,
    });
  }
  for (const e of s.private.localEvents ?? []) {
    const t = byId.get(e.transferId);
    const mine = e.author.id === v.member.id;
    if (!t || (!reports && !mine)) continue;
    activity.push({
      id: e.id,
      at: e.at,
      ref: t.ref,
      kind: e.kind,
      amount: 0,
      status: "done",
      actor: e.author.name,
      actorKey: actorKey(e.author.id),
      name: t.client,
      mine,
      transferId: mine ? t.id : undefined,
    });
  }
  const orders = [];
  if (has("order") || reports) {
    for (const o of s.orders.filter(local)) {
      const order = orderView(s, o, v, actorKey);
      if (
        has("order") &&
        ((!o.cancelled && o.sent < o.amount) || order.deliveries.some((d) => d.mine) || reports)
      )
        orders.push(order);
      for (const d of order.deliveries) {
        if (!reports && !d.mine) continue;
        activity.push({
          id: d.id ?? o.id + d.at,
          ref: o.ref,
          at: d.at,
          name: o.recipient,
          kind: "order",
          amount: d.amount,
          status: "done",
          mine: !!d.mine,
          actor: d.actor,
          actorKey: d.actorKey,
        });
      }
    }
  }
  const clients =
    has("advance") || has("repay")
      ? finance.clients
          .filter((c) => has("advance") || c.debt || c.unresolved.length)
          .map((c) => ({
            id: c.id,
            phone: c.phone,
            name: c.name,
            debt: c.debt,
            unresolved: !!c.unresolved.length,
          }))
      : [];
  const debts = has("repay")
    ? oldest(rows).flatMap((t) => {
        const x = finance.privateTerms[t.id];
        return t.advance && x?.clientId && x.debt && !["verify", "incident"].includes(t.status)
          ? [{ clientId: x.clientId, transferId: t.id, ref: t.ref, at: t.at, debt: x.debt }]
          : [];
      })
    : [];
  return {
    companyId: s.companyId,
    companyName: s.companyName,
    memberId: v.memberId,
    userId: v.userId,
    ownerName: v.owner.name,
    name: v.member.name,
    permissions: v.permissions,
    revision: s.revision,
    privateRevision: counterRevision(s, v.memberId),
    mobileMoney: mobileView(s, v.memberId, v),
    ...(has("rate") || has("transfer") || has("advance")
      ? {
          offerVersion: offerVersion(s, v.memberId),
          clientRate: clientRate(s, v.owner),
          settings: { roundGNF: s.settings.roundGNF, roundFCFA: s.settings.roundFCFA },
        }
      : {}),
    transfers,
    clients,
    debts,
    receipts,
    orders,
    activity: activity.sort((a, b) => b.at.localeCompare(a.at)),
  };
}
