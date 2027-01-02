import Member from "../models/CompanyMembership.js";
import { retireLocalTeam } from "./localTeam.js";
import { interruptOrders } from "./orderClaims.js";
import Invitation from "../models/CompanyInvitation.js";
import MembershipReturn from "../models/MembershipReturn.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import { amount, check, field, id } from "./core.js";

export const displayName = (u) => [u.firstName, u.lastName].filter(Boolean).join(" ") || u.email;
function rate(value) {
  const n = Number(value);
  check(
    (typeof value === "number" || typeof value === "string") &&
      n > 0 &&
      Number.isFinite(n) &&
      n * 5000 <= Number.MAX_SAFE_INTEGER,
    "Taux invalide.",
  );
  return n;
}

export function rules(p) {
  return {
    rate: rate(p.rate),
    roundGNF: amount(p.roundGNF, "Arrondi GNF"),
    roundFCFA: amount(p.roundFCFA, "Arrondi FCFA"),
    threshold: amount(p.threshold, "Seuil de contrôle", true),
  };
}

export async function storeRate(s, ctx) {
  await CompanyExchangeRate.findOneAndUpdate(
    { company: s.companyId },
    { $set: { rate: s.settings.rate * 5000, from: "FCFA", to: "GNF", setBy: ctx.userId } },
    { upsert: true, session: ctx.session, runValidators: true },
  );
}
function rights(values = []) {
  check(
    Array.isArray(values) && values.every((x) => ["pay", "collect", "exchange"].includes(x)),
    "Droit employé inconnu.",
  );
  return [...new Set(values)];
}
function email(value) {
  const address = field(value, "Adresse e-mail", 254).toLowerCase();
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address), "Adresse e-mail invalide.");
  return address;
}

export function addMember(s, p, opening = false) {
  check(["employee", "correspondent"].includes(p.role), "Rôle non autorisé.");
  const address = email(p.email);
  check(!s.members.some((m) => m.email === address), "Ce membre existe déjà. Consultez sa fiche.");
  const key = opening ? field(p.id, "Identifiant du membre", 64) : id();
  check(
    /^[a-z0-9-]{6,64}$/i.test(key) && !Object.hasOwn(Object.prototype, key) && !s.members.some((m) => m.id === key),
    "Identifiant de membre invalide.",
  );
  const member = {
    id: key,
    name: field(p.name, "Nom"),
    email: address,
    role: p.role,
    status: "invited",
    gnf: 0,
    permissions: [],
  };
  if (p.role === "employee") {
    member.permissions = rights(p.permissions);
    s.cash[key] = opening ? amount(p.cash ?? 0, "Caisse employé", true) : 0;
  } else {
    if (p.rate != null && p.rate !== "") member.rate = rate(p.rate);
    if (opening) member.gnf = amount(p.gnf ?? 0, "Avoir GNF", true);
  }
  s.members.push(member);
  return { id: key };
}

// Acceptances are associated by the immutable invitation and membership IDs.
// An email alone can never inherit the balance of a previous relationship.
export async function syncTeam(s, session) {
  const company = s.companyId;
  const members = await Member.find({ company })
    .populate("user", "email firstName lastName")
    .session(session)
    .lean();
  const linked = s.members
    .filter((m) => m.role !== "buyer")
    .map((m) => m.invitationId)
    .filter(Boolean);
  const invites = await Invitation.find({
    company,
    $or: [{ status: "pending" }, { _id: { $in: linked } }],
  })
    .select("membership status email expiresAt role invitationCode")
    .session(session)
    .lean();
  const requests = await MembershipReturn.find({ company, status: "pending" }).session(session).lean();
  for (const inv of invites) {
    const invitationId = String(inv._id);
    let record = s.members.find((m) => m.invitationId === invitationId);
    if (!record && inv.status === "pending") {
      record = {
        id: invitationId,
        invitationId,
        name: inv.email,
        email: inv.email,
        role: inv.role === "partner" ? "correspondent" : "employee",
        permissions: [],
        gnf: 0,
        status: "invited",
      };
      s.members.push(record);
    }
    if (!record) continue;
    if (inv.status === "accepted" && inv.membership) record.membershipId = String(inv.membership);
    else if (inv.status === "pending") {
      record.invitationCode = inv.invitationCode;
      record.expiresAt = inv.expiresAt.toISOString();
    } else if (!record.membershipId) record.status = "revoked";
  }
  for (const membership of members) {
    const membershipId = String(membership._id);
    const u = membership.user;
    if (!u) continue;
    let record = s.members.find((m) => m.membershipId === membershipId);
    if (!record) {
      const partner = membership.role === "partner";
      record = {
        id: membershipId,
        membershipId,
        role: partner ? "correspondent" : membership.role,
        permissions: [],
        gnf: partner && membership.currency === "GNF" ? membership.balance : 0,
      };
      s.members.push(record);
    }
    const role =
      membership.role === "partner"
        ? "correspondent"
        : membership.status === "left" && membership.role === "manager"
          ? "employee"
          : membership.role;
    if (record.role === "correspondent" && (role !== record.role || membership.status !== "active"))
      interruptOrders(s, record.id);
    if (record.role !== role) record.permissions = [];
    Object.assign(record, {
      role,
      userId: String(u._id),
      email: u.email,
      name: displayName(u),
      status: membership.status,
      returnRequested: requests.some(
        (r) => String(r.membership) === membershipId && membership.departure === r.departure,
      ),
    });
    delete record.invitationCode;
    delete record.expiresAt;
    if (record.role === "employee") s.cash[record.id] ??= 0;
  }
}

export async function publishInvites(s, ctx) {
  for (const m of s.members) {
    if (m.status !== "invited" || m.invitationId) continue;
    const address = email(m.email);
    check(
      !s.members.some((x) => x.id !== m.id && x.email === address),
      "Cette adresse est déjà rattachée à un compte.",
    );
    const expiresAt = new Date(Date.parse(ctx.now) + 7 * 86400000);
    if (m.role === "buyer") {
      // Buyer access is outside the company membership and ledger roles.
      m.invitationCode = id();
      m.expiresAt = expiresAt.toISOString();
      m.invitationId = m.invitationCode;
      continue;
    }
    const [inv] = await Invitation.create(
      [
        {
          email: address,
          company: s.companyId,
          invitedBy: ctx.userId,
          role: m.role === "employee" ? "employee" : "partner",
          currency: m.role === "employee" ? "FCFA" : "GNF",
          startingBalance: 0,
          expiresAt,
          deliveryStatus: "not_sent",
        },
      ],
      { session: ctx.session },
    );
    Object.assign(m, {
      invitationId: inv.id,
      expiresAt: expiresAt.toISOString(),
      invitationCode: inv.invitationCode,
    });
  }
}

async function changeMember(s, p, ctx) {
  const m = s.members.find((x) => x.id === p.id);
  check(m && ["correspondent", "employee"].includes(m.role), "Membre non modifiable.");
  const op = p.operation,
    company = s.companyId,
    session = ctx.session;
  if (["resend", "revoke"].includes(op)) {
    check(
      m.status === "invited" || (op === "resend" && m.status === "revoked"),
      "Invitation déjà acceptée.",
      409,
    );
    if (m.status === "invited") {
      const inv = await Invitation.findOneAndUpdate(
        { _id: m.invitationId, company, status: "pending" },
        { $set: { status: "revoked", revokedBy: ctx.userId, revokedAt: ctx.now } },
        { session },
      );
      check(inv, "Invitation déjà traitée.", 409);
    }
    delete m.invitationCode;
    delete m.expiresAt;
    delete m.invitationId;
    m.status = op === "resend" ? "invited" : "revoked";
  } else if (op === "update") {
    if (m.role === "employee") m.permissions = rights(p.permissions);
    else if (p.rate == null || p.rate === "") delete m.rate;
    else m.rate = rate(p.rate);
  } else {
    const before = { suspend: "active", activate: "suspended", return: "left", deny: "left" }[op];
    check(before && m.status === before && m.membershipId, "État du membre modifié.", 409);
    field(p.reason, "Motif", 300);
    const membership = await Member.findOne({
      _id: m.membershipId,
      company,
      user: m.userId,
      status: before,
      ...(before === "left" ? {} : { role: { $ne: "manager" } }),
    }).session(session);
    check(membership, "État du membre modifié.", 409);
    if (before === "left") {
      const role = membership.role === "manager" ? "employee" : membership.role;
      const req = await MembershipReturn.findOneAndUpdate(
        {
          company,
          membership: m.membershipId,
          user: m.userId,
          role,
          departure: membership.departure,
          status: "pending",
        },
        {
          $set: {
            status: op === "return" ? "approved" : "refused",
            decidedAt: ctx.now,
            decidedBy: ctx.userId,
          },
        },
        { session },
      );
      check(req, "Demande de retour introuvable.", 409);
      if (op === "return") {
        if (m.role === "correspondent") retireLocalTeam(s, m.id);
        membership.departure = undefined;
        membership.role = role;
        membership.permissions = [];
        m.permissions = [];
      }
      m.returnRequested = false;
    }
    m.status = membership.status = op === "deny" ? "left" : op === "suspend" ? "suspended" : "active";
    if (m.role === "correspondent" && m.status !== "active") interruptOrders(s, m.id);
    membership.accessVersion += 1;
    await membership.save({ session });
  }
  return { ref: m.id };
}

export const teamActions = {
  settings: async (s, p, ctx) => {
    const next = rules(p);
    if (next.rate !== s.settings.rate) for (const m of s.members) delete m.rate;
    s.settings = next;
    await storeRate(s, ctx);
  },
  invite: (s, p) => addMember(s, p),
  member: changeMember,
};
