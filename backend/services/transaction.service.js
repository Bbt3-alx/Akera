import { assertCollectionApproval } from "../utils/collectionApproval.js";
import { insertWithCode, runWithCodeRetry } from "../utils/transactionCodeRetry.js";
import { lockOperation } from "../utils/companyOperation.js";
import { assertIntentScope, reserveCreation, runIntentTransaction } from "../utils/financialIntent.js";
import { readHistory, historyOrder } from "./transactionHistory.js";
import Transaction from "../models/Transaction.js";
import {
  assertSameTransactionInput,
  isTransactionKeyCollision,
  normalizeTransactionInput,
  transactionInputHash,
} from "../utils/transactionIdempotency.js";
import Company from "../models/Company.js";
import AccountOperation from "../models/AccountOperation.js";
import CompanyMembership from "../models/CompanyMembership.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import LedgerEntry from "../models/LedgerEntry.js";
import { convert } from "../utils/convertAmount.js";
import { isValidRate } from "../../shared/exchange.js";
import { generateTransactionCode } from "../utils/generateTransactionCode.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { ACCOUNTS } from "../constants/accounts.js";
import { writeJournalEntries } from "./ledger.service.js";
import { generateReceipt } from "./receipt.service.js";
import {
  assertSameIdempotencyPayload,
  generateAccountOperationCode,
  normalizeCollectionIdempotencyPayload,
} from "./accountOperation.service.js";

const transactionPartnerPopulate = {
  path: "membership",
  select: "user",
  populate: {
    path: "user",
    select: "firstName lastName name email",
  },
};

const transactionCreatedByPopulate = {
  path: "createdBy",
  select: "firstName lastName name email",
};

export async function listCompanyTransactions({ companyId, query = {} }) {
  return listTransactions({
    filter: buildTransactionListFilter({ companyId, query }),
    query,
  });
}

export async function listMyTransactions({ companyId, userId, query = {} }) {
  return listTransactions({
    filter: buildTransactionListFilter({ companyId, userId, query }),
    query,
  });
}

export async function getTransactionByCodeForContext({
  companyId,
  userId,
  role,
  transactionCode,
}) {
  return findTransactionForContext({
    companyId,
    userId,
    role,
    identifierFilter: { transactionCode },
  });
}

export async function getTransactionByIdForContext({
  companyId,
  userId,
  role,
  id,
}) {
  return findTransactionForContext({
    companyId,
    userId,
    role,
    identifierFilter: { _id: id },
  });
}

export async function findReadableTransactionReference({ companyId, userId, role, id }) {
  if (!companyId || !userId || !id) return null;

  const filter = buildTransactionReadFilter({
    companyId,
    userId,
    role,
    identifierFilter: { _id: id },
  });

  if (!filter) return null;

  return Transaction.findOne(filter, [
    "transactionCode", "status", "inputAmount", "inputCurrency", "companyAmount",
    "companyCurrency", "partnerAmount", "partnerCurrency", "beneficiaryName", "exchangeRate",
  ].join(" ")).lean();
}

export async function getTrialBalanceForCompany({ companyId, role }) {
  if (role !== "manager") {
    throw new ApiError(
      403,
      "Only managers can view trial balance",
      "TRIAL_BALANCE_MANAGER_REQUIRED",
    );
  }

  const results = await LedgerEntry.aggregate([
    {
      $match: {
        company: companyId,
      },
    },
    {
      $group: {
        _id: {
          currency: "$currency",
          accountCode: "$accountCode",
        },
        totalDebit: { $sum: "$debit" },
        totalCredit: { $sum: "$credit" },
      },
    },
  ]);

  const trialBalance = {};

  for (const row of results) {
    const { currency, accountCode } = row._id;
    const balance = row.totalDebit - row.totalCredit;

    if (!trialBalance[currency]) {
      trialBalance[currency] = {};
    }

    trialBalance[currency][accountCode] = balance;
  }

  for (const currency in trialBalance) {
    const total = Object.values(trialBalance[currency]).reduce(
      (sum, val) => sum + val,
      0,
    );

    if (Math.abs(total) > 0.001) {
      throw new ApiError(
        500,
        `Trial balance not balanced for currency ${currency}`,
        "TRIAL_BALANCE_ERROR",
      );
    }
  }

  return trialBalance;
}

// Service to create a transaction
export async function createTransactionService({
  recordOutcome,
  companyId,
  membershipId,
  userId,
  payload,
}) {
  const input = normalizeTransactionInput(payload);
  const { inputAmount, inputCurrency, idempotencyKey } = input;
  assertIntentScope(idempotencyKey, "transaction", companyId, userId);
  const idempotencyHash = transactionInputHash(input);
  const approval = { ...payload.approval };

  const createOrReplay = async (session, collision) => {
    await lockOperation(companyId, session);
    const membership = await CompanyMembership.findOne({
      _id: membershipId,
      user: userId,
      company: companyId,
      role: "partner",
      status: "active",
    }).session(session);

    if (!membership) {
      throw new ApiError(
        404,
        "Partner account not found",
        "PARTNER_ACCOUNT_NOT_FOUND",
      );
    }

    const existing = await Transaction.findOne({
      idempotencyKey,
      company: companyId,
      createdBy: userId,
      membership: membership._id,
    }).session(session);
    if (existing) {
      assertSameTransactionInput(existing, idempotencyHash);
      await recordOutcome?.({ session, transaction: existing, replay: true });
      return existing;
    }
    // A key collision permits only a lookup, even if the winning row has disappeared.
    if (collision) throw collision;
    await reserveCreation(idempotencyKey, session);

    const company = await Company.findById(companyId).session(session);
    if (!company)
      throw new ApiError(404, "Company not found", "COMPANY_NOT_FOUND");

    // Retrieve exchange rate
    const rateDoc = await CompanyExchangeRate.findOne({
      company: companyId,
    }).session(session);

    if (!rateDoc) {
      throw new ApiError(
        400,
        "Exchange rate not configured",
        "EXCHANGE_RATE_NOT_CONFIGURED",
      );
    }

    const rate = rateDoc.rate;
    if (!isValidRate(rate) || rateDoc.from !== "FCFA" || rateDoc.to !== "GNF") {
      throw new ApiError(400, "Invalid exchange rate", "INVALID_RATE");
    }

    const partnerAmount = convert({
      amount: inputAmount,
      from: inputCurrency,
      to: membership.currency,
      rate,
    });

    const companyAmount = convert({
      amount: inputAmount,
      from: inputCurrency,
      to: company.baseCurrency,
      rate,
    });

    // A replay above returns the committed terms, regardless of today's price.
    // Only new postings require consent to the actual rate and exact debit.
    if (!isValidRate(approval?.rate) || !Number.isFinite(approval.partnerAmount) ||
        approval.partnerAmount <= 0 || !["FCFA", "GNF"].includes(approval.partnerCurrency)) {
      throw new ApiError(400, "Approval of the rate and debit is required", "INVALID_FINANCIAL_APPROVAL");
    }
    if (rate !== approval.rate || membership.currency !== approval.partnerCurrency ||
        partnerAmount !== approval.partnerAmount) {
      throw new ApiError(409, "Rate or debit changed", "FINANCIAL_TERMS_CHANGED");
    }

    // A snapshot read alone would not detect a concurrent write. Updating the
    // same rate document forces a write conflict and a fresh transaction retry.
    // Do not change the timestamp displayed as the manager's last price edit.
    const locked = await CompanyExchangeRate.updateOne(
      { _id: rateDoc._id, company: companyId, rate, from: "FCFA", to: "GNF" },
      { $inc: { approvedTransfers: 1 } },
      { session, timestamps: false },
    );
    if (locked.modifiedCount !== 1) {
      throw new ApiError(409, "Rate or debit changed", "FINANCIAL_TERMS_CHANGED");
    }

    // Create transaction
    const transaction = await insertWithCode(Transaction, {
      transactionCode: generateTransactionCode(company.code),
      company: companyId,
      membership: membershipId,

      inputAmount,
      inputCurrency,

      partnerAmount,
      partnerCurrency: membership.currency,

      companyAmount,
      companyCurrency: company.baseCurrency,

      exchangeRate: rate,

      beneficiaryName: input.beneficiaryName,
      description: input.description,
      idempotencyKey,
      idempotencyHash,
      createdBy: userId,
    }, session);

    // Ledger append-only
    const entries = await writeJournalEntries({
      companyId,
      transactionId: transaction._id,
      userId,
      session,
      entries: [
        {
          accountCode: ACCOUNTS.PARTNER_BALANCE,
          membership: membershipId,
          currency: membership.currency,
          debit: transaction.partnerAmount,
          credit: 0,
        },
        {
          accountCode: ACCOUNTS.CLEARING,
          currency: membership.currency,
          debit: 0,
          credit: transaction.partnerAmount,
        },
      ],
    });

    // Update the cache
    const debitResult = await CompanyMembership.updateOne(
      {
        _id: membershipId,
        company: companyId,
        user: userId,
        role: "partner",
        status: "active",
        currency: membership.currency,
        balance: { $gte: partnerAmount },
      },
      {
        $inc: { balance: -partnerAmount },
      },
      { session },
    );
    if (debitResult.modifiedCount !== 1) {
      throw new ApiError(400, "Insufficient balance", "INSUFFICIENT_BALANCE");
    }

    await recordOutcome?.({ session, transaction, entries });
    return transaction;
  };

  try {
    return await runWithCodeRetry(() => runIntentTransaction(createOrReplay));
  } catch (error) {
    if (!isTransactionKeyCollision(error)) throw error;
    // MongoDB aborts the losing transaction. Recheck membership and read the
    // committed winner in a fresh session, never inside the aborted snapshot.
    return runTransaction((session) => createOrReplay(session, error));
  }
}

export async function createCollectionTransactionService({
  companyId,
  membershipId,
  userId,
  payload,
}) {
  const normalized = normalizeCollectionIdempotencyPayload(payload);
  const approval = payload.approval && { ...payload.approval };
  const idempotencyKey = normalizeIdempotencyKey(payload.idempotencyKey);

  const createOrReplay = async (session) => {
    await lockOperation(companyId, session);
    const membership = await CompanyMembership.findOne({
      _id: membershipId,
      user: userId,
      company: companyId,
      role: "partner",
      status: "active",
    }).session(session);

    if (!membership) {
      throw new ApiError(
        404,
        "Partner account not found",
        "PARTNER_ACCOUNT_NOT_FOUND",
      );
    }

    const existingOperation = await AccountOperation.findOne({
      company: companyId,
      createdBy: userId,
      idempotencyKey,
    })
      .session(session)
      .lean();

    if (existingOperation) {
      assertSameIdempotencyPayload(existingOperation, normalized);

      const existingTransaction = await Transaction.findOne({
        _id: existingOperation.linkedTransaction,
        company: companyId,
        membership: membershipId,
        createdBy: userId,
        sourceType: "correspondent_collection",
      }).session(session);

      if (!existingTransaction) {
        throw new ApiError(
          409,
          "Idempotent collection transaction is unavailable",
          "IDEMPOTENT_COLLECTION_TRANSACTION_MISSING",
        );
      }

      return {
        transaction: existingTransaction,
        accountOperation: existingOperation,
      };
    }

    if (normalized.collectedCurrency !== membership.currency) {
      throw new ApiError(
        400,
        "Collected currency must match partner account currency",
        "COLLECTION_CURRENCY_MISMATCH",
      );
    }

    const company = await Company.findById(companyId).session(session);
    if (!company) {
      throw new ApiError(404, "Company not found", "COMPANY_NOT_FOUND");
    }

    let offer;
    if (normalized.collectedCurrency !== company.baseCurrency) {
      offer = await CompanyExchangeRate.findOne({
        company: companyId,
      }).session(session);

      if (!offer) {
        throw new ApiError(
          400,
          "Exchange rate not configured",
          "EXCHANGE_RATE_NOT_CONFIGURED",
        );
      }
    } else if (approval != null) {
      throw new ApiError(409, "Aucune conversion attendue pour cette collecte.", "FINANCIAL_TERMS_CHANGED");
    }

    const companyAmount = convert({
      amount: normalized.collectedAmount,
      from: normalized.collectedCurrency,
      to: company.baseCurrency,
      rate: offer?.rate,
    });
    // This older endpoint fixes the amount collected on the member side.
    // Its half-up rounding differs from the correspondent payout workflow.
    const approvedRateAt = offer && assertCollectionApproval(approval, {
      companyId, offer, inputSide: "account",
      amount: normalized.collectedAmount, currency: normalized.collectedCurrency,
      payoutAmount: companyAmount, payoutCurrency: company.baseCurrency,
      conversionDirection: normalized.collectedCurrency + "_TO_" + company.baseCurrency,
    });
    const previousBalance = membership.balance ?? 0;
    const currentBalance = previousBalance + normalized.collectedAmount;

    const transaction = await insertWithCode(Transaction, {
      transactionCode: generateTransactionCode(company.code),
      company: companyId,
      membership: membershipId,

      inputAmount: normalized.collectedAmount,
      inputCurrency: normalized.collectedCurrency,

      partnerAmount: normalized.collectedAmount,
      partnerCurrency: membership.currency,

      companyAmount,
      companyCurrency: company.baseCurrency,

      exchangeRate: offer?.rate,
      approvedRateAt,
      sourceType: "correspondent_collection",

      beneficiaryName: normalized.beneficiaryName,
      description: normalized.description,

      idempotencyKey,
      createdBy: userId,
    }, session);

    const [accountOperation] = await AccountOperation.create(
      [
        {
          company: companyId,
          targetMembership: membershipId,
          createdByMembership: membershipId,
          createdBy: userId,
          linkedTransaction: transaction._id,
          type: "deposit",
          status: "completed",
          amount: normalized.collectedAmount,
          currency: normalized.collectedCurrency,
          previousBalance,
          currentBalance,
          operationCode: generateAccountOperationCode(),
          idempotencyKey,
          idempotencyPayload: normalized,
        },
      ],
      { session },
    );

    const ledgerEntries = await writeJournalEntries({
      accountOperationId: accountOperation._id,
      companyId,
      userId,
      session,
      entries: [
        {
          accountCode: ACCOUNTS.CASH_HELD_BY_CORRESPONDENT,
          currency: accountOperation.currency,
          debit: accountOperation.amount,
          credit: 0,
        },
        {
          accountCode: ACCOUNTS.PARTNER_BALANCE,
          membership: membershipId,
          currency: accountOperation.currency,
          debit: 0,
          credit: accountOperation.amount,
        },
      ],
    });

    accountOperation.ledgerEntries = ledgerEntries.map((entry) => entry._id);
    await accountOperation.save({ session });

    const balanceUpdate = await CompanyMembership.updateOne(
      {
        _id: membershipId,
        company: companyId,
        user: userId,
        role: "partner",
        status: "active",
        currency: normalized.collectedCurrency,
      },
      { $inc: { balance: normalized.collectedAmount } },
      { session },
    );

    if (balanceUpdate.modifiedCount !== 1) {
      throw new ApiError(
        500,
        "Failed to update partner balance",
        "PARTNER_BALANCE_UPDATE_FAILED",
      );
    }

    return { transaction, accountOperation };
  };

  return runWithCodeRetry(() => runTransaction(createOrReplay));
}

// Service to pay a transaction
export async function payTransactionService({
  recordOutcome,
  companyId,
  transactionCode,
  managerId,
}) {
  return runTransaction(async (session) => {
    await lockOperation(companyId, session);
    const membership = await CompanyMembership.findOne({
      user: managerId,
      company: companyId,
      status: "active",
      role: "manager",
    }).session(session);

    if (!membership) {
      throw new ApiError(403, "Only managers can pay", "UNAUTHORIZED");
    }

    const transaction = await Transaction.findOneAndUpdate(
      {
        transactionCode,
        company: companyId,
        status: "pending",
      },
      { $set: { status: "processing" } },
      { new: true, session },
    );

    if (!transaction) {
      const existing = await Transaction.findOne({
        transactionCode,
        company: companyId,
      }).session(session);

      if (existing?.status === "processing") {
        throw new ApiError(409, "Transaction in progress", "TX_IN_PROGRESS");
      }

      if (existing?.status === "canceling") {
        throw new ApiError(
          409,
          "Transaction is been canceled",
          "TX_CANCELING",
        )
      }

      if (existing?.status === "canceled") {
        throw new ApiError(
          400,
          "Canceled transactions cannot be paid",
          "TX_CANCELED",
        )
      }

      if (existing?.status === "completed") {
        if (String(existing.processedBy) !== String(managerId)) {
          throw new ApiError(409, "Payment was processed by another user", "PAYMENT_ACTOR_MISMATCH");
        }
        await recordOutcome?.({ session, transaction: existing, replay: true });
        return existing;
      }

      throw new ApiError(400, "Transaction not payable", "NOT_PAYABLE");
    }

    // Ledger entry append-only
    const entries = await writeJournalEntries({
      companyId,
      transactionId: transaction._id,
      userId: managerId,
      session,
      entries: [
        // CLEARING TO FX_POSITION (GNF)
        {
          accountCode: ACCOUNTS.CLEARING,
          currency: transaction.partnerCurrency,
          debit: transaction.partnerAmount,
          credit: 0,
        },
        {
          accountCode: ACCOUNTS.FX_POSITION,
          currency: transaction.partnerCurrency,
          debit: 0,
          credit: transaction.partnerAmount,
        },

        // FX_POSITION TO COMPANY_CASH (FCFA)
        {
          accountCode: ACCOUNTS.FX_POSITION,
          currency: transaction.companyCurrency,
          debit: transaction.companyAmount,
          credit: 0,
        },
        {
          accountCode: ACCOUNTS.COMPANY_CASH,
          currency: transaction.companyCurrency,
          debit: 0,
          credit: transaction.companyAmount,
        },
      ],
    });

    const debitCompany = await Company.updateOne(
      {
        _id: companyId,
        balance: { $gte: transaction.companyAmount },
      },
      { $inc: { balance: -transaction.companyAmount } },
      { session },
    );

    if (debitCompany.modifiedCount !== 1) {
      throw new ApiError(
        400,
        "Insufficient company balance",
        "INSUFFICIENT_COMPANY_BALANCE",
      );
    }

    transaction.status = "completed";
    transaction.processedBy = managerId;
    transaction.processedAt = new Date();

    await transaction.save({ session });

    const receipt = await generateReceipt({
      transaction,
      companyId,
      managerId,
      session,
    });

    await recordOutcome?.({ session, transaction, entries, receipt });
    return { transaction, receipt };
  });
}

// Service to cancel a pending transaction
export async function cancelPendingTransactionService({
  recordOutcome,
  companyId,
  transactionCode,
  managerId,
  reason,
}) {
  return runTransaction(async (session) => {
    await lockOperation(companyId, session);
    // Verify manager role
    const membership = await CompanyMembership.findOne({
      user: managerId,
      company: companyId,
      role: "manager",
      status: "active",
    }).session(session);

    if (!membership) {
      throw new ApiError(
        403,
        "Only managers can cancel transactions",
        "UNAUTHORIZED",
      );
    }

    // Lock pending transaction
    const transaction = await Transaction.findOneAndUpdate(
      {
        transactionCode,
        company: companyId,
        status: "pending",
      },
      {
        $set: {
          status: "canceling",
        },
      },
      {
        new: true,
        session,
      },
    );

    if (!transaction) {
      throw new ApiError(
        404,
        "Transaction cannot be canceled",
        "NOT_CANCELABLE",
      );
    }

    const sourceType = transaction.sourceType || "partner_balance";
    if (sourceType === "correspondent_collection") {
      throw new ApiError(
        400,
        "Collection-backed transactions cannot be canceled in this MVP",
        "COLLECTION_TRANSACTION_CANCEL_UNSUPPORTED",
      );
    }

    // Recredit partner balance
    const creditPartner = await CompanyMembership.updateOne(
      {
        _id: transaction.membership,
        company: companyId,
        currency: transaction.partnerCurrency,
      },
      {
        $inc: {
          balance: transaction.partnerAmount,
        },
      },
      { session },
    );

    if (creditPartner.modifiedCount === 0) {
      throw new ApiError(
        500,
        "Failed to restore partner balance",
        "BALANCE_RESTORE_FAILED",
      );
    }

    // Reverse ledger
    const entries = await writeJournalEntries({
      companyId,
      transactionId: transaction._id,
      userId: managerId,
      session,
      entries: [
        {
          accountCode: ACCOUNTS.CLEARING,
          currency: transaction.partnerCurrency,
          debit: transaction.partnerAmount,
          credit: 0,
        },
        {
          accountCode: ACCOUNTS.PARTNER_BALANCE,
          membership: transaction.membership,
          currency: transaction.partnerCurrency,
          debit: 0,
          credit: transaction.partnerAmount,
        },
      ],
    });

    // Finalize cancellation
    transaction.status = "canceled";
    transaction.canceledBy = managerId;
    transaction.canceledAt = new Date();
    transaction.cancelReason = reason;

    await transaction.save({ session });

    await recordOutcome?.({ session, transaction, entries });
    return transaction;
  });
}

// Service to reverse a completed transaction
export async function reverseCompletedTransactionService({
  recordOutcome,
  companyId,
  transactionCode,
  managerId,
  reason,
}) {
  return runTransaction(async (session) => {
    await lockOperation(companyId, session);

    const membership = await CompanyMembership.findOne({
      user: managerId,
      company: companyId,
      role: "manager",
      status: "active",
    }).session(session);

    if(!membership) {
      throw new ApiError(
        403,
        "Only managers can reverse transactions",
        "UNAUTHORIZED",
      )
    }

    const transaction = await Transaction.findOneAndUpdate(
      {
        transactionCode,
        company: companyId,
        status: "completed",
      },
      {
        $set: {
          status: "reversing",
        },
      },
      {
        new: true,
        session,
      }
    );

    if(!transaction) {
      const existing = await Transaction.findOne({
        transactionCode,
        company: companyId,
      }).session(session);

      if(existing?.status === "reversing") {
        throw new ApiError(
        409,
        "Transaction reversal in progress",
        "TX_REVERSING",
      );
      }

      if(existing?.status === "reversed") {
        throw new ApiError(
          400,
          "Transaction already reversed",
          "TX_ALREADY_REVERSED",
        )
      }

      throw new ApiError(
        400,
        "Transaction not reversible",
        "NOT_REVERSIBLE",
      );
    }

    const sourceType = transaction.sourceType || "partner_balance";
    if (sourceType === "correspondent_collection") {
      throw new ApiError(
        400,
        "Collection-backed transactions cannot be reversed in this MVP",
        "COLLECTION_TRANSACTION_REVERSE_UNSUPPORTED",
      );
    }

    // Reverse partner balance
    const restorePartner = await CompanyMembership.updateOne(
      {
        _id: transaction.membership,
        company: companyId,
        currency: transaction.partnerCurrency,
      },
      {
        $inc: {
          balance: transaction.partnerAmount,
        },
      },
      {session}
    );

    if (restorePartner.modifiedCount !== 1) {
      throw new ApiError(
        500,
        "Failed to restore partner balance",
        "BALANCE_RESTORE_FAILED",
      );
    }

    // Restore company balance
    const restoreCompany = await Company.updateOne(
      {
        _id: companyId,
      },
      {
        $inc: {
          balance: transaction.companyAmount,
        },
      },
      { session }
    )

    if(restoreCompany.modifiedCount !== 1) {
      throw new ApiError(
        500,
        "Failed to restore company balance",
        "COMPANY_BALANCE_RESTORE_FAILED",
      );
    }

    // Reverse accounting entries
    const entries = await writeJournalEntries({
      companyId,
      transactionId: transaction._id,
      userId: managerId,
      session,
      entries: [

        // Reverse payment (GNF)
        {
          accountCode: ACCOUNTS.FX_POSITION,
          currency: transaction.partnerCurrency,
          debit: transaction.partnerAmount,
          credit: 0,
        },
        {
          accountCode: ACCOUNTS.CLEARING,
          currency: transaction.partnerCurrency,
          debit: 0,
          credit: transaction.partnerAmount,
        },

        // Reverse payment (FCFA)
        {
          accountCode: ACCOUNTS.COMPANY_CASH,
          currency: transaction.companyCurrency,
          debit: transaction.companyAmount,
          credit: 0,
        },
        {
          accountCode: ACCOUNTS.FX_POSITION,
          currency: transaction.companyCurrency,
          debit: 0,
          credit: transaction.companyAmount,
        },

        // reverse creation
        {
          accountCode: ACCOUNTS.CLEARING,
          currency: transaction.partnerCurrency,
          debit: transaction.partnerAmount,
          credit: 0,
        },
        {
          accountCode: ACCOUNTS.PARTNER_BALANCE,
          membership: transaction.membership,
          currency: transaction.partnerCurrency,
          debit: 0,
          credit: transaction.partnerAmount,
        },
      ],
    })

    await finalizeReversedTransaction({
      managerId,
      reason,
      session,
      transaction,
    });

    await recordOutcome?.({ session, transaction, entries });
    return transaction;
  })
}

export async function finalizeReversedTransaction({
  managerId,
  now = new Date(),
  reason,
  session,
  transaction,
}) {
  await lockOperation(transaction.company, session);
  transaction.status = "reversed";
  transaction.reversedAt = now;
  transaction.reversedBy = managerId;
  transaction.reversedReason = reason;

  await transaction.save({ session });

  return transaction;
}

async function listTransactions({ filter, query }) {
  if (query.history !== undefined) {
    const result = await readHistory(filter, query);
    await Transaction.populate(result.transactions, [transactionPartnerPopulate, transactionCreatedByPopulate]);
    return result;
  }
  const { page, limit } = normalizePagination(query);

  const [transactions, total] = await Promise.all([
    Transaction.find(filter)
      .sort(historyOrder)
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(transactionPartnerPopulate)
      .populate(transactionCreatedByPopulate)
      .lean(),
    Transaction.countDocuments(filter),
  ]);

  return {
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
    transactions,
  };
}

function buildTransactionListFilter({ companyId, userId, query }) {
  return {
    company: companyId,
    ...(userId && { createdBy: userId }),
    ...(query.status && { status: query.status }),
  };
}

async function findTransactionForContext({
  companyId,
  userId,
  role,
  identifierFilter,
}) {
  const filter = buildTransactionReadFilter({
    companyId,
    userId,
    role,
    identifierFilter,
  });

  if (!filter) {
    throw new ApiError(
      403,
      "Access denied",
      "TRANSACTION_ACCESS_DENIED",
    );
  }

  const transaction = await Transaction.findOne(filter)
    .populate(transactionPartnerPopulate)
    .populate(transactionCreatedByPopulate)
    .lean();

  if (!transaction) {
    throw new ApiError(
      404,
      "Transaction not found",
      "TRANSACTION_NOT_FOUND",
    );
  }

  return transaction;
}

function buildTransactionReadFilter({
  companyId,
  userId,
  role,
  identifierFilter,
}) {
  if (role === "manager" || role === "employee") {
    return {
      ...identifierFilter,
      company: companyId,
    };
  }

  if (role === "partner") {
    return {
      ...identifierFilter,
      company: companyId,
      createdBy: userId,
    };
  }

  return null;
}

function normalizePagination(query) {
  return {
    page: normalizePositiveInteger(query.page, 1),
    limit: normalizePositiveInteger(query.limit, 20),
  };
}

function normalizePositiveInteger(value, fallback) {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1) {
    return fallback;
  }

  return parsed;
}

function normalizeIdempotencyKey(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw new ApiError(
      400,
      "Idempotency key is required",
      "MISSING_IDEMPOTENCY_KEY",
    );
  }

  return value.trim();
}
