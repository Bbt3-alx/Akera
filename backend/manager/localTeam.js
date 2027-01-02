import Membership from "../models/CompanyMembership.js";
import Company from "../models/Company.js";
import User from "../models/User.js";
import { interruptOrders } from "./orderClaims.js";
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
  interruptOrders(s, memberId);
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
  const executing = member.status === "active" && member.permissions.includes("order");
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
  if (executing && (member.status !== "active" || !member.permissions.includes("order"))) {
    interruptOrders(s, ctx.memberId, member.userId);
  }
  member.updatedAt = ctx.now;
  return { id: member.id };
}

export const teamActions = { inviteCollaborator, editCollaborator };

function enabled(company) {
  return company?.status === "active" && !company.deletedAt && !company.freeze &&
    company.correspondentWorkspace === true && company.businessType === "transfer" &&
    company.transferWorkflows?.length === 1 && company.transferWorkflows[0] === "correspondent_collection" &&
    company.enabledModules?.includes("correspondent_collections");
}

function space(company, owner, member) {
  return {
    companyId: String(company._id),
    companyName: company.name,
    memberId: owner.id,
    ownerName: owner.name,
    collaboratorId: member.id,
    permissions: rights(member.permissions),
  };
}

const accessFields = "company data.companyId data.members data.private.teams";

// A team entry is not an authorization on its own. The holder's exact company
// membership must still exist and be active, even between two book syncs.
export async function localSpaces(userId) {
  return runTransaction(async (session) => {
    const books = await Book.find({ "data.private.teams.members.userId": String(userId) })
      .select(accessFields).session(session).lean();
    if (!books.length) return [];
    const ids = books.map(b => b.company);
    const companies = await Company.find({ _id: { $in: ids } })
      .select("name status deletedAt freeze correspondentWorkspace businessType transferWorkflows enabledModules")
      .session(session).lean();
    const active = await Membership.find({ company: { $in: ids }, role: "partner", status: "active" })
      .select("company user").session(session).lean();
    const memberships = new Set(active.map(m => [m.company, m._id, m.user].join("/")));
    const byId = new Map(companies.filter(enabled).map(c => [String(c._id), c]));
    const spaces = [];
    for (const book of books) {
      const s = book.data;
      const company = byId.get(String(book.company));
      if (!company || s.companyId !== String(book.company)) continue;
      for (const owner of s.members) {
        if (owner.role !== "correspondent" || !localPermissions(s, owner.id, userId).length) continue;
        if (!memberships.has([book.company, owner.membershipId, owner.userId].join("/"))) continue;
        const member = teamOf(s, owner).members.find(m => m.userId === String(userId));
        spaces.push(space(company, owner, member));
      }
    }
    return spaces;
  });
}

export async function requireLocalProfile(companyId, userId, memberId, session) {
  const book = await Book.findOne({ company: companyId }).select(accessFields).session(session).lean();
  const s = book?.data;
  const owner = s?.companyId === companyId && ownerOf(s, memberId);
  check(owner && localPermissions(s, memberId, userId).length, "Accès refusé.", 403);
  const active = await Membership.exists({
    _id: owner.membershipId, company: companyId, user: owner.userId, role: "partner", status: "active",
  }).session(session);
  check(active, "Accès refusé.", 403);
}

// Preview is read-only. On acceptance, repeat all checks under the same
// company lock as renewals, revocations and changes of membership.
async function invitation(userId, payload, preview, expected) {
  const code = payload?.invitationCode;
  check(typeof code === "string" && /^[a-f0-9]{24}\.[a-f0-9-]{36}$/.test(code), invalid, 403);
  const companyId = code.slice(0, 24);
  return runTransaction(async (session) => {
    const company = preview
      ? await Company.findById(companyId).session(session).lean()
      : await lockOperation(companyId, session);
    check(enabled(company), invalid, 403);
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
    const current = space(company, owner, member);
    if (preview) return current;
    if (expected !== undefined) {
      check(expected && Object.entries(current).every(([key, value]) =>
        JSON.stringify(expected[key]) === JSON.stringify(value)),
      "Les conditions de l’invitation ont changé. Vérifiez à nouveau vos autorisations.", 409);
    }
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

export function previewLocalInvitation(userId, payload) {
  return invitation(userId, payload, true);
}

export function acceptLocalInvitation(userId, payload, expected) {
  return invitation(userId, payload, false, expected);
}
