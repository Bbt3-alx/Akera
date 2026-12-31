import { lockOperation } from "../utils/companyOperation.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { createHash, randomBytes } from "node:crypto";
import { isObjectIdOrHexString } from "mongoose";
import { ApiError } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import CorrespondentCollection from "../models/CorrespondentCollection.js";
import CorrespondentReceipt from "../models/CorrespondentReceipt.js";
import { generateReceiptPdf } from "../utils/generateReceiptPdf.js";
import { generateReceiptSignature } from "../utils/receiptSignature.js";

const digest = (token) => createHash("sha256").update(token).digest("hex");
const number = (id) => "COR-" + String(id).toUpperCase();

function snapshotOf(row) {
  return {
    kind: "correspondent",
    company: row.company,
    id: row._id,
    transactionCode: row.transactionCode ?? row.collectionCode,
    beneficiaryName: row.beneficiaryName ?? row.customerName,
    companyAmount: row.payoutAmount,
    companyCurrency: row.payoutCurrency,
    processedAt: row.paidAt ?? row.confirmedAt,
    operator: row.paidBy ?? row.confirmedBy,
  };
}

function isPaid(row) {
  return row?.status === "paid" || row?.status === "confirmed";
}

export async function issueCorrespondentReceipt(row, session = null) {
  const snapshot = snapshotOf(row);
  if (!isPaid(row) || !snapshot.transactionCode || !snapshot.beneficiaryName ||
      !snapshot.processedAt || !snapshot.operator || !snapshot.companyCurrency ||
      !Number.isFinite(snapshot.companyAmount) || snapshot.companyAmount <= 0) {
    throw new ApiError(409, "Payment details incomplete", "RECEIPT_UNAVAILABLE");
  }
  if (!session) return runTransaction(tx => issueCorrespondentReceipt(row, tx));
  await lockOperation(row.company, session);
  const company = await Company.findById(row.company).select("name").session(session).lean();
  if (!company) throw new ApiError(404, "Company not found", "COMPANY_NOT_FOUND");
  const verificationToken = "v3." + randomBytes(32).toString("hex");
  const snapshotHash = generateReceiptSignature(snapshot);
  const pdfData = await generateReceiptPdf({
    verificationToken, snapshot, company, receiptNumber: number(row._id), signatureHash: snapshotHash,
  });
  const [receipt] = await CorrespondentReceipt.create([{
    _id: row._id, company: row.company, snapshotHash, pdfData,
    verificationTokenHash: digest(verificationToken),
  }], { session });
  return receipt;
}

export async function getCorrespondentReceipt(companyId, id) {
  const filter = { _id: id, company: companyId };
  const row = isObjectIdOrHexString(id) && await CorrespondentCollection.findOne(filter).lean();
  if (!row) throw new ApiError(404, "Collection not found", "COLLECTION_NOT_FOUND");
  if (!isPaid(row)) throw new ApiError(409, "Payment required", "RECEIPT_UNAVAILABLE");
  const read = () => CorrespondentReceipt.findOne(filter).select("+pdfData");
  let receipt = await read();
  if (!receipt) {
    // Historical payments have no PDF. Only the receipt collection may be written here.
    try {
      receipt = await issueCorrespondentReceipt(row);
    } catch (error) {
      if (error.code !== 11000) throw error;
      receipt = await read();
      if (!receipt) throw error;
    }
  }
  if (receipt.snapshotHash !== generateReceiptSignature(snapshotOf(row))) {
    throw new ApiError(409, "Payment details changed", "RECEIPT_UNAVAILABLE");
  }
  return { receiptNumber: number(row._id), pdfData: receipt.pdfData };
}

export async function verifyCorrespondentReceipt(token) {
  const receipt = await CorrespondentReceipt.findOne({ verificationTokenHash: digest(token) }).lean();
  if (!receipt) return false;
  const row = await CorrespondentCollection.findOne({ _id: receipt._id, company: receipt.company }).lean();
  return isPaid(row) && receipt.snapshotHash === generateReceiptSignature(snapshotOf(row));
}
