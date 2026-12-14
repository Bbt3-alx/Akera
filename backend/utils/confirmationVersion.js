import { createHash } from "node:crypto";
import { ApiError } from "../middlewares/errorHandler.js";

// Use the same fields for populated reads and for documents read in a transaction.
// Include the actual values even when two revisions share a millisecond timestamp.
export function getConfirmationVersion(row) {
  const values = [
    row._id ?? row.id, row.updatedAt, row.status,
    row.correspondentMembership?._id ?? row.correspondentMembership,
    row.transactionCode ?? row.collectionCode ?? row.deliveryCode,
    row.beneficiaryName ?? row.customerName, row.beneficiaryPhone ?? row.customerPhone,
    row.amount, row.currency, row.payoutAmount, row.payoutCurrency,
    row.rateValue, row.rateBaseAmount, row.note ?? row.description,
  ];
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

export function assertConfirmationVersion(row, version) {
  if (version !== getConfirmationVersion(row)) {
    throw new ApiError(
      409,
      "Review the latest operation details before confirming",
      "CONFIRMATION_STALE",
    );
  }
}
