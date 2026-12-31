import AuditLog from "../models/AuditLog.js";
import { catchAsync } from "./errorHandler.js";

// The audit row belongs to one admitted request. No amount, PIN, key, target
// ID or outcome is accepted from the request body. Only the service that
// posts the entries (or finds the existing transaction) can settle it.
export function transactionAudit(action) {
  return catchAsync(async (req, res, next) => {
    const companyId = req.context.companyId;
    const scope = { companyId, action, collectionName: "Transaction", userId: req.user.id };
    const code = req.params.transactionCode;
    const attempt = await AuditLog.create({
      ...scope,
      outcome: "attempt",
      ...(code && /^[A-Za-z0-9_-]{1,100}$/.test(code) && { targetCode: code }),
    });
    const filter = { ...scope, _id: attempt._id };

    // A drop before finish is not a refusal. The commit can still win, and
    // an error serializing the HTTP response cannot demote a posted result.
    res.once("close", async () => {
      const status = res.writableFinished ? res.statusCode : undefined;
      if (status && status < 400) return;
      const refused = status >= 400 && status < 500 && status !== 408;
      try {
        await AuditLog.updateOne(
          { ...filter, outcome: "attempt" },
          { $set: { outcome: refused ? "rejected" : "unknown", httpStatus: status } },
        );
      } catch {
        // Keep the pending record. Never report an unverified effect.
        console.error("Transaction audit outcome not available", attempt.id);
      }
    });

    res.locals.recordOutcome = async ({ session, transaction, entries, receipt, replay }) => {
      if (String(transaction.company) !== String(companyId)) throw Error("Transaction audit scope mismatch");
      const update = {
        targetId: transaction._id,
        targetCode: transaction.transactionCode,
        outcome: replay ? "replay" : "recorded",
      };
      if (!replay) {
        if (!entries?.length) throw Error("Missing transaction journal");
        update.ledgerEntryIds = entries.map(e => e._id);
        update.details = postingDetails(action, transaction, receipt);
      }
      const result = await AuditLog.updateOne(
        { ...filter, outcome: { $in: ["attempt", "unknown"] } },
        { $set: update },
        { session, runValidators: true },
      );
      if (result.modifiedCount !== 1) throw Error("Missing transaction audit attempt");
    };

    next();
  });
}

function postingDetails(action, tx, receipt) {
  const status = tx.status;
  switch (action) {
    case "TRANSACTION_CREATE":
      return {
        status, inputAmount: tx.inputAmount, inputCurrency: tx.inputCurrency,
        partnerAmount: tx.partnerAmount, partnerCurrency: tx.partnerCurrency,
        beneficiaryName: tx.beneficiaryName,
      };
    case "TRANSACTION_PAY":
      return {
        status, companyAmount: tx.companyAmount, companyCurrency: tx.companyCurrency,
        receiptId: receipt._id, receiptNumber: receipt.receiptNumber,
      };
    case "TRANSACTION_CANCEL":
      return { status, reason: tx.cancelReason };
    case "TRANSACTION_REVERSE":
      return { status, reason: tx.reversedReason };
    default:
      throw Error("Unsupported transaction audit action");
  }
}
