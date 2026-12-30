import { createHash } from "node:crypto";
import { lockOperation } from "../utils/companyOperation.js";
import { runTransaction } from "../utils/dbTransaction.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import { check, field, id } from "./core.js";
import { Book, Command } from "./models.js";
import { syncTeam, teamActions, publishInvites } from "./team.js";
import { adoptExisting, assertBalances, previewLegacy, safeInput, uuid } from "./opening.js";
import { paymentActions, paymentAccess } from "./payments.js";
import { treasuryActions, treasuryAccess } from "./treasury.js";
import { rebalance } from "./treasuryReserves.js";

function balances(s) {
  const pairs = Object.entries(s.cash).map(([key, n]) => ["FCFA:" + key, n]);
  for (const m of s.members) if (m.role === "correspondent") pairs.push(["GNF:" + m.id, m.gnf]);
  return new Map(pairs);
}

function changes(old, s) {
  const rows = [];
  for (const [key, after] of balances(s)) {
    const before = old.get(key) ?? 0;
    if (before !== after) {
      const [currency, account] = key.split(":");
      rows.push({ currency, account, before, after });
    }
  }
  return rows;
}

export function reconcile(s, _, ctx) {
  const issues = [];
  function requireMatch(ok, ref, label) {
    if (!ok) issues.push({ ref, label });
  }
  const expected = new Map();
  for (const log of [...s.audit].reverse())
    for (const row of log.changes ?? []) {
      const key = row.currency + ":" + row.account;
      requireMatch((expected.get(key) ?? 0) === row.before, log.ref, "Rupture dans le journal de caisse");
      expected.set(key, row.after);
    }
  for (const [key, n] of balances(s))
    requireMatch((expected.get(key) ?? 0) === n, key, "Solde différent du journal");
  for (const t of s.transfers) {
    const payments = s.payments.filter((p) => p.transferId === t.id);
    requireMatch(
      t.paid === (t.previous ?? 0) + payments.reduce((n, p) => n + p.amount, 0),
      t.ref,
      "Cumul des versements incohérent",
    );
    if (t.advance) {
      const a = s.advances.find((a) => a.transferId === t.id);
      requireMatch(
        a && a.due >= 0 && a.due + t.held === t.companyShare,
        t.ref,
        "Créance de l’entreprise incohérente",
      );
    }
  }
  for (const p of s.payments) {
    const receipts = s.receipts.filter(
      (r) => r.kind === "payment" && r.ref === p.ref && r.transferId === p.transferId,
    );
    requireMatch(
      receipts.length === 1 && receipts[0].amount === p.amount,
      p.ref,
      "Reçu absent, différent ou en double",
    );
    requireMatch(
      p.before - p.after === p.amount &&
        s.audit.some(
          (e) =>
            e.ref === p.ref &&
            e.changes?.some(
              (c) => c.account === p.cashId && c.after === p.after && c.before === p.before,
            ),
        ),
      p.ref,
      "Débit du versement à vérifier",
    );
  }
  const report = { id: id(), at: ctx.now, actor: ctx.actorName, issues };
  s.checks.unshift(report);
  return { id: report.id };
}

const actions = {
  ...paymentActions,
  ...treasuryActions,
  ...teamActions,
  reconcile,
  resolveCheck(s, p, ctx) {
    const report = s.checks.find((r) => r.id === p.id);
    const issue = Number.isInteger(p.index) && report?.issues[p.index];
    check(issue && !issue.reason, "Écart absent ou déjà traité.", 409);
    issue.reason = field(p.reason, "Motif", 300);
    issue.actor = ctx.actorName;
    issue.resolvedAt = ctx.now;
    return { ref: issue.ref };
  },
};
const access = { ...paymentAccess, ...treasuryAccess, reconcile: { roles: ["manager"], pin: false } };
export function policy(action) {
  check(
    typeof action === "string" && (Object.hasOwn(actions, action) || action === "adopt"),
    "Action inconnue.",
  );
  return Object.hasOwn(access, action) ? access[action] : { roles: ["manager"] };
}

function visible(s) {
  const { private: internal, transfers, ...view } = s;
  return {
    ...view,
    transfers: transfers.map((t) => {
      if (t.shareable === true && ["partial", "pending"].includes(t.status)) return t;
      const { code, ...withoutCode } = t;
      return withoutCode;
    }),
  };
}
function validateCompany(c) {
  check(
    c &&
      !c.deletedAt &&
      c.status === "active" &&
      !c.freeze &&
      c.businessType === "transfer" &&
      c.transferWorkflows?.length === 1 &&
      c.transferWorkflows[0] === "correspondent_collection" &&
      c.enabledModules?.includes("correspondent_collections"),
    "Circuit indisponible.",
    403,
  );
}

async function readState(company, session) {
  const book = await Book.findOne({ company: company._id }).session(session).lean();
  if (!book) {
    check(!company.correspondentWorkspace, "Le registre est indisponible.", 503);
    return null;
  }
  const s = book.data;
  s.private ??= {};
  check(s.companyId === String(company._id), "Registre incohérent.", 409);
  s.companyName = company.name;
  await syncTeam(s, session);
  return s;
}

export async function getWorkspace(companyId, userId) {
  return runTransaction(async (session) => {
    const company = await Company.findById(companyId).session(session);
    validateCompany(company);
    const account = await Membership.findOne({
      company: companyId,
      user: userId,
      status: "active",
    }).session(session);
    check(account, "Accès refusé.", 403);
    const s = await readState(company, session);
    if (account.role === "manager") return s ? visible(s) : previewLegacy(company, session);
    const m = s?.members.find((m) => m.membershipId === account.id && m.status === "active");
    check(m, "Accès refusé.", 403);
    return { revision: s.revision, memberId: m.id, role: m.role, permissions: m.permissions };
  });
}

// Never expose a list of codes to the cashier. Resolve the presented code
// in the same snapshot as the updated transfer and cash balances.
export async function lookupTransferCode(companyId, userId, { code, transferId } = {}) {
  const presented = field(code, "Code de retrait", 80).toUpperCase();
  return runTransaction(async (session) => {
    const company = await Company.findById(companyId).session(session);
    validateCompany(company);
    const manager = await Membership.exists({
      company: companyId,
      user: userId,
      status: "active",
      role: "manager",
    }).session(session);
    check(manager, "Accès refusé.", 403);
    const s = await readState(company, session);
    const row = s?.transfers.find(
      (t) =>
        t.code === presented &&
        ["partial", "pending"].includes(t.status) &&
        (transferId === undefined || t.id === transferId),
    );
    check(row, "Code invalide ou dossier non payable.", 404);
    return { id: row.id, state: visible(s) };
  });
}

function checkRole(member, rule) {
  check(
    member && member.status === "active" && rule.roles.includes(member.role),
    "Action non autorisée.",
    403,
  );
  if (member.role === "employee" && rule.permission)
    check(member.permissions.includes(rule.permission), "Droit manquant.", 403);
}
export async function execute(companyId, userId, { action, payload, commandId, revision }) {
  const rule = policy(action);
  const filter = { company: companyId, actor: userId, key: uuid(commandId) };
  check(payload && typeof payload === "object" && !Array.isArray(payload), "Données invalides.");
  const { pin, ...p } = payload;
  safeInput(p);
  const signature = createHash("sha256")
    .update(JSON.stringify([action, p]))
    .digest("hex");
  return runTransaction(async (session) => {
    const company = await lockOperation(companyId, session);
    validateCompany(company);
    let s = await readState(company, session);
    const account = await Membership.findOne({
      company: companyId,
      user: userId,
      status: "active",
    }).session(session);
    check(account, "Accès refusé.", 403);
    const m = s
      ? s.members.find((x) => x.membershipId === account.id)
      : { id: account.id, role: account.role, status: account.status, name: "Gestionnaire" };
    const role = account.role === "partner" ? "correspondent" : account.role;
    check(m?.role === role, "Le rôle a changé. Rouvrez votre activité.", 403);
    checkRole(m, rule);
    const previous = await Command.findOne(filter).session(session).lean();
    const reply = (result) => ({
      result: result ?? {},
      state: m.role === "manager" ? visible(s) : { revision: s.revision },
    });
    if (previous) {
      check(previous.signature === signature, "Cette référence de commande est déjà utilisée.", 409);
      return reply(previous.result);
    }
    check(
      Number.isInteger(revision) && revision === (s ? s.revision : company.operationRevision - 1),
      "Les données ont changé. Relisez les montants et confirmez à nouveau.",
      409,
    );
    const ctx = {
      session,
      companyId,
      userId,
      actorName: m.name,
      role: m.role,
      permissions: m.permissions || [],
      memberId: m.id,
      now: new Date().toISOString(),
      commandId,
      pinVerified: rule.pin !== false && !!pin,
    };
    let result;
    if (action === "adopt") {
      check(!s, "Entreprise déjà ouverte.", 409);
      s = await adoptExisting(company, p, ctx);
    } else {
      check(s, "Terminez d’abord l’ouverture.", 409);
      const old = balances(s);
      result = await actions[action](s, p, ctx);
      rebalance(s);
      assertBalances(s);
      await publishInvites(s, ctx);
      s.audit.unshift({
        id: commandId,
        at: ctx.now,
        actor: m.name,
        userId,
        action,
        ref: result?.ref || result?.id || p.id || p.transferId || commandId,
        ...(typeof p.reason === "string" && m.role === "manager"
          ? { reason: p.reason.slice(0, 300) }
          : {}),
        changes: changes(old, s),
      });
    }
    s.revision++;
    await Book.updateOne(
      { company: companyId },
      { $set: { data: s } },
      { session, upsert: action === "adopt" },
    );
    await Command.create(
      [{ ...filter, action, signature, result, revision: s.revision, createdAt: ctx.now }],
      { session },
    );
    return reply(result);
  });
}

// Buyers have no company role. Binding their invitation grants only their own
// statement and does not issue a membership, even for an existing Akera user.
export async function buyerStatement(companyId, user, code) {
  return runTransaction(async (session) => {
    const company = await lockOperation(companyId, session);
    validateCompany(company);
    const s = await readState(company, session);
    const m = s?.members.find(
      (m) =>
        m.role === "buyer" &&
        m.email === user.email &&
        ((m.status === "active" && m.userId === user.id) ||
          (m.status === "invited" &&
            m.invitationCode &&
            m.invitationCode === code &&
            Date.parse(m.expiresAt) > Date.now())),
    );
    check(m, "Accès à ce relevé refusé.", 403);
    if (m.status === "invited") {
      m.userId = user.id;
      m.status = "active";
      delete m.invitationCode;
      delete m.invitationId;
      s.revision++;
      s.audit.unshift({
        id: id(),
        userId: user.id,
        actor: m.name,
        action: "Accès acheteur",
        at: new Date().toISOString(),
        ref: m.id,
      });
      await Book.updateOne({ company: companyId }, { $set: { data: s } }, { session });
    }
    return treasuryActions.buyerStatement(
      s,
      {},
      { role: "buyer", userId: user.id, memberId: m.id, companyId },
    );
  });
}
