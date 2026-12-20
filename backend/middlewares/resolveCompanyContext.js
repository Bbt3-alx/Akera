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
      .populate("company", "_id name status deletedAt businessType transferWorkflows enabledModules")
      .lean();

    const company = membership?.company;
    if (
      !company?._id ||
      company._id.toString() !== companyId.toLowerCase() ||
      company.deletedAt ||
      (company.status !== undefined && company.status !== "active")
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

    next();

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
