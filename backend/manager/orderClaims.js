import { createHash } from "node:crypto";
import { amount, check, field, id } from "./core.js";
import { localPermissions } from "./localTeam.js";
import { findItem } from "./treasuryCash.js";
import { orderRest } from "./treasuryReserves.js";

// The company transaction serialises these changes with financial commands.
// This deadline can only turn a claim into a blocking review, never release it.
const reviewDelay = 5 * 60 * 1000;
const current = (s, o) => s.private.orderClaims?.find((claim) => claim.orderId === o.id);
const denied = "Vous ne pouvez pas effectuer cette remise.";

function sessionProof(ctx, token) {
  const session = ctx.authSession;
  check(
    session?.digest && (!session.expiresAt || +new Date(session.expiresAt) > Date.parse(ctx.now)),
    "Session expirée. Vérifiez l’état de la remise.",
    403,
  );
  check(
    typeof token === "string" && /^[a-zA-Z0-9_-]{32,128}$/.test(token),
    "Session de remise invalide.",
    403,
  );
  return createHash("sha256")
    .update(JSON.stringify([session.digest, token]))
    .digest("hex");
}

function participant(s, owner, userId) {
  if (!localPermissions(s, owner.id, userId).includes("order")) return;
  return s.private.teams
    .find(
      (team) =>
        !team.retired &&
        team.memberId === owner.id &&
        team.membershipId === owner.membershipId &&
        team.ownerId === owner.userId,
    )
    ?.members.find((m) => m.status === "active" && m.userId === String(userId));
}

function context(s, p, ctx) {
  const o = findItem(s.orders, p.id, "Ordre");
  const owner = findItem(s.members, ctx.memberId, "Correspondant");
  check(
    o.correspondentId === owner.id &&
      owner.role === "correspondent" &&
      owner.status === "active" &&
      ctx.userId,
    denied,
    403,
  );
  let delegateId;
  if (ctx.delegated) {
    delegateId = participant(s, owner, ctx.userId)?.id;
    check(delegateId, denied, 403);
  } else {
    check(
      ctx.role === "correspondent" && (!owner.userId || owner.userId === String(ctx.userId)),
      denied,
      403,
    );
  }
  check(orderRest(o) > 0, "Cet ordre est déjà clos.", 409);
  return { o, owner, delegateId, claim: current(s, o) };
}

export function interruptOrders(s, memberId, userId) {
  for (const claim of s.private?.orderClaims ?? []) {
    if (claim.memberId === memberId && (!userId || claim.userId === String(userId)))
      claim.review = true;
  }
}

function needsReview(s, owner, claim, now) {
  return (
    claim.review ||
    Date.parse(claim.verifyAt) <= now ||
    owner.status !== "active" ||
    (claim.delegateId
      ? participant(s, owner, claim.userId)?.id !== claim.delegateId
      : claim.userId !== owner.userId)
  );
}

export function assertOrderIdle(s, o) {
  check(!current(s, o), "Une remise est en cours ou reste à vérifier sur cet ordre.", 409);
}

export function orderClaim(s, p, ctx) {
  const { o, owner, delegateId } = context(s, p, ctx);
  assertOrderIdle(s, o);
  const proof = sessionProof(ctx, p.token);
  const deadline = Date.parse(ctx.now) + reviewDelay;
  const claim = {
    id: id(),
    orderId: o.id,
    memberId: owner.id,
    userId: String(ctx.userId),
    delegateId,
    actor: ctx.actorName,
    at: ctx.now,
    proof,
    verifyAt: new Date(Math.min(deadline, +(ctx.authSession.expiresAt ?? deadline))).toISOString(),
  };
  (s.private.orderClaims ??= []).push(claim);
  return { ref: o.ref, claimId: claim.id };
}

function requireClaim(claim, p) {
  check(claim && claim.id === p.claimId, "Cette prise en charge n’est plus valable.", 409);
}

function requireDevice(s, { owner, claim, delegateId }, p, ctx) {
  requireClaim(claim, p);
  check(
    claim.userId === String(ctx.userId) &&
      claim.delegateId === delegateId &&
      claim.proof === sessionProof(ctx, p.token),
    "Reprenez depuis l’appareil utilisé pour cette remise.",
    403,
  );
  check(
    !needsReview(s, owner, claim, Date.parse(ctx.now)),
    "Remise à vérifier par le titulaire.",
    409,
  );
}

export function orderReview(s, p, ctx) {
  const info = context(s, p, ctx);
  requireDevice(s, info, p, ctx);
  info.claim.review = true;
  return { ref: info.o.ref };
}

function close(s, { o, claim }, ctx, value, reason) {
  const record = {
    id: claim.id,
    orderId: o.id,
    userId: claim.userId,
    delegateId: claim.delegateId,
    actor: claim.actor,
    claimedAt: claim.at,
    at: ctx.now,
    amount: value,
    ...(value ? { index: o.deliveries.length - 1 } : {}),
    ...(reason ? { reason, verifiedBy: ctx.actorName, verifierId: String(ctx.userId) } : {}),
  };
  (s.private.orderHistory ??= []).push(record);
  s.private.orderClaims = s.private.orderClaims.filter((c) => c !== claim);
  return { ref: o.ref };
}

export function orderRelease(s, p, ctx) {
  const info = context(s, p, ctx);
  requireDevice(s, info, p, ctx);
  return close(s, info, ctx, 0);
}

function deliver(s, { o, owner }, ctx, value) {
  check(
    value <= orderRest(o) && value <= owner.gnf,
    "Remise supérieure au reliquat disponible.",
    409,
  );
  if (o.exchangeId) {
    const e = findItem(s.exchanges, o.exchangeId, "Change");
    check(e.delivered + value <= e.gnf, "Change déjà réglé.", 409);
    e.delivered += value;
  }
  owner.gnf -= value;
  o.sent += value;
  // Names within the establishment stay in the private ledger.
  o.deliveries.push({ at: ctx.now, actor: owner.name ?? ctx.actorName, amount: value });
}

export function orderDeliver(s, p, ctx) {
  const info = context(s, p, ctx);
  const { o, owner, claim } = info;
  const value = amount(p.amount);
  // Legacy single-operator books only. A late request can never fall back
  // to direct delivery after a claim has closed or a delegation has ended.
  if (
    !claim &&
    !ctx.delegated &&
    p.claimId == null &&
    p.token == null &&
    !s.private.teams?.some((team) => team.memberId === owner.id) &&
    !s.private.orderHistory?.some((h) => h.orderId === o.id)
  ) {
    deliver(s, info, ctx, value);
    return { ref: o.ref };
  }
  requireDevice(s, info, p, ctx);
  check(ctx.pinVerified === true, "PIN personnel requis.", 403);
  check(p.attested === true, "Confirmez la remise des espèces.");
  deliver(s, info, ctx, value);
  return close(s, info, ctx, value);
}

export function orderResolve(s, p, ctx) {
  const info = context(s, p, ctx);
  const { owner, claim } = info;
  check(
    !ctx.delegated && ctx.pinVerified === true && owner.userId === String(ctx.userId),
    denied,
    403,
  );
  requireClaim(claim, p);
  check(needsReview(s, owner, claim, Date.parse(ctx.now)), "Remise encore en cours.", 409);
  const reason = field(p.reason, "Motif de la vérification", 300);
  const value = amount(p.amount, "Montant remis", true);
  if (value) deliver(s, info, ctx, value);
  return close(s, info, ctx, value, reason);
}

export function orderView(s, o, viewer, actorKey) {
  const owner = findItem(s.members, viewer.memberId, "Correspondant");
  check(owner.id === o.correspondentId, denied, 403);
  const holder = !viewer.delegated;
  const collective = holder || viewer.permissions?.includes("reports");
  const mine = (row) =>
    holder ? !row?.delegateId : !!row?.delegateId && row.delegateId === viewer.member?.id;
  const records = (s.private.orderHistory ?? []).filter((r) => r.orderId === o.id);
  const indexed = new Map(records.filter((r) => r.amount).map((r) => [r.index, r]));
  const deliveries = o.deliveries.flatMap((d, index) => {
    const record = indexed.get(index);
    if (!collective && !mine(record)) return [];
    return [
      {
        id: record?.id ?? o.id + "-" + index,
        at: d.at,
        amount: d.amount,
        actor: record?.actor ?? d.actor ?? owner.name,
        mine: mine(record),
        ...(actorKey ? { actorKey: actorKey(record?.delegateId) } : {}),
      },
    ];
  });
  const claim = current(s, o);
  return {
    id: o.id,
    ref: o.ref,
    recipient: o.recipient,
    at: o.at,
    actor: o.actor,
    correspondentId: owner.id,
    amount: o.amount,
    sent: o.sent,
    cancelled: o.cancelled,
    deliveries,
    claimRequired: true,
    ...(claim
      ? {
          claim: {
            id: claim.id,
            at: claim.at,
            verifyAt: claim.verifyAt,
            mine: mine(claim),
            status: needsReview(s, owner, claim, Date.now()) ? "review" : "active",
            ...(collective || mine(claim) ? { actor: claim.actor } : {}),
          },
        }
      : {}),
    ...(holder
      ? {
          reason: o.reason,
          verifications: records
            .filter((r) => r.reason)
            .map(({ id, actor, claimedAt, at, amount, reason, verifiedBy }) => ({
              id,
              actor,
              claimedAt,
              at,
              amount,
              reason,
              verifiedBy,
            })),
        }
      : {}),
  };
}
