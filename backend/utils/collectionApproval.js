import { ApiError } from "../middlewares/errorHandler.js";
import { isValidRate } from "../../shared/exchange.js";

// Called only on insert, inside the same company lock as rate edits. Each
// workflow supplies its server-computed legs using its own rounding rule.
export function assertCollectionApproval(approval, {
  offer, companyId, inputSide, amount, currency, payoutAmount, payoutCurrency, conversionDirection,
}) {
  if (!isValidRate(approval?.rate) || typeof approval.companyId !== "string" ||
      typeof approval.rateUpdatedAt !== "string" || !Number.isFinite(Date.parse(approval.rateUpdatedAt)) ||
      !["account", "company"].includes(approval.inputSide) ||
      !["GNF_TO_FCFA", "FCFA_TO_GNF"].includes(approval.conversionDirection) ||
      !["GNF", "FCFA"].includes(approval.currency) || !["GNF", "FCFA"].includes(approval.payoutCurrency) ||
      !Number.isFinite(approval.amount) || approval.amount <= 0 || approval.amount > Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(approval.payoutAmount) || approval.payoutAmount <= 0) {
    throw new ApiError(400, "Confirmez le taux et les deux montants de la collecte.", "FINANCIAL_APPROVAL_REQUIRED");
  }

  // Equal timestamps can represent different rates, and different rates may
  // yield the same rounded amount. Check both version and economic terms.
  if (String(offer.company) !== String(companyId) || approval.companyId !== String(companyId) ||
      offer.from !== "FCFA" || offer.to !== "GNF" ||
      approval.rate !== offer.rate || approval.rateUpdatedAt !== offer.updatedAt?.toISOString() ||
      approval.inputSide !== inputSide || approval.conversionDirection !== conversionDirection ||
      approval.amount !== amount || approval.currency !== currency ||
      approval.payoutAmount !== payoutAmount || approval.payoutCurrency !== payoutCurrency) {
    throw new ApiError(409, "Le taux ou les montants ont changé. Vérifiez la collecte.", "FINANCIAL_TERMS_CHANGED");
  }
  return offer.updatedAt;
}
