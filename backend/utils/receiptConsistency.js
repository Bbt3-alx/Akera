import { generateReceiptSignature } from "./receiptSignature.js";

// Some legacy file receipts have only the code. Never infer a missing field.
// Newly issued receipts carry a complete, hashed snapshot.
export function matchesPayment(receipt, transaction) {
  const { snapshot, signatureHash } = receipt;
  if (signatureHash && (!snapshot || generateReceiptSignature(snapshot) !== signatureHash)) return false;
  if (transaction.status && transaction.status !== "completed") return false;
  const fields = [
    "transactionCode", "inputAmount", "inputCurrency", "companyAmount", "companyCurrency",
    "partnerAmount", "partnerCurrency", "beneficiaryName", "exchangeRate",
  ];
  return fields.every(field => snapshot?.[field] === undefined || snapshot[field] === transaction[field]);
}
