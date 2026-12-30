import { AsyncLocalStorage } from "node:async_hooks";
import Company from "../models/Company.js";
import CompanyMembership from "../models/CompanyMembership.js";
import { ApiError } from "../middlewares/errorHandler.js";

const identity = new AsyncLocalStorage();

export function withCompanyIdentity(membership, next, legacyFinance = false) {
  const { _id, role, user, accessVersion = 0 } = membership;
  return identity.run({ _id, role, user, accessVersion, legacyFinance }, next);
}

export function frozenError() {
  return new ApiError(403, "Les opérations de cette entreprise sont gelées.", "COMPANY_FROZEN");
}

// All commands for one company contend on this document, including after a
// transaction retry. A snapshot read alone would allow a concurrent freeze.
export async function lockCompany(companyId, session, { allowFrozen = false } = {}) {
  if (!session?.inTransaction?.() || !companyId) throw new Error("A company transaction is required");
  const company = await Company.findByIdAndUpdate(
    companyId,
    { $inc: { operationRevision: 1 } },
    { session, returnDocument: "after", timestamps: false },
  );
  if (company?.deletedAt) throw denied();
  if (company?.status === "active" && !company.freeze) return company;
  if (company?.status === "inactive" && company.freeze?.reason === "last_manager_left") {
    if (allowFrozen) return company;
    throw frozenError();
  }
  throw denied();
}

// A background writer has no HTTP identity but must still take the same
// company lock. HTTP commands also revalidate the exact scope admitted at
// dispatch, including the membership revision after a suspend/resume cycle.
export async function lockOperation(companyId, session) {
  const company = await lockCompany(companyId, session);
  const identityAtDispatch = identity.getStore();
  if (identityAtDispatch) {
    const { accessVersion, legacyFinance, ...binding } = identityAtDispatch;
    if (legacyFinance && company.correspondentWorkspace) throw denied();
    const current = await CompanyMembership.findOne({
      ...binding, company: companyId, status: "active",
    }).select("accessVersion").session(session).lean();
    if (!current || (current.accessVersion ?? 0) !== accessVersion) throw denied();
  }
  return company;
}

function denied() {
  return new ApiError(403, "Accès à cette entreprise refusé.", "COMPANY_ACCESS_DENIED");
}
