import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import AuditLog from "../models/AuditLog.js";
import Company from "../models/Company.js";
import CompanyBranding from "../models/CompanyBranding.js";
import CompanyInvitation from "../models/CompanyInvitation.js";
import CompanyMembership from "../models/CompanyMembership.js";
import { CompanyFinanceArchive, CompanyRecovery } from "../models/CompanyRecovery.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { runTransaction } from "../utils/dbTransaction.js";

export { lockCompany } from "../utils/companyOperation.js";

const duration = 60 * 24 * 60 * 60 * 1000;
export const deadlineAt = (start) => new Date(start.getTime() + duration);
const reason = "last_manager_left";
const sandbox = new WeakMap();

function currentLab() {
  if (process.env.NODE_ENV !== "test") return;
  return sandbox.get(mongoose.connection.getClient());
}

// The only enabled workers run in the disposable API process. Register a
// received submission before yielding to MongoDB. A terminal decision or sweep
// snapshots those earlier submissions only, then checks durable cases under
// the company lock. A failed validation never creates a protected case.
// Do not enable a second process without a shared durable admission queue.
const admissions = new Set();
export function registerAdmission(commit) {
  const pending = Promise.resolve().then(commit);
  admissions.add(pending);
  return pending.finally(() => admissions.delete(pending));
}

export function earlierAdmissions() {
  return Promise.allSettled(Array.from(admissions));
}

export function lifecycleNow() {
  const lab = currentLab();
  return lab ? new Date(lab.clock()) : new Date();
}

// Explicitly bind the destructive capability to one disposable replica and
// one MongoClient. No HTTP switch, scheduler or production activation path.
export async function enableLifecycleLab(replSet, clock) {
  if (process.env.NODE_ENV !== "test" || !mongoose.connection.readyState) {
    throw new Error("Disposable test replica required");
  }
  const { MongoMemoryReplSet } = await import("mongodb-memory-server");
  const client = mongoose.connection.getClient();
  const hosts = client.options.hosts;
  if (!(replSet instanceof MongoMemoryReplSet) ||
      hosts.length !== 1 || hosts[0].host !== "127.0.0.1" ||
      !replSet.getUri().startsWith("mongodb://127.0.0.1:" + hosts[0].port + "/")) {
    throw new Error("Test replica and connected client do not match");
  }
  sandbox.set(client, { clock });
  return () => sandbox.delete(client);
}

export async function lifecycleAudit({
  companyId, actorId, subjectId, targetId, commandId, action, previous, next,
  reason, now, session, system = false,
}) {
  await AuditLog.create([{
    companyId, userId: actorId, targetId,
    action: "STATUS_CHANGE",
    collectionName: String(companyId) === String(targetId) ? "Company" : "CompanyRecovery",
    Timestamp: now,
    details: { action, commandId, subjectId, reason, system, result: "applied" },
    changes: { previous, next },
  }], { session });
}

export async function freezeCompany({ companyId, actorId, commandId, session, now = lifecycleNow() }) {
  if (!session?.inTransaction()) throw new Error("Company transaction required");
  if (await CompanyMembership.exists({ company: companyId, role: "manager", status: "active" }).session(session)) {
    throw new ApiError(409, "Un gestionnaire reste en activité.", "MANAGER_REMAINS");
  }
  const freeze = {
    actor: actorId, commandId, reason,
    frozenAt: now, deadline: deadlineAt(now), generation: randomUUID(),
  };
  const result = await Company.updateOne(
    { _id: companyId, status: "active", deletedAt: null },
    { $set: { status: "inactive", freeze } },
    { session, runValidators: true },
  );
  if (result.modifiedCount !== 1) throw new ApiError(409, "Le profil a changé.", "COMPANY_STATE_CHANGED");
  await lifecycleAudit({
    companyId, actorId, subjectId: actorId, targetId: companyId, commandId,
    action: "freeze", previous: "active", next: "inactive",
    reason: "Départ du dernier gestionnaire", session, now,
  });
  const { frozenAt, deadline, generation } = freeze;
  return { frozenAt, deadline, generation };
}

// Runs under the same serialization lock as submission and approval. Only
// the operational profile and its presentation settings are removed.
export async function retireIfDue(company, session, now = lifecycleNow()) {
  if (!currentLab()) return "disabled";
  if (!session?.inTransaction()) throw new Error("Company transaction required");
  const { freeze, _id: id } = company;
  if (company.status !== "inactive" || freeze?.reason !== reason ||
      !freeze.generation || !freeze.deadline || freeze.deadline > now || company.deletedAt) return "stale";
  if (await CompanyRecovery.exists({ company: id, status: "pending" }).session(session)) return "protected";
  if (await CompanyMembership.exists({ company: id, role: "manager", status: "active" }).session(session)) return "manager";

  const branding = await CompanyBranding.findOne({ company: id }).session(session).lean();
  const { generation } = freeze;
  await CompanyFinanceArchive.create([{
    _id: id, generation, retiredAt: now,
    baseCurrency: company.baseCurrency, balance: company.balance, usdBalance: company.usdBalance,
    totalWeightExpedited: company.totalWeightExpedited, remainWeight: company.remainWeight,
    receiptCounter: branding?.receiptCounter, receiptPrefix: branding?.receiptPrefix,
    partners: company.partners, operations: company.operations,
    transactions: company.transactions, usdCustomers: company.usdCustomers,
  }], { session });
  await CompanyBranding.deleteOne({ company: id }, { session });
  await CompanyInvitation.updateMany(
    { company: id, status: "pending" },
    { $set: { status: "expired", expiresAt: now } }, { session },
  );
  const result = await Company.deleteOne({
    _id: id, status: "inactive", deletedAt: null, "freeze.generation": generation,
    "freeze.reason": reason, "freeze.deadline": { $lte: now },
  }, { session });
  if (result.deletedCount !== 1) throw new Error("Retirement lost its generation");
  await lifecycleAudit({
    companyId: id, actorId: freeze.actor, subjectId: id, targetId: id,
    commandId: "retire-" + generation, action: "retire", system: true,
    previous: "inactive", next: "retired", reason: "Échéance du gel sans dossier protégé", session, now,
  });
  return "retired";
}

export async function processFrozenCompany(companyId, generation) {
  if (!currentLab()) return "disabled";
  const now = lifecycleNow();
  await earlierAdmissions();
  return runTransaction(async session => {
    const company = await Company.findOneAndUpdate({
      _id: companyId, status: "inactive", deletedAt: null,
      "freeze.reason": reason, "freeze.generation": generation, "freeze.deadline": { $lte: now },
    }, { $inc: { operationRevision: 1 } }, { session, returnDocument: "after", timestamps: false });
    return company ? retireIfDue(company, session, now) : "stale";
  });
}

export async function processDueProfiles() {
  if (!currentLab()) throw new Error("Profile retirement is disabled");
  const results = [];
  const queue = Company.find({
    status: "inactive", deletedAt: null, "freeze.reason": reason,
    "freeze.deadline": { $lte: lifecycleNow() },
  }).select("_id freeze.generation").lean().cursor();
  for await (const job of queue) {
    const result = await processFrozenCompany(job._id, job.freeze.generation);
    results.push({ id: String(job._id), result });
  }
  return results;
}
