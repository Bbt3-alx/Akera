import { matchesPayment } from "../utils/receiptConsistency.js";
import {
  createCollectionTransactionService,
  createTransactionService,
  payTransactionService,
  cancelPendingTransactionService,
  reverseCompletedTransactionService,
  getTransactionByCodeForContext,
  getTransactionByIdForContext,
  getTrialBalanceForCompany,
  listCompanyTransactions,
  listMyTransactions,
} from "../services/transaction.service.js";
import { intentFilter, intentNotFound } from "../utils/financialIntent.js";
import Receipt from "../models/Receipt.js";
import Transaction from "../models/Transaction.js";
import { ApiError } from "../middlewares/errorHandler.js";
import {
  serializeTransaction,
  serializeTransactions,
} from "../serializers/transaction.serializer.js";
import { serializeAccountOperation } from "../serializers/accountOperation.serializer.js";
import { serializeReceipt } from "../serializers/receipt.serializer.js";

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

export const getTransactionIntent = async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const { membershipId, role } = req.context;
  if (role !== "partner") throw intentNotFound();
  const transaction = await Transaction.findOne({
    ...intentFilter(req, "transaction"),
    membership: membershipId,
    sourceType: { $in: ["partner_balance", null] },
  }).populate(transactionPartnerPopulate).populate(transactionCreatedByPopulate).lean();
  if (!transaction) throw intentNotFound();
  res.json({ success: true, data: serializeTransactionMutationResult(transaction) });
};

export const getPaymentStatus = async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const { companyId } = req.context;
  const transaction = await Transaction.findOne({
    company: companyId,
    transactionCode: req.params.transactionCode,
    $or: [
      { processedBy: req.user.id },
      { processedBy: null, status: { $in: ["pending", "processing", "canceling", "canceled"] } },
    ],
  }).populate(transactionPartnerPopulate).populate(transactionCreatedByPopulate).lean();
  if (!transaction) throw intentNotFound();

  // Use the status just read. A payment committed during this GET must not
  // attach a newly issued receipt to an older pending view.
  const receipt = transaction.status === "completed"
    ? await findReceiptForTransaction(transaction, companyId)
    : null;
  if (receipt && !matchesPayment(receipt, transaction)) {
    throw new ApiError(409, "Receipt does not match transaction", "RECEIPT_TRANSACTION_MISMATCH");
  }
  res.json({
    success: true,
    data: { transaction: serializeTransaction(transaction), receipt: serializeReceipt(receipt) },
  });
};

export const getTransactions = async (req, res) => {
  const { companyId, role } = req.context;
  // Named searches are read-only. Keep names out of URLs and reject
  // unscoped input using the same authenticated context as GET.
  const query = req.method === "POST"
    ? { ...req.body, history: req.body?.history ?? "start" }
    : req.query;
  let result;

  if (role === "partner") {
    result = await listMyTransactions({
      companyId,
      userId: req.user.id,
      query,
    });
  } else if (role === "manager" || role === "employee") {
    result = await listCompanyTransactions({
      companyId,
      query,
    });
  } else {
    throw new ApiError(
      403,
      "Access denied",
      "TRANSACTION_ACCESS_DENIED",
    );
  }

  res.status(200).json({
    success: true,
    code: 200,
    pagination: result.pagination,
    data: serializeTransactions(result.transactions),
  });
};

export const getMyTransactions = async (req, res) => {
  const { companyId, role } = req.context;

  if (role !== "partner") {
    throw new ApiError(
      403,
      "Only partners can access this resource",
      "PARTNER_ACCESS_REQUIRED",
    );
  }

  const result = await listMyTransactions({
    companyId,
    userId: req.user.id,
    query: req.query,
  });

  res.status(200).json({
    success: true,
    code: 200,
    pagination: result.pagination,
    data: serializeTransactions(result.transactions),
  });
};

export const getPartnerTransactions = getMyTransactions;

async function sendTransactionDetail(res, transaction) {
  res.set("Cache-Control", "private, no-store");
  const data = serializeTransaction(transaction);
  // Reuse the transaction read permissions. Never issue a new document on GET.
  if (transaction.status === "completed") {
    const receipt = await findReceiptForTransaction(transaction, transaction.company);
    if (receipt && matchesPayment(receipt, transaction) &&
        receipt.snapshot?.transactionCode === transaction.transactionCode &&
        receipt.snapshot?.companyAmount === transaction.companyAmount &&
        receipt.snapshot?.companyCurrency === transaction.companyCurrency) {
      data.receipt = serializeReceipt(receipt);
    } else if (receipt) {
      data.receiptUnavailable = true;
    }
  }
  res.status(200).json({ success: true, data });
}

export const getTransactionById = async (req, res) => {
  const transaction = await getTransactionByIdForContext({
    companyId: req.context.companyId,
    userId: req.user.id,
    role: req.context.role,
    id: req.params.id,
  });

  await sendTransactionDetail(res, transaction);
};

export const getTransaction = getTransactionById;

export const getTransactionByCode = async (req, res) => {
  const transaction = await getTransactionByCodeForContext({
    companyId: req.context.companyId,
    userId: req.user.id,
    role: req.context.role,
    transactionCode: req.params.transactionCode,
  });

  await sendTransactionDetail(res, transaction);
};

export const getTrialBalance = async (req, res) => {
  const data = await getTrialBalanceForCompany({
    companyId: req.context.companyId,
    role: req.context.role,
  });

  res.json({
    success: true,
    data,
  });
};

export const legacyTransactionRouteDisabled = (req, res) => {
  res.status(410).json({
    success: false,
    code: 410,
    message: "Legacy transaction route disabled.",
  });
};

// Controller to handle transaction creation
export const createTransaction = async (req, res) => {
  const transaction = await createTransactionService({
    recordOutcome: res.locals.recordOutcome,
    companyId: req.context.companyId,
    membershipId: req.context.membershipId,
    userId: req.user.id,
    payload: req.body,
  });

  const data = await serializeCreateResult({
    transaction,
    companyId: req.context.companyId,
  });

  res.status(201).json({
    success: true,
    data,
  });
};

export const createCollectionTransaction = async (req, res) => {
  const result = await createCollectionTransactionService({
    companyId: req.context.companyId,
    membershipId: req.context.membershipId,
    userId: req.user.id,
    payload: req.body,
  });

  const transaction = await findSerializableTransaction(
    result.transaction,
    req.context.companyId,
  );
  const data = {
    transaction: serializeTransaction(transaction),
    accountOperation: serializeAccountOperation(result.accountOperation),
  };

  res.locals.audit = {
    targetId: result.accountOperation._id,
    targetCode: result.accountOperation.operationCode,
    metadata: {
      transactionCode: result.transaction.transactionCode,
      amount: result.accountOperation.amount,
      currency: result.accountOperation.currency,
      type: result.accountOperation.type,
      status: result.accountOperation.status,
    },
  };

  res.status(201).json({
    success: true,
    data,
  });
};

// Controller to handle transaction payment
export const payTransaction = async (req, res) => {
  const result = await payTransactionService({
    recordOutcome: res.locals.recordOutcome,
    companyId: req.context.companyId,
    transactionCode: req.params.transactionCode,
    managerId: req.user.id,
  });

  const data = await serializePaymentResult({
    result,
    companyId: req.context.companyId,
  });

  res.json({
    success: true,
    data,
  });
};

// Controller to handle transaction cancellation
export const cancelPendingTransaction = async (req, res) => {
  const { companyId } = req.context;
  const { transactionCode } = req.params;
  const reason = normalizeCancelReason(req.body?.reason);

  const transaction = await cancelPendingTransactionService({
    recordOutcome: res.locals.recordOutcome,
    companyId,
    transactionCode,
    managerId: req.user.id,
    reason,
  });

  const data = await serializeCancelResult({
    transaction,
    companyId,
  });

  res.status(200).json({
    success: true,
    data,
  });
};

export const reverseCompletedTransaction = async (req, res) => {

  const { companyId} = req.context;
  const { transactionCode} = req.params;
  const reason = normalizeReverseReason(req.body?.reason);

  const transaction = await reverseCompletedTransactionService({
    recordOutcome: res.locals.recordOutcome,
    companyId,
    transactionCode,
    managerId: req.user.id,
    reason,
  });

  const data = await serializeReverseResult({
    transaction,
    companyId,
  });

  return res.status(200).json({
    success: true,
    data,
  });
};

async function serializePaymentResult({ result, companyId }) {
  const transaction = result?.transaction ?? result;
  const receipt =
    result?.receipt ?? (await findReceiptForTransaction(transaction, companyId));
  const serializableTransaction = await findSerializableTransaction(
    transaction,
    companyId,
  );

  return {
    transaction: serializeTransaction(serializableTransaction),
    receipt: serializeReceipt(receipt),
  };
}

async function serializeCreateResult({ transaction, companyId }) {
  const serializableTransaction = await findSerializableTransaction(
    transaction,
    companyId,
  );

  return serializeTransactionMutationResult(serializableTransaction);
}

async function serializeCancelResult({ transaction, companyId }) {
  const serializableTransaction = await findSerializableTransaction(
    transaction,
    companyId,
  );

  return serializeTransactionMutationResult(serializableTransaction);
}

async function serializeReverseResult({ transaction, companyId }) {
  const serializableTransaction = await findSerializableTransaction(
    transaction,
    companyId,
  );

  return serializeTransactionMutationResult(serializableTransaction);
}

export function serializeTransactionMutationResult(transaction) {
  return {
    transaction: serializeTransaction(transaction),
  };
}

async function findSerializableTransaction(transaction, companyId) {
  const transactionId = transaction?._id ?? transaction?.id;

  if (!transactionId) {
    return transaction;
  }

  const populatedTransaction = await Transaction.findOne({
    _id: transactionId,
    company: companyId,
  })
    .populate(transactionPartnerPopulate)
    .populate(transactionCreatedByPopulate)
    .lean();

  return populatedTransaction ?? transaction.toObject?.() ?? transaction;
}

async function findReceiptForTransaction(transaction, companyId) {
  const transactionId = transaction?._id ?? transaction?.id;

  if (!transactionId) {
    return null;
  }

  return Receipt.findOne({
    transaction: transactionId,
    company: companyId,
  }).lean();
}

export function normalizeCancelReason(reason) {
  return normalizeOptionalReason({
    errorCode: "INVALID_CANCEL_REASON",
    label: "Cancel reason",
    reason,
  });
}

export function normalizeReverseReason(reason) {
  return normalizeOptionalReason({
    errorCode: "INVALID_REVERSE_REASON",
    label: "Reverse reason",
    reason,
  });
}

function normalizeOptionalReason({ errorCode, label, reason }) {
  if (reason === undefined) {
    return undefined;
  }

  if (typeof reason !== "string") {
    throw new ApiError(
      400,
      `${label} must be a string`,
      errorCode,
    );
  }

  const trimmedReason = reason.trim();

  if (!trimmedReason) {
    return undefined;
  }

  if (trimmedReason.length > 300) {
    throw new ApiError(
      400,
      `${label} must be 300 characters or fewer`,
      errorCode,
    );
  }

  return trimmedReason;
}
