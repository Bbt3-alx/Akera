import { createHash } from "node:crypto";
import { isObjectIdOrHexString } from "mongoose";
import { ApiError } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import CompanyMembership from "../models/CompanyMembership.js";
import User from "../models/User.js";
import {
  RecoveryAuthority, CompanyMandate, CompanyRecovery, RecoveryCommand,
} from "../models/CompanyRecovery.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { earlierAdmissions, registerAdmission, lifecycleAudit, lifecycleNow, retireIfDue } from "./companyLifecycle.service.js";

const conflict = message => new ApiError(409, message, "RECOVERY_CONFLICT");
const forbidden = () => new ApiError(403, "Une habilitation indépendante est nécessaire.", "RECOVERY_FORBIDDEN");
const missing = () => new ApiError(404, "Dossier ou mandat indisponible.", "RECOVERY_NOT_FOUND");
const invalid = () => new ApiError(422, "Vérifiez le dossier, la confirmation et le motif.", "RECOVERY_INVALID");
const same = (a, b) => String(a) === String(b);
const fullName = u => u ? [u.firstName, u.lastName].join(" ") : "Compte indisponible";
const frozen = c => c?.status === "inactive" && !c.deletedAt && c.freeze?.reason === "last_manager_left";

async function requireAuthority(user, session) {
  const query = { user, active: true };
  const grant = session
    ? await RecoveryAuthority.findOneAndUpdate(query, { $inc: { version: 1 } }, { session })
    : await RecoveryAuthority.exists(query);
  if (!grant) throw forbidden();
}

async function project(records, actorId, admin) {
  if (!records.length) return [];
  const companies = records.map(r => r.company);
  const managers = records.map(r => r.manager);
  const [profiles, people, pending, memberships, valid] = await Promise.all([
    Company.find({ _id: { $in: companies } }).select("name").lean(),
    User.find({ _id: { $in: admin ? managers.concat(records.map(r => r.requester)) : managers } })
      .select("firstName lastName isVerified isActive").lean(),
    CompanyRecovery.find({ company: { $in: companies }, status: "pending" }).select("company generation").lean(),
    admin ? CompanyMembership.find({ company: { $in: companies }, user: { $in: managers } }).select("user company").lean() : [],
    admin ? CompanyMandate.distinct("_id", { _id: { $in: records.map(r => r.mandate) }, revokedAt: null }) : [],
  ]);
  const names = new Map(profiles.map(c => [String(c._id), c.name]));
  const users = new Map(people.map(p => [String(p._id), p]));
  const counts = new Map();
  for (const p of pending) counts.set(p.generation, (counts.get(p.generation) || 0) + 1);
  return records.map(r => {
    const manager = users.get(String(r.manager));
    const row = {
      id: r.id, companyName: names.get(String(r.company)) || "Profil supprimé",
      managerName: fullName(manager), submittedAt: r.submittedAt, deadline: r.deadline,
      status: r.status, protected: r.status === "pending",
      acceptedAt: r.acceptedAt ?? null, decidedAt: r.decidedAt ?? null,
      conflict: r.status === "pending" && counts.get(r.generation) > 1,
    };
    if (admin) {
      row.requesterName = fullName(users.get(String(r.requester)));
      row.canDecide = !same(actorId, r.requester) && !same(actorId, r.manager);
      const occupied = memberships.some(m => same(m.user, r.manager) && same(m.company, r.company));
      row.obstruction =
        !row.canDecide ? "Un autre administrateur doit instruire ce dossier." :
        row.conflict ? "Plusieurs mandats sont en concurrence. Un arbitrage est nécessaire." :
        occupied ? "Une adhésion existe déjà. Un arbitrage distinct est nécessaire." :
        !valid.some(id => same(id, r.mandate)) ? "Mandat à vérifier." :
        !manager?.isActive || !manager.isVerified ? "Compte du responsable à vérifier." :
        !r.acceptedAt ? "En attente de l’accord du responsable." : null;
      row.canApprove = !row.obstruction;
    }
    return row;
  });
}

export async function reviewRecoveries(actorId) {
  await requireAuthority(actorId);
  const open = await CompanyRecovery.find({ status: "pending" }).sort({ submittedAt: 1, _id: 1 });
  return { requests: await project(open, actorId, true) };
}

export async function personalRecoveries(actorId) {
  const now = lifecycleNow();
  const [admin, issued, mine] = await Promise.all([
    RecoveryAuthority.exists({ user: actorId, active: true }),
    CompanyMandate.find({ requester: actorId, verifiedAt: { $lte: now }, revokedAt: null })
      .populate("company", "status name deletedAt freeze").populate("manager", "firstName lastName"),
    CompanyRecovery.find({ $or: [{ requester: actorId }, { manager: actorId }] }).sort({ submittedAt: -1, _id: -1 }),
  ]);
  const mandates = issued.filter(({ company, generation, _id }) =>
    frozen(company) && generation === company.freeze.generation && now < company.freeze.deadline &&
    !mine.some(r => same(r.mandate, _id) ||
      (same(r.requester, actorId) && r.status === "pending" && r.generation === generation))
  ).map(m => ({
    id: m.id, companyName: m.company.name, managerName: fullName(m.manager),
    deadline: m.company.freeze.deadline,
  }));
  const rows = await project(mine, actorId, false);
  return {
    canReview: Boolean(admin), mandates,
    requests: rows.filter((_, i) => same(mine[i].requester, actorId)),
    proposals: rows.filter((r, i) => same(mine[i].manager, actorId) && r.status === "pending"),
  };
}

async function lockFrozen(id, generation, session) {
  const company = await Company.findOneAndUpdate({
    _id: id, status: "inactive", deletedAt: null, "freeze.reason": "last_manager_left",
    "freeze.generation": generation,
  }, { $inc: { operationRevision: 1 } }, { session, returnDocument: "after", timestamps: false });
  if (!company) throw conflict("Ce cycle de gel est terminé.");
  return company;
}

async function submit(ctx) {
  const { actorId, id, session, now } = ctx;
  const grant = await CompanyMandate.findOneAndUpdate({
    _id: id, requester: actorId, revokedAt: null, verifiedAt: { $lte: now },
  }, { $inc: { version: 1 } }, { session });
  if (!grant) throw missing();
  if (same(grant.verifiedBy, grant.requester) || same(grant.verifiedBy, grant.manager)) throw forbidden();
  const { company, generation, requester, manager } = grant;
  const profile = await lockFrozen(company, generation, session);
  const { deadline, frozenAt } = profile.freeze;
  if (grant.verifiedAt < frozenAt || now >= deadline) {
    throw conflict("L’échéance est atteinte ou le mandat ne correspond plus à ce gel.");
  }
  if (await CompanyRecovery.exists({ mandate: id }).session(session)) {
    throw conflict("Ce mandat a déjà été déposé. Après un refus, faites vérifier un dossier corrigé.");
  }
  if (await CompanyRecovery.exists({ company, generation, requester, status: "pending" }).session(session)) {
    throw conflict("Une demande est déjà en cours.");
  }
  const [file] = await CompanyRecovery.create([{
    company, generation, requester, manager, mandate: grant.id,
    status: "pending", submittedAt: now, deadline,
  }], { session });
  await record(ctx, file, "file", "none", "pending", "Mandat vérifié déposé");
  return file;
}

async function record(ctx, file, action, previous, next, reason) {
  await lifecycleAudit({
    companyId: file.company, actorId: ctx.actorId, subjectId: file.manager, targetId: file._id,
    commandId: ctx.commandId, session: ctx.session, now: ctx.now,
    action, previous, next, reason,
  });
}

async function accept(ctx) {
  const { actorId, id, session, now } = ctx;
  const file = await CompanyRecovery.findOne({ _id: id, manager: actorId }).session(session);
  if (!file) throw missing();
  await lockFrozen(file.company, file.generation, session);
  if (file.status !== "pending" || file.acceptedAt) throw conflict("La proposition a déjà été traitée.");
  file.acceptedAt = now;
  await file.save({ session });
  await record(ctx, file, "accept_mandate", "proposed", "accepted", "Charge acceptée");
  return file;
}

async function restore(ctx, file, profile) {
  const { session, now } = ctx;
  const { company, manager, requester, generation, mandate } = file;
  if (!file.acceptedAt) throw conflict("L’accord du responsable est nécessaire.");
  if (await CompanyRecovery.exists({
    company, status: "pending", _id: { $ne: file._id },
  }).session(session)) throw conflict("Plusieurs mandats nécessitent un arbitrage indépendant.");
  const grant = await CompanyMandate.findOneAndUpdate({
    _id: mandate, requester, manager, company, generation, revokedAt: null,
    verifiedAt: { $gte: profile.freeze.frozenAt, $lte: file.submittedAt },
    verifiedBy: { $nin: [requester, manager] },
  }, { $inc: { version: 1 } }, { session });
  if (!grant || !await User.exists({ _id: manager, isActive: true, isVerified: true }).session(session)) {
    throw conflict("Le mandat ou le compte du responsable doit être vérifié.");
  }
  if (await CompanyMembership.exists({ company, $or: [
    { user: manager }, { role: "manager", status: "active" },
  ] }).session(session)) throw conflict("Adhésion existante. Le gel est maintenu dans l’attente d’un arbitrage.");
  await CompanyMembership.create([{
    company, user: manager, status: "active", role: "manager",
    permissions: [], balance: 0, currency: profile.baseCurrency, joinedAt: now,
  }], { session });
  profile.status = "active";
  profile.manager = manager;
  profile.freeze = undefined;
  await profile.save({ session });
}

async function decide(ctx) {
  const { id, actorId, session, now, decision, reason } = ctx;
  await requireAuthority(actorId, session);
  const file = await CompanyRecovery.findById(id).session(session);
  if (!file) throw missing();
  if (same(actorId, file.requester) || same(actorId, file.manager)) throw forbidden();
  if (file.status !== "pending") throw conflict("Une décision a déjà été enregistrée.");
  const profile = await lockFrozen(file.company, file.generation, session);
  const approved = decision === "approve";
  if (approved) await restore(ctx, file, profile);
  file.status = approved ? "approved" : "rejected";
  file.decidedAt = now;
  file.decidedBy = actorId;
  await file.save({ session });
  await record(ctx, file, "decide", "pending", file.status, reason);
  if (!approved) await retireIfDue(profile, session, now);
  return file;
}

const commands = { submit, accept, decide };

export async function runRecovery(action, actorId, input) {
  const { commandId, decision, verified } = input;
  const id = action === "submit" ? input.mandateId : input.requestId;
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (!Object.hasOwn(commands, action) || !isObjectIdOrHexString(id) ||
      typeof commandId !== "string" || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(commandId)) throw invalid();
  if (action === "decide" && (
    !["approve", "reject"].includes(decision) ||
    reason.length < 3 || reason.length > 400 ||
    /[\p{Cc}]|https?:|\b(?:pin|mot de passe|token|bearer|password)\b|\d{4,}|@/iu.test(reason) ||
    (decision === "approve" && verified !== true)
  )) throw invalid();
  // Timestamp received once on the server, independent of retry or decision.
  const now = lifecycleNow();
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([action, id, decision, verified, reason])).digest("hex");
  const key = { actor: actorId, commandId };
  function replay(prior) {
    if (prior.fingerprint !== fingerprint) throw conflict("Cette référence est liée à une autre commande.");
    return { id: String(prior.request), status: prior.status };
  }
  async function commit() {
    try {
      return await runTransaction(async session => {
        const prior = await RecoveryCommand.findOne(key).session(session);
        if (prior) return replay(prior);
        const file = await commands[action]({ id, actorId, session, now, commandId, decision, reason });
        const [entry] = await RecoveryCommand.create([{
          ...key, fingerprint, request: file._id, status: file.status,
        }], { session });
        return replay(entry);
      });
    } catch (error) {
      if (error.code !== 11000) throw error;
      const prior = await RecoveryCommand.findOne(key);
      if (prior) return replay(prior);
      throw conflict("Cette demande est déjà enregistrée.");
    }
  }
  if (action === "submit") return registerAdmission(commit);
  if (action === "decide") await earlierAdmissions();
  return commit();
}
