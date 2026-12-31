import Membership from "../models/CompanyMembership.js";
import User from "../models/User.js";
import { lockOperation } from "../utils/companyOperation.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { check, field, id } from "./core.js";
import { Book } from "./models.js";

const allowed = ["transfer", "rate", "advance", "repay", "order", "reports"];
const invalid = "Invitation indisponible pour ce compte.";

function rights(values) {
  check(Array.isArray(values) && values.length, "Choisissez au moins une permission.");
  check(
    values.every((value) => allowed.includes(value)),
    "Permission non autorisée.",
  );
  return [...new Set(values)];
}

function ownerOf(s, memberId) {
  return s.members.find(
    (m) => m.id === memberId && m.role === "correspondent" && m.membershipId && m.userId,
  );
}

// A collaborator is never a company member. Neither the address nor the local
// book key alone can transfer a team to another account or membership.
function teamOf(s, owner) {
  return s.private.teams?.find(
    (team) =>
      !team.retired &&
      team.memberId === owner.id &&
      team.membershipId === owner.membershipId &&
      team.ownerId === owner.userId,
  );
}

function editableTeam(s, ctx) {
  const owner = ownerOf(s, ctx.memberId);
  check(
    ctx.role === "correspondent" && owner?.status === "active" && owner.userId === String(ctx.userId),
    "Accès à cette équipe refusé.",
    403,
  );
  return { owner, team: teamOf(s, owner) };
}

// Resolve on the current, synchronised book at execution time. A temporary
// suspension masks all rights without changing any individual status.
export function localPermissions(s, memberId, userId) {
  const owner = ownerOf(s, memberId);
  if (owner?.status !== "active" || !userId || String(userId) === owner.userId) return [];
  const member = teamOf(s, owner)?.members.find(
    (m) => m.userId === String(userId) && m.status === "active",
  );
  return member?.permissions.filter((permission) => allowed.includes(permission)) ?? [];
}

// Departures, unlike suspensions, require new invitations after a return.
export function retireLocalTeam(s, memberId) {
  for (const team of s.private?.teams ?? []) {
    if (team.memberId !== memberId || team.retired) continue;
    team.retired = true;
    for (const member of team.members) delete member.invitationCode;
  }
}

export function teamView(s, memberId) {
  const owner = ownerOf(s, memberId);
  const team = owner?.status === "active" && teamOf(s, owner);
  if (!team) return { members: [] };
  const now = Date.now();
  return {
    members: team.members.map((m) => {
      const status = m.status === "invited" && !(Date.parse(m.expiresAt) > now) ? "expired" : m.status;
      return {
        id: m.id,
        name: m.name,
        email: m.email,
        status,
        permissions: [...m.permissions],
        invitedAt: m.invitedAt,
        acceptedAt: m.acceptedAt,
        updatedAt: m.updatedAt,
        reason: m.reason,
        expiresAt: m.expiresAt,
        ...(status === "invited" ? { invitationCode: m.invitationCode } : {}),
      };
    }),
  };
}

function issue(member, companyId, now) {
  member.invitationCode = companyId + "." + id();
  member.invitedAt = now;
  member.expiresAt = new Date(Date.parse(now) + 7 * 86400000).toISOString();
}

async function inviteCollaborator(s, p, ctx) {
  const { owner, team } = editableTeam(s, ctx);
  const email = field(p.email, "Adresse e-mail", 254).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Adresse e-mail invalide.");
  check(owner.email !== email, "Vous ne pouvez pas vous inviter.");
  check(
    !team?.members.some((m) => m.email === email && m.status !== "revoked"),
    "Cette adresse figure déjà dans votre équipe ou vos invitations.",
    409,
  );
  const member = {
    id: id(),
    email,
    name: field(p.name, "Nom"),
    status: "invited",
    permissions: rights(p.permissions),
    updatedAt: ctx.now,
  };
  issue(member, s.companyId, ctx.now);
  if (team) team.members.unshift(member);
  else
    (s.private.teams ??= []).push({
      memberId: owner.id,
      ownerId: owner.userId,
      membershipId: owner.membershipId,
      members: [member],
    });
  return { id: member.id };
}

async function editCollaborator(s, p, ctx) {
  const member = editableTeam(s, ctx).team?.members.find((m) => m.id === p.id);
  check(member, "Collaborateur introuvable.", 404);
  const op = p.operation;
  if (op === "resend" || op === "revoke") {
    check(member.status === "invited", "Invitation déjà traitée.", 409);
    if (op === "resend") issue(member, s.companyId, ctx.now);
    else {
      member.status = "revoked";
      delete member.invitationCode;
      delete member.expiresAt;
    }
  } else if (op === "update") {
    check(member.status !== "revoked", "Invitation révoquée.", 409);
    member.permissions = rights(p.permissions);
  } else {
    check(op === "suspend" || op === "activate", "Action inconnue.");
    check(
      member.status === (op === "suspend" ? "active" : "suspended"),
      "État du collaborateur modifié.",
      409,
    );
    member.reason = field(p.reason, "Motif", 300);
    member.status = op === "suspend" ? "suspended" : "active";
  }
  member.updatedAt = ctx.now;
  return { id: member.id };
}

export const teamActions = { inviteCollaborator, editCollaborator };

// No company scope exists for the invitee. Resolve the opaque code under
// the same company lock as renewals, revocations and changes of membership.
export async function acceptLocalInvitation(userId, payload) {
  const code = payload?.invitationCode;
  check(typeof code === "string" && /^[a-f0-9]{24}\.[a-f0-9-]{36}$/.test(code), invalid, 403);
  const companyId = code.slice(0, 24);
  return runTransaction(async (session) => {
    const company = await lockOperation(companyId, session);
    check(
      company.correspondentWorkspace &&
        company.businessType === "transfer" &&
        company.transferWorkflows?.length === 1 &&
        company.transferWorkflows[0] === "correspondent_collection" &&
        company.enabledModules?.includes("correspondent_collections"),
      invalid,
      403,
    );
    const book = await Book.findOne({ company: companyId }).session(session).lean();
    const s = book?.data;
    check(s?.companyId === companyId, invalid, 403);
    const team = s.private?.teams?.find(
      (t) => !t.retired && t.members.some((m) => m.invitationCode === code),
    );
    const owner = team && ownerOf(s, team.memberId);
    check(
      owner?.status === "active" && teamOf(s, owner) === team && owner.userId !== String(userId),
      invalid,
      403,
    );
    const member = team.members.find((m) => m.invitationCode === code);
    const user = await User.findOne({ _id: userId, isVerified: true, isActive: true })
      .select("email")
      .session(session)
      .lean();
    check(
      user?.email === member.email && !team.members.some((m) => m.userId === String(userId)),
      invalid,
      403,
    );
    const active = await Membership.exists({
      _id: team.membershipId,
      company: companyId,
      user: team.ownerId,
      role: "partner",
      status: "active",
    }).session(session);
    const now = new Date();
    check(
      active && member.status === "invited" && Date.parse(member.expiresAt) > now.getTime(),
      invalid,
      403,
    );
    member.status = "active";
    member.userId = String(userId);
    member.acceptedAt = member.updatedAt = now.toISOString();
    delete member.invitationCode;
    delete member.expiresAt;
    const versions = (s.private.versions ??= {});
    versions[owner.id] = (Object.hasOwn(versions, owner.id) ? versions[owner.id] : 0) + 1;
    const permissions = rights(localPermissions(s, owner.id, userId));
    await Book.updateOne({ _id: book._id }, { $set: { "data.private": s.private } }, { session });
    return { companyId, memberId: owner.id, collaboratorId: member.id, permissions };
  });
}
