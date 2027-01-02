import { createHash, randomBytes } from "node:crypto";
import { buffer } from "node:stream/consumers";
import { Schema, model } from "mongoose";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { check, id } from "./core.js";
import { mobileReceipt } from "./mobileReceipt.js";
import { getCorrespondentReceipt } from "../services/correspondentReceipt.service.js";

// Snapshot and payment commit in the same transaction. Rendering is retryable
// and never reads the current transfer name, its code, or its later payments.
const Receipt = model(
  "ManagerReceipt",
  new Schema({
    company: { type: Schema.Types.ObjectId, required: true },
    ref: { type: String, required: true, unique: true },
    hash: { type: String, required: true, unique: true },
    snapshot: { type: Schema.Types.Mixed, required: true, immutable: true },
    token: { type: String, select: false },
    pdf: { type: Buffer, select: false },
  }),
);
const digest = (token) => createHash("sha256").update(token).digest("hex");

export async function issueReceipt(s, transfer, payment, ctx, refund = false) {
  const record = {
    id: id(),
    ref: payment.ref,
    transferId: transfer.id,
    at: ctx.now,
    beneficiary: refund ? transfer.client : transfer.beneficiary,
    amount: payment.amount,
    currency: refund ? "GNF" : "FCFA",
    cumulative: refund ? payment.amount : transfer.paid,
    remaining: refund ? 0 : transfer.total - transfer.paid,
    kind: refund ? "refund" : "payment",
  };
  if (!refund && transfer.mobileId) {
    // The same immutable confirmation is available in both journals.
    s.receipts.unshift({ ...record, mobileId: transfer.mobileId });
    return;
  }
  const token = "v4." + randomBytes(32).toString("hex");
  await Receipt.create(
    [
      {
        company: s.companyId,
        ref: record.ref,
        hash: digest(token),
        token,
        snapshot: { ...record, company: s.companyName },
      },
    ],
    { session: ctx.session },
  );
  s.receipts.unshift(record);
}

export async function verifyReceipt(token) {
  return Boolean(await Receipt.exists({ hash: digest(token) }));
}

export async function receiptPdf(s, reference) {
  const receipt = s.receipts.find((r) => r.ref === reference);
  check(receipt, "Reçu introuvable.", 404);
  if (receipt.mobileId) return mobileReceipt(s, receipt.mobileId);
  const legacy = s.transfers.find((t) => t.id === receipt.transferId)?.legacyId;
  if (legacy && reference === "COR-" + legacy.toUpperCase()) {
    return (await getCorrespondentReceipt(s.companyId, legacy)).pdfData;
  }
  const query = { company: s.companyId, ref: reference };
  const record = await Receipt.findOne(query).select("+pdf +token");
  check(record, "Reçu indisponible.", 404);
  if (record.pdf) return record.pdf;
  const pdf = await render(record.snapshot, record.token);
  // Concurrent downloads must return exactly the same bytes, including the PDF timestamp.
  const updated = await Receipt.updateOne(
    { ...query, pdf: { $exists: false } },
    { $set: { pdf }, $unset: { token: 1 } },
  );
  return updated.modifiedCount ? pdf : (await Receipt.findOne(query).select("+pdf")).pdf;
}

async function render(row, token) {
  const base = (process.env.BASE_URL || process.env.API_URL || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  const qr = await QRCode.toBuffer(base + "/api/v1/receipts/verify/" + token);
  const pdf = new PDFDocument({ size: "A4", margin: 48, info: { Title: row.ref } });
  const result = buffer(pdf);
  const money = (value) =>
    value.toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ") + " " + row.currency;
  const refund = row.kind === "refund";
  const date = new Date(row.at).toLocaleString("fr-FR", { timeZone: "UTC" });
  pdf.fillColor("#495DD8").font("Helvetica-Bold").fontSize(14).text(row.company, { height: 48 });
  pdf
    .moveDown(2)
    .fillColor("#171721")
    .fontSize(24)
    .text(refund ? "Remboursement · Part entreprise" : "Reçu de versement");
  pdf
    .moveDown(0.5)
    .font("Helvetica")
    .fontSize(12)
    .text(row.ref + "   /   " + date + " UTC");
  pdf.moveDown(1.5).font("Helvetica-Bold").fontSize(28).text(money(row.amount));
  pdf
    .font("Helvetica")
    .fontSize(13)
    .moveDown(0.4)
    .text(refund ? "Restitution confirmée" : row.remaining ? "Paiement partiel" : "Règlement intégral");
  const lines = [[refund ? "Client" : "Bénéficiaire", row.beneficiary]];
  if (!refund)
    lines.push(
      ["Cumul versé à cette date", money(row.cumulative)],
      ["Reste à payer à cette date", money(row.remaining)],
    );
  for (const [label, value] of lines) {
    pdf.moveDown(1.4).font("Helvetica").fillColor("#525568").fontSize(11).text(label);
    pdf.moveDown(0.25).font("Helvetica-Bold").fillColor("#171721").fontSize(15).text(value);
  }
  pdf.image(qr, 42, 605, { width: 128 });
  pdf
    .font("Helvetica")
    .fontSize(12)
    .text("Scannez ce code pour vérifier la validité de ce reçu auprès d’Akera.", 186, 650, {
      width: 270,
    });
  pdf.end();
  return result;
}
