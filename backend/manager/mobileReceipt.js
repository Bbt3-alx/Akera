import { buffer } from "node:stream/consumers";
import PDFDocument from "pdfkit";
import { check } from "./core.js";

const providers = { orange: "Orange Money", wave: "Wave" };
const titles = { deposit: "Reçu de dépôt", withdrawal: "Reçu de retrait" };
const clean = (s) => s.normalize("NFC").replace(/\s+/gu, " ").trim();

// The caller has just projected the workspace for the current role. Only print
// the confirmed operation's public fields, never the workspace or its notes.
export async function mobileReceipt(state, id) {
  const row = state.mobileMoney?.operations.find((op) => op.id === id);
  check(row?.status === "confirmed", "Justificatif indisponible.", 404);
  const { companyName, ref, kind, provider, amount, phone, confirmedAt, operatorRef } = row;
  check(
    Object.hasOwn(titles, kind) &&
      Object.hasOwn(providers, provider) &&
      [ref, companyName, phone, operatorRef].every((s) => typeof s === "string" && s.trim()) &&
      Number.isSafeInteger(amount) &&
      amount > 0 &&
      typeof confirmedAt === "string" &&
      Number.isFinite(Date.parse(confirmedAt)),
    "Confirmation incomplète.",
    409,
  );
  const date = new Date(confirmedAt);
  const doc = new PDFDocument({
    size: "A4",
    margin: 52,
    info: {
      Title: titles[kind] + " · " + providers[provider],
      Author: "Akera",
      CreationDate: date,
    },
  });
  const bytes = buffer(doc);
  const ink = "#171721",
    muted = "#50576A";
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const line = (y) =>
    doc
      .strokeColor("#DCE1E7")
      .moveTo(left, y)
      .lineTo(left + width, y)
      .stroke();
  doc.font("Helvetica-Bold").fontSize(18).fillColor("#324CBE").text("Akera");
  doc.fontSize(11).fillColor(muted).text("Mobile Money", left, 56, { align: "right" });
  line(86);
  doc
    .fontSize(23)
    .fillColor(ink)
    .text(titles[kind] + " · " + providers[provider], left, 120);
  doc.font("Helvetica").fontSize(12).fillColor(muted).moveDown(0.5).text(clean(companyName));
  doc.moveDown(1.6).text(kind === "deposit" ? "Montant déposé" : "Montant retiré");
  doc
    .moveDown(0.4)
    .font("Helvetica-Bold")
    .fontSize(26)
    .fillColor(ink)
    .text(clean(amount.toLocaleString("fr-FR")) + " FCFA");

  let top = doc.y + 28;
  function detail(label, value) {
    line(top);
    doc
      .fillColor(muted)
      .font("Helvetica")
      .fontSize(11)
      .text(label, left, top + 15);
    doc
      .fillColor(ink)
      .font("Helvetica-Bold")
      .fontSize(12)
      .text(value, left + 166, top + 14, { width: width - 166, align: "right" });
    top = doc.y + 15;
  }
  detail(kind === "deposit" ? "Numéro crédité" : "Numéro débité", clean(phone));
  detail("Référence opérateur", clean(operatorRef));
  detail("Référence Akera", clean(ref));
  detail("Confirmation", date.toLocaleString("fr-FR", { timeZone: "UTC" }) + " UTC");
  line(top);
  doc
    .font("Helvetica")
    .fontSize(11)
    .fillColor(muted)
    .text(
      "Ce reçu atteste la confirmation enregistrée par l’entreprise dans Akera. " +
        "Pour vérifier l’opération, utilisez la référence opérateur auprès de " +
        providers[provider] +
        ".",
      left,
      top + 24,
      { width, lineGap: 4 },
    );
  doc.end();
  return bytes;
}
