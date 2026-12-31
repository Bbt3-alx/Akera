import { lockOperation } from "../utils/companyOperation.js";
import { Types } from "mongoose";
import { ApiError } from "../middlewares/errorHandler.js";
import AuditLog from "../models/AuditLog.js";
import Transaction from "../models/Transaction.js";
import CorrespondentCollection from "../models/CorrespondentCollection.js";
import CorrespondentDelivery from "../models/CorrespondentDelivery.js";
import { decide, intentFilter, runIntentTransaction } from "../utils/financialIntent.js";

const models = {
  transaction: Transaction,
  collection: CorrespondentCollection,
  withdrawal: CorrespondentDelivery,
};

// Author-only closure, never an administrative override or a rollback.
// The server need not trust a client clock or a previous status response.
export function closeIntent(kind) {
  return async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const { companyId, role, membershipId } = req.context;
    const filter = intentFilter(req, kind);
    const key = filter.idempotencyKey;
    if (!key.startsWith("r08.") || req.body?.confirm !== true) {
      throw new ApiError(400, "Explicit confirmation required", "INVALID_INTENT_CLOSURE");
    }
    if ((kind === "transaction" && role !== "partner") ||
        (kind === "collection" && !["manager", "partner"].includes(role))) {
      throw new ApiError(403, "Role cannot close this intent", "FORBIDDEN");
    }
    const intentId = key.split(".")[1];
    await runIntentTransaction(async session => {
      await lockOperation(companyId, session);
      // R08 documents may predate the decision collection.
      if (await models[kind].exists(filter).session(session)) {
        throw new ApiError(409, "Intent already recorded", "FINANCIAL_INTENT_RECORDED");
      }
      const closureId = new Types.ObjectId();
      if (await decide(key, "closed", session, closureId)) {
        await AuditLog.create([{
          action: "CREATE", collectionName: "FinancialIntentClosure", targetId: closureId,
          userId: req.user.id, companyId, details: { kind, intentId, membershipId, state: "closed" },
        }], { session });
      }
    });
    res.json({ success: true, data: { closed: true, intentId } });
  };
}
