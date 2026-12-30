import { frozenError, withCompanyIdentity } from "../utils/companyOperation.js";
import { isObjectIdOrHexString } from "mongoose";
import { MEMBERSHIP_STATUS } from "../constants/membershipStatus.js";
import {
  normalizeCompanyEnabledModules,
  normalizeCompanyTransferWorkflows,
} from "../constants/companyModules.js";
import CompanyMembership from "../models/CompanyMembership.js";
import { ApiError } from "./errorHandler.js";

const resolveCompanyContext = async (req, res, next) => {
  try {
    const companyId = req.headers["x-company-id"];

    if (!companyId) {
      return next(
        new ApiError(
          400,
          "Company ID header (x-company-id) is required",
          "COMPANY_ID_MISSING"
        )
      );
    }

    if (typeof companyId !== "string" || !isObjectIdOrHexString(companyId)) {
      return next(new ApiError(400, "Invalid company ID", "COMPANY_ID_INVALID"));
    }

    const membership = await CompanyMembership.findOne({
      user: req.user.id,
      company: companyId,
      status: MEMBERSHIP_STATUS.ACTIVE,
    })
      .populate("company", "_id name status deletedAt freeze.reason businessType transferWorkflows enabledModules correspondentWorkspace")
      .lean();

    const company = membership?.company;
    const frozen = company?.status === "inactive" && company.freeze?.reason === "last_manager_left";
    // Only the established GET /intent routes may reconcile a prior result.
    // Their ordinary role, module, owner and key checks still apply.
    const priorResult = frozen && req.method === "GET" && req.path === "/intent" &&
      /\/(transactions|correspondent-collections|correspondent-deliveries)$/.test(req.baseUrl);
    if (frozen && !priorResult) return next(frozenError());
    if (
      !company?._id ||
      company._id.toString() !== companyId.toLowerCase() ||
      company.deletedAt ||
      (!priorResult && company.status !== undefined && company.status !== "active")
    ) {
      return next(
        new ApiError(
          403,
          "You don't have access to this company",
          "COMPANY_ACCESS_DENIED"
        )
      );
    }

    req.context = {
      companyId: company._id,
      membershipId: membership._id,
      membershipCurrency: membership.currency,
      role: membership.role,
      permissions: membership.permissions || [],
      company: {
        id: company._id,
        name: company.name,
        businessType: company.businessType || "transfer",
        transferWorkflows: normalizeCompanyTransferWorkflows(company),
        enabledModules: normalizeCompanyEnabledModules(company),
      },
    };

    // Once the book is active, older clients must not debit a second ledger.
    const legacyFinance = req.method !== "GET" && /^\/api\/v1\/(?:transactions|operations|payments|partners|company-invitations|correspondent-[^/]+|account-operations|company\/(?:cash|exchange-rate))(?:\/|$)/i.test(req.baseUrl);
    if (legacyFinance && company.correspondentWorkspace) {
      return next(new ApiError(409, "Cette opération doit être effectuée dans le circuit Correspondants.", "WORKSPACE_REQUIRED"));
    }
    withCompanyIdentity(membership, next, legacyFinance);

  } catch (error) {

    if(process.env.NODE_ENV === "development"){
      console.error("Error resolving company context:", error);
    }

    return next(
      new ApiError(
        500,
        "Failed to resolve company context",
        "COMPANY_CONTEXT_FAILED"
      )
    );
  }
};

export default resolveCompanyContext;
