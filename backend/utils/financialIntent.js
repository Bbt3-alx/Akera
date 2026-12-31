import { lockOperation } from "./companyOperation.js";
import Decision from "../models/FinancialIntentDecision.js";
import { createHash } from "node:crypto";
import { runTransaction } from "./dbTransaction.js";
import { ApiError } from "../middlewares/errorHandler.js";

// This binding catches accidental replays across sessions/companies. It is
// public and never replaces the authenticated actor or server-side filters.
function matchesScope(key, kind, companyId, userId) {
  if (!key.trim().startsWith("r08.")) return true; // Historical opaque keys.
  const nonce = key.split(".")[1];
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(nonce)) return false;
  const scope = JSON.stringify([String(companyId), String(userId), kind, nonce]);
  const digest = createHash("sha256").update(scope).digest("hex");
  return key === "r08." + nonce + "." + digest;
}

export function assertIntentScope(key, kind, companyId, userId) {
  if (!matchesScope(key, kind, companyId, userId)) {
    throw new ApiError(409, "Intent context changed", "FINANCIAL_INTENT_SCOPE_MISMATCH");
  }
}

export function intentNotFound() {
  // A concurrent write may still be in flight. This is not a rejection.
  return new ApiError(404, "No visible result yet", "FINANCIAL_INTENT_NOT_FOUND");
}

export function intentFilter(req, kind) {
  const { companyId } = req.context;
  const userId = req.user.id;
  const key = req.get("Idempotency-Key");
  if (!key?.trim()) {
    throw new ApiError(400, "Idempotency key is required", "MISSING_IDEMPOTENCY_KEY");
  }
  if (!matchesScope(key, kind, companyId, userId)) throw intentNotFound();
  return { company: companyId, createdBy: userId, idempotencyKey: key };
}

// Both correspondent flows use the same durable unique index. A second write
// can lose the race after its initial lookup. MongoDB aborts that session, so
// resolve the winner in a fresh, read-only transaction and compare inputs.
export async function runCorrespondentCreation(
  { model, companyId, userId, idempotencyKey, check },
  create,
) {
  const filter = { company: companyId, createdBy: userId, idempotencyKey };
  const execute = async (session, collision) => {
    await lockOperation(companyId, session);
    const existing = await model.findOne(filter).session(session).lean();
    if (existing) {
      check(existing);
      return existing;
    }
    if (collision) throw collision;
    await reserveCreation(idempotencyKey, session);
    return create(session);
  };

  try {
    return await runIntentTransaction(execute);
  } catch (error) {
    const keys = error?.keyPattern ?? error?.keyValue;
    if (error?.code !== 11000 || !keys || Object.keys(keys).length !== 3 ||
        !Object.keys(filter).every(key => Object.hasOwn(keys, key))) {
      throw error;
    }
    return runTransaction(session => execute(session, error));
  }
}

// Competing inserts on the primary key can end in E11000 instead of a
// transient transaction error. Read the winner in a fresh snapshot once.
class DecisionCollision extends Error {}

export async function runIntentTransaction(work) {
  try {
    return await runTransaction(work);
  } catch (error) {
    if (!(error instanceof DecisionCollision)) throw error;
    return runTransaction(work);
  }
}

export async function decide(key, state, session, closureId) {
  const existing = await Decision.findById(key).session(session).lean();
  if (existing) {
    if (existing.state === "closed") {
      if (state === "closed") return false;
      throw new ApiError(409, "Intent closed", "FINANCIAL_INTENT_CLOSED");
    }
    throw new ApiError(409, "Intent already recorded", "FINANCIAL_INTENT_RECORDED");
  }
  try {
    await Decision.create([{ _id: key, state, closureId }], { session });
  } catch (error) {
    if (error?.code === 11000) throw new DecisionCollision();
    throw error;
  }
  return true;
}

export async function reserveCreation(key, session) {
  if (key.startsWith("r08.")) await decide(key, "recorded", session);
}
