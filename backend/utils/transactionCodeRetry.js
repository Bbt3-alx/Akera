import { ApiError } from "../middlewares/errorHandler.js";

const MAX_ATTEMPTS = 5;
class CodeAlreadyTaken extends Error {}

function duplicateOfCandidate(error, model, document) {
  if (error?.code !== 11000 ||
      error.hasErrorLabel?.("UnknownTransactionCommitResult") ||
      error.errorLabels?.includes("UnknownTransactionCommitResult")) return false;

  const fields = model.modelName === "CorrespondentCollection"
    ? ["company", "transactionCode"]
    : ["transactionCode"];
  const { keyPattern, keyValue } = error;
  if (!keyPattern && !keyValue) return false;
  if (keyPattern && (Object.keys(keyPattern).length !== fields.length ||
      !fields.every(field => keyPattern[field] === 1))) return false;
  return !keyValue || (Object.keys(keyValue).length === fields.length &&
    fields.every(field => Object.hasOwn(keyValue, field) &&
      String(keyValue[field]) === String(document[field])));
}

// Only a rejected insertion can authorize a fresh code. Never classify a
// duplicate reported later by the ledger, the audit or the commit itself.
export async function insertWithCode(model, document, session) {
  try {
    const [created] = await model.create([document], { session });
    return created;
  } catch (error) {
    if (!duplicateOfCandidate(error, model, document)) throw error;
    throw new CodeAlreadyTaken("Business code already allocated", { cause: error });
  }
}

// Outside withTransaction: a duplicate aborts the current MongoDB transaction.
// Re-enter the whole command, including authorization, intent and rate checks.
export async function runWithCodeRetry(work, errorCode = "TRANSACTION_CODE_COLLISION") {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (!(error instanceof CodeAlreadyTaken)) throw error;
    }
  }
  throw new ApiError(409, "Impossible d’attribuer un code unique à cette opération.", errorCode);
}
