import { lockOperation } from "../utils/companyOperation.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { createHash, randomBytes } from "node:crypto";
import Transaction from "../models/Transaction.js";
import { generateReceiptSignature } from "../utils/receiptSignature.js";
import CompanyBranding from "../models/CompanyBranding.js";
import Receipt from "../models/Receipt.js";
import Company from "../models/Company.js";
import { generateReceiptPdf } from "../utils/generateReceiptPdf.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { verifyCorrespondentReceipt } from "./correspondentReceipt.service.js";

const MAX_RECEIPT_CREATE_ATTEMPTS = 3;

function hashVerificationToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

export async function verifyReceiptReference(reference) {
  if (/^v4\.[a-f0-9]{64}$/.test(reference)) {
    const { verifyReceipt } = await import("../manager/paymentsReceipt.js");
    return verifyReceipt(reference);
  }
  if (/^v3\.[a-f0-9]{64}$/.test(reference)) return verifyCorrespondentReceipt(reference);
  // Only receipts issued before token support may be checked by number.
  const filter = /^v2\.[a-f0-9]{64}$/.test(reference)
    ? { verificationTokenHash: hashVerificationToken(reference) }
    : { receiptNumber: reference, verificationTokenHash: { $exists: false } };

  const receipt = await Receipt.findOne(
    filter,
    "company transaction snapshot signatureHash",
  ).lean();

  if (!receipt?.company || !receipt.transaction || !receipt.snapshot?.transactionCode) {
    return false;
  }
  if (generateReceiptSignature(receipt.snapshot) !== receipt.signatureHash) {
    return false;
  }

  // Reversing a payment leaves the original receipt snapshot unchanged.
  const payment = await Transaction.exists({
    _id: receipt.transaction,
    company: receipt.company,
    transactionCode: receipt.snapshot.transactionCode,
    status: "completed",
  });
  return Boolean(payment);
}

function buildCompanyShortCode(companyId) {
  return companyId.toString().slice(-6).toUpperCase();
}

function buildReceiptNumber({ prefix, companyId, counter }) {
  return [
    prefix || "RCPT",
    buildCompanyShortCode(companyId),
    counter.toString().padStart(6, "0"),
  ].join("-");
}

function buildReceiptSnapshot(transaction) {
  return {
    transactionCode: transaction.transactionCode,
    beneficiaryName: transaction.beneficiaryName,

    inputAmount: transaction.inputAmount,
    inputCurrency: transaction.inputCurrency,

    companyAmount: transaction.companyAmount,
    companyCurrency: transaction.companyCurrency,

    partnerAmount: transaction.partnerAmount,
    partnerCurrency: transaction.partnerCurrency,

    exchangeRate: transaction.exchangeRate,

    processedAt: transaction.processedAt,
  };
}

function isDuplicateKeyError(error) {
  return error?.code === 11000;
}

function isDuplicateKeyFor(error, field) {
  return Boolean(error?.keyPattern?.[field] || error?.keyValue?.[field]);
}

function findReceiptForTransaction(transactionId, companyId, session) {
  return Receipt.findOne({
    transaction: transactionId,
    company: companyId,
  }).session(session);
}

async function getNextReceiptBranding({ company, companyId, session }) {
  return CompanyBranding.findOneAndUpdate(
    {company: companyId},
    {
      $setOnInsert: {
        company: companyId,
        receiptPrefix: company.receiptPrefix || "RCPT",
        primaryColor: "#1A73E8",
        footerText: "Generated securely by Akera system"
      },
      $inc: {receiptCounter: 1},
    },
    {
      new: true,
      upsert: true,
      session,
    }
  );
}

export async function generateReceipt({
  transaction,
  companyId,
  managerId,
  session,
}) {
  if (!companyId || String(transaction.company) !== String(companyId)) {
    throw new ApiError(404, "Transaction not found", "TRANSACTION_NOT_FOUND");
  }
  if (!session) return runTransaction(tx => generateReceipt({ transaction, companyId, managerId, session: tx }));
  await lockOperation(companyId, session);
  const existing = await findReceiptForTransaction(transaction._id, companyId, session);
  if (existing) return existing;

  const company = await Company.findById(companyId).session(session);
  if (!company) {
    throw new ApiError(404, "Company not found", "COMPANY_NOT_FOUND");
  }

  const snapshot = buildReceiptSnapshot(transaction);
  const signatureHash = generateReceiptSignature(snapshot);

  for (let attempt = 0; attempt < MAX_RECEIPT_CREATE_ATTEMPTS; attempt += 1) {
    const receipt = await createReceiptAttempt({
      company,
      companyId,
      managerId,
      session,
      signatureHash,
      snapshot,
      transaction,
    });

    if (receipt) return receipt;
  }

  throw new ApiError(
    409,
    "Unable to generate a unique receipt number",
    "RECEIPT_NUMBER_COLLISION",
  );
}

async function createReceiptAttempt({
  company,
  companyId,
  managerId,
  session,
  signatureHash,
  snapshot,
  transaction,
}) {
  const existing = await findReceiptForTransaction(transaction._id, companyId, session);
  if (existing) return existing;

  const branding = await getNextReceiptBranding({ company, companyId, session });
  const receiptNumber = buildReceiptNumber({
    prefix: branding.receiptPrefix,
    companyId,
    counter: branding.receiptCounter,
  });

  const numberAlreadyExists = await Receipt.findOne({
    receiptNumber,
  }).session(session);

  if (numberAlreadyExists) return null;

  const verificationToken = "v2." + randomBytes(32).toString("hex");
  const pdfData = await generateReceiptPdf({
    verificationToken,
    receiptNumber,
    snapshot,
    company,
    branding,
    signatureHash,
  });

  try {
    const [receipt] = await Receipt.create(
      [
        {
          transaction: transaction._id,
          company: companyId,
          receiptNumber,
          snapshot,
          signatureHash,
          verificationTokenHash: hashVerificationToken(verificationToken),
          pdfData,
          generatedBy: managerId,
        },
      ],
      { session },
    );

    return receipt;
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;

    const existing = await findReceiptForTransaction(transaction._id, companyId, session);
    if (existing) return existing;

    if (isDuplicateKeyFor(error, "receiptNumber")) return null;

    throw error;
  }
}
