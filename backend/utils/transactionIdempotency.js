import { createHash } from "node:crypto";
import { ApiError } from "../middlewares/errorHandler.js";

export function normalizeTransactionInput(payload = {}) {
  const {
    inputAmount, inputCurrency, beneficiaryName, description, idempotencyKey,
  } = payload;
  const amount = typeof inputAmount === "string" && /^\d+(?:\.\d+)?$/.test(inputAmount.trim())
    ? Number(inputAmount)
    : inputAmount;

  if (!Number.isFinite(amount) || amount <= 0 || amount > Number.MAX_SAFE_INTEGER) {
    throw new ApiError(400, "Invalid amount", "INVALID_AMOUNT");
  }
  if (!["FCFA", "GNF"].includes(inputCurrency)) {
    throw new ApiError(400, "Unsupported currency. Allowed: FCFA, GNF", "UNSUPPORTED_CURRENCY");
  }
  if (typeof beneficiaryName !== "string" || beneficiaryName.trim().length < 3) {
    throw new ApiError(
      400,
      "Beneficiary name is required and must be at least 3 characters",
      "INVALID_BENEFICIARY_NAME",
    );
  }
  if (description != null && typeof description !== "string") {
    throw new ApiError(400, "Description must be a string", "INVALID_DESCRIPTION");
  }
  if (typeof idempotencyKey !== "string" || !idempotencyKey.trim()) {
    throw new ApiError(400, "Idempotency key is required", "MISSING_IDEMPOTENCY_KEY");
  }

  return {
    inputAmount: amount,
    inputCurrency,
    beneficiaryName: beneficiaryName.trim(),
    description: description?.trim() || undefined,
    // Keep the original opaque key so historical keys remain addressable.
    idempotencyKey,
  };
}

// Fixed order and client-supplied business fields only. Rates and status can change.
export function transactionInputHash(input) {
  const canonical = {
    inputAmount: input.inputAmount,
    inputCurrency: input.inputCurrency,
    beneficiaryName: input.beneficiaryName.trim(),
    description: input.description?.trim() || "",
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function assertSameTransactionInput(existing, hash) {
  // Historical transactions predate persisted hashes. Never replay a collection.
  if (
    (existing.sourceType ?? "partner_balance") !== "partner_balance" ||
    (existing.idempotencyHash ?? transactionInputHash(existing)) !== hash
  ) {
    throw new ApiError(
      409,
      "Idempotency key already used with different payload",
      "IDEMPOTENCY_KEY_CONFLICT",
    );
  }
}

export function isTransactionKeyCollision(error) {
  const keys = error?.keyPattern ?? error?.keyValue;
  if (error?.code !== 11000 || !keys) return false;
  const fields = ["idempotencyKey", "company", "createdBy", "membership"];
  return Object.keys(keys).length === fields.length &&
    fields.every((key) => Object.hasOwn(keys, key));
}
