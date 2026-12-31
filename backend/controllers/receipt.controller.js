import { matchesPayment } from '../utils/receiptConsistency.js';
import Receipt from '../models/Receipt.js';
import mongoose from 'mongoose';
import { verifyReceiptReference } from '../services/receipt.service.js';
import { findReadableTransactionReference } from '../services/transaction.service.js';
import { ApiError } from '../middlewares/errorHandler.js';

export const verifyReceipt = async (req, res) => {
  res.set("Cache-Control", "no-store");
  const valid = await verifyReceiptReference(req.params.reference);
  return res.status(valid ? 200 : 404).json({ success: valid, valid });
};

export const downloadReceipt = async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(404).json({ success: false, message: "Not found" });
  }

  const { companyId, role } = req.context;
  const receipt = await Receipt.findOne(
    { _id: req.params.id, company: companyId },
    "transaction snapshot signatureHash pdfPath",
  ).lean();

  const transaction = await findReadableTransactionReference({
    id: receipt?.transaction,
    companyId,
    userId: req.user.id,
    role,
  });

  if (!transaction) {
    return res.status(404).json({ success: false, message: "Not found" });
  }

  res.set("Cache-Control", "private, no-store");
  // Legacy links omit the code. Never disclose a mismatch before checking access.
  const expectedCode = req.query.transactionCode;
  const snapshotCode = receipt.snapshot?.transactionCode;
  if (
    !matchesPayment(receipt, transaction) ||
    (expectedCode !== undefined && expectedCode !== transaction.transactionCode) ||
    (snapshotCode !== undefined && snapshotCode !== transaction.transactionCode)
  ) {
    throw new ApiError(409, "Receipt does not match transaction", "RECEIPT_TRANSACTION_MISMATCH");
  }

  if (receipt.pdfPath) {
    return res.download(receipt.pdfPath, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }

  // Fetch the private bytes only for the authorized company and transaction.
  const stored = await Receipt.findOne(
    { _id: receipt._id, company: companyId, transaction: receipt.transaction },
    "receiptNumber pdfData",
  );
  if (!stored?.pdfData?.length) {
    return res.status(404).json({ success: false, message: "Not found" });
  }
  return res.attachment(`receipt-${stored.receiptNumber}.pdf`).send(stored.pdfData);
};
