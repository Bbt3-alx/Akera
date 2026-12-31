import { createHash } from "node:crypto";
import { isObjectIdOrHexString } from "mongoose";
import AuditLog from "../models/AuditLog.js";
import { lockProfiles } from "../models/CompanyProfileGuard.js";
import Company from "../models/Company.js";
import CompanyMembership from "../models/CompanyMembership.js";
import MembershipReturn from "../models/MembershipReturn.js";
import RemoteAgentGroup from "../models/RemoteAgentGroup.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { lockCompany, lockOperation } from "../utils/companyOperation.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { freezeCompany, lifecycleNow } from "./companyLifecycle.service.js";
import { membershipReference, paymentCoverage, profile } from "./membershipDirectory.service.js";

const selfActions = new Set(["leave", "request-return", "cancel-return"]);
const actions = {
  suspend: "MEMBERSHIP_SUSPEND",
  reactivate: "MEMBERSHIP_REACTIVATE",
  leave: "MEMBERSHIP_LEAVE",
  "request-return": "MEMBERSHIP_REQUEST_RETURN",
  "cancel-return": "MEMBERSHIP_CANCEL_RETURN",
  "approve-return": "MEMBERSHIP_APPROVE_RETURN",
  "refuse-return": "MEMBERSHIP_REFUSE_RETURN",
};

function conflict(message = "La situation a changé. Actualisez avant de confirmer.") {
  throw new ApiError(409, message, "ACCESS_CHANGED");
}

function missing() {
  throw new ApiError(404, "Adhésion introuvable.", "MEMBERSHIP_NOT_FOUND");
}

function validateCommand(payload) {
  if (typeof payload?.commandId !== "string" ||
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(payload.commandId) ||
      !Number.isSafeInteger(payload.version) || payload.version < 0) {
    throw new ApiError(400, "Référence ou version de commande incorrecte.", "INVALID_COMMAND");
  }
}

function requireScope(payload) {
  if (payload.acceptScope !== true) {
    throw new ApiError(422, "Confirmez les droits accordés.", "SCOPE_REQUIRED");
  }
}

function requireReason(payload) {
  const reason = typeof payload.reason === "string" ? payload.reason.trim() : "";
  if (!reason || reason.length > 300 ||
      /[\p{Cc}]|https?:|\b(?:pin|mot de passe|token|bearer|password)\b|\d{4,}|@/iu.test(reason)) {
    throw new ApiError(422, "Indiquez un motif de 1 à 300 caractères sans donnée confidentielle.", "REASON_REQUIRED");
  }
  return reason;
}

async function authorizeManager(companyId, userId, session) {
  const company = await lockOperation(companyId, session);
  const authorized = await CompanyMembership.exists({
    user: userId, company: companyId, status: "active", role: "manager",
  }).session(session);
  if (!authorized) {
    throw new ApiError(403, "Accès réservé aux gestionnaires de cette entreprise.", "MANAGER_REQUIRED");
  }
  return company;
}

// Keep a fingerprint rather than logging the command body or profile data.
// The company lock serializes this read with the audit insert and state change.
async function commandRecord({ action, userId, companyId, targetId, payload, session }) {
  const { commandId } = payload;
  const signature = createHash("sha256")
    .update(JSON.stringify([action, String(targetId), Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))]))
    .digest("hex");
  const previous = await AuditLog.findOne({
    companyId, userId, "details.commandId": commandId, "details.signature": { $exists: true },
  }).select("details.signature").session(session).lean();
  if (previous && previous.details.signature !== signature) {
    conflict("Cette référence a déjà servi à une autre commande.");
  }
  return {
    replay: Boolean(previous),
    async record({ collectionName, targetCode, changes, details, now }) {
      await AuditLog.create([{
        action, userId, companyId, targetId, targetCode, collectionName, changes,
        Timestamp: now,
        details: { ...details, commandId, signature, result: "applied" },
      }], { session });
    },
  };
}

async function removeGroupRights(member, session, now) {
  const filter = { company: member.company, "members.membership": member._id };
  await RemoteAgentGroup.updateMany(filter, {
    $set: {
      "members.$[agent].status": "inactive",
      "members.$[agent].permissions": [],
      "members.$[agent].role": "agent",
      "members.$[agent].updatedAt": now,
    },
  }, { arrayFilters: [{ "agent.membership": member._id }], session });
  member.permissions = [];
}

// An earlier payment assignment is never resubmitted, paid or reassigned.
// This warning must be reviewed again if another agent has left in the meantime.
async function reviewLastPayer(member, payload, session) {
  const coverage = await paymentCoverage([member.company], { affected: [member._id], session });
  const lastPayerGroups = coverage.last.get(member.id) ?? [];
  if (JSON.stringify(payload.lastPayerGroups ?? []) !== JSON.stringify(lastPayerGroups)) {
    conflict("Les groupes sans payeur ont changé. Vérifiez les conséquences du retrait.");
  }
  return lastPayerGroups;
}

async function withdrawAccess({ member, payload, action, session, now }) {
  if (member.status !== "active" && !(action === "leave" && member.status === "suspended")) conflict();
  const reason = action === "leave" ? "Départ volontaire" : requireReason(payload);
  const lastPayerGroups = await reviewLastPayer(member, payload, session);
  let lastManager = false;
  if (member.role === "manager" && member.status === "active") {
    lastManager = !(await CompanyMembership.exists({
      _id: { $ne: member._id }, company: member.company, status: "active", role: "manager",
    }).session(session));
  }
  if (lastManager !== (payload.confirmFreeze === true)) {
    conflict("Le nombre de gestionnaires a changé. Vérifiez les effets de votre départ.");
  }
  await removeGroupRights(member, session, now);
  member.status = action === "leave" ? "left" : "suspended";
  if (action === "leave") member.departure = payload.commandId;
  return { reason, lastManager, lastPayerGroups };
}

async function handleReturn({ member, userId, payload, action, session, now }) {
  if (member.status !== "left" || !member.departure) conflict();
  const filter = {
    membership: member._id, company: member.company, user: member.user, status: "pending",
    departure: member.departure,
  };
  const role = member.role === "manager" ? "employee" : member.role;
  if (action === "request-return") {
    requireScope(payload);
    if (payload.role !== role || await MembershipReturn.exists(filter).session(session)) conflict();
    const [request] = await MembershipReturn.create([{ ...filter, role, createdAt: now }], { session });
    return { requestId: request.id, requestStatus: request.status, role, reason: "Demande personnelle" };
  }
  if (!isObjectIdOrHexString(payload.requestId)) conflict();
  const request = await MembershipReturn.findOne({ ...filter, _id: payload.requestId }).session(session);
  if (!request) conflict();

  let reason;
  if (action === "approve-return") {
    requireScope(payload);
    if (payload.role !== role || request.role !== role) conflict("Le périmètre du retour doit être accepté à nouveau.");
    await removeGroupRights(member, session, now);
    member.role = role;
    member.status = "active";
    member.departure = undefined;
    request.status = "approved";
    reason = "Retour au périmètre accepté";
  } else if (action === "refuse-return") {
    reason = requireReason(payload);
    request.status = "refused";
  } else {
    request.status = "cancelled";
    reason = "Annulation personnelle";
  }
  request.decidedAt = now;
  request.decidedBy = userId;
  await request.save({ session });
  return { requestId: request.id, requestStatus: request.status, role: request.role, reason };
}

function memberState(member) {
  return { status: member.status, role: member.role, version: member.accessVersion ?? 0 };
}

export async function changeMembership({ action, userId, companyId, id, payload }) {
  validateCommand(payload);
  if (!isObjectIdOrHexString(id) || !Object.hasOwn(actions, action)) missing();
  const personal = selfActions.has(action);
  // This lookup only determines the company lock. Recheck ownership, scope,
  // current state and version in the transaction under that lock.
  const target = personal
    ? await CompanyMembership.findOne({ _id: id, user: userId }).select("company").lean()
    : { company: companyId };
  if (!target?.company) missing();

  return runTransaction(async session => {
    const company = personal
      ? await lockCompany(target.company, session, {
        // Neither personal action can restore access or affect a recovery case.
        allowFrozen: action === "leave" || action === "cancel-return",
      })
      : await authorizeManager(target.company, userId, session);
    const member = await CompanyMembership.findOne({
      _id: id, company: company._id, ...(personal && { user: userId }),
    }).session(session);
    if (!member || member.status === "invited") missing();
    if (!personal && (String(member.user) === String(userId) ||
        (member.role === "manager" && ["suspend", "reactivate"].includes(action)))) {
      throw new ApiError(403, "Cette adhésion ne peut pas être modifiée par cette action.", "MEMBERSHIP_PROTECTED");
    }
    const record = await commandRecord({
      action: actions[action], userId, companyId: company._id, targetId: member._id, payload, session,
    });
    const result = () => ({ id, commandId: payload.commandId, status: member.status, version: member.accessVersion });
    if (record.replay) {
      if (member.accessVersion !== payload.version + 1) conflict();
      if (action === "leave" && payload.confirmFreeze) {
        if (company.freeze?.commandId !== payload.commandId) conflict();
        const { frozenAt, deadline, generation } = company.freeze;
        return { ...result(), frozen: { frozenAt, deadline, generation } };
      }
      return result();
    }
    if (member.accessVersion !== payload.version) conflict();
    const now = lifecycleNow();
    const before = memberState(member);
    const context = { member, userId, action, payload, now, session };
    let details;
    if (action === "leave" || action === "suspend") {
      details = await withdrawAccess(context);
    } else if (action === "reactivate") {
      if (member.status !== "suspended") conflict();
      requireScope(payload);
      details = { reason: requireReason(payload) };
      await removeGroupRights(member, session, now);
      member.status = "active";
    } else {
      details = await handleReturn(context);
    }

    member.accessVersion += 1;
    await member.save({ session });
    const frozen = details.lastManager && await freezeCompany({
      companyId: company._id, actorId: userId, commandId: payload.commandId, session, now,
    });
    await record.record({
      collectionName: "CompanyMembership", targetCode: membershipReference(member),
      changes: { before, after: memberState(member) }, details, now,
    });
    return { ...result(), ...(frozen && { frozen }) };
  });
}

export async function editProfile(companyId, userId, payload) {
  validateCommand(payload);
  const fields = {};
  for (const [field, limit] of Object.entries({ name: 120, address: 240, contact: 80 })) {
    const value = typeof payload[field] === "string" ? payload[field].trim() : "";
    if (!value || value.length > limit || /\p{Cc}/u.test(value)) {
      throw new ApiError(422, "Vérifiez les informations saisies.", "INVALID_COMPANY_FIELD", { fields: [field] });
    }
    fields[field] = value;
  }
  return runTransaction(async session => {
    const company = await authorizeManager(companyId, userId, session);
    const record = await commandRecord({
      action: "COMPANY_PROFILE_UPDATE", userId, companyId, targetId: companyId, payload, session,
    });
    if (record.replay && payload.version + 1 === company.profileVersion) return profile(company);
    if (record.replay || payload.version !== company.profileVersion) conflict();
    const changed = Object.keys(fields).filter(key => company[key] !== fields[key]);
    if (!changed.length) throw new ApiError(422, "Aucune modification à enregistrer.", "EMPTY_CHANGE");
    await lockProfiles(session);
    const duplicates = [];
    for (const field of ["name", "contact"]) {
      if (changed.includes(field) && await Company.exists({
        _id: { $ne: companyId }, [field]: fields[field],
      }).session(session)) duplicates.push(field);
    }
    if (duplicates.length) {
      throw new ApiError(409, "Ce nom ou ce contact est déjà utilisé.", "COMPANY_ALREADY_EXISTS", { fields: duplicates });
    }
    Object.assign(company, fields);
    company.profileVersion += 1;
    await company.save({ session });
    await record.record({
      collectionName: "Company", targetCode: company.code, details: { fields: changed, reason: "Modification du profil" },
      changes: { before: payload.version, after: company.profileVersion }, now: lifecycleNow(),
    });
    return profile(company);
  });
}
