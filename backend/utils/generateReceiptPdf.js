import PDFDocument from "pdfkit";
import { buffer } from "node:stream/consumers";
import QRcode from "qrcode";

export async function generateReceiptPdf({
  receiptNumber,
  verificationToken,
  snapshot,
  company,
  branding,
  signatureHash,
}) {
  const doc = new PDFDocument({
    size: "A4",
    margin: 50,
  });

  // QR verification
  const baseUrl = (process.env.BASE_URL || process.env.API_URL || "http://localhost:3000")
    .replace(/\/+$/, "");
  const verificationUrl = `${baseUrl}/api/v1/receipts/verify/${verificationToken}`;
  const qrImage = await QRcode.toDataURL(verificationUrl);

  if (snapshot.kind === "correspondent") {
    drawCorrespondentReceipt(doc, { company, receiptNumber, snapshot, qrImage });
    doc.end();
    return buffer(doc);
  }

  // Header with company branding
  if(branding?.logoUrl){
    try {
      doc.image(branding.logoUrl, 450, 20, {width: 100})
    } catch (_) {}
  }

  doc
    .fillColor(branding?.primaryColor || "#000")
    .fontSize(22)
    .text(company.name || "Company", {align: "center"});

  doc.moveDown();

  doc
    .fontSize(18)
    .fillColor("#000")
    .text("PAYMENT RECEIPT", { align: "center"});

  doc.moveDown(2);

  // Receipt details
  doc.fontSize(12);

  doc.text(`Receipt Number: ${receiptNumber}`);
  doc.text(`Transaction Code: ${snapshot.transactionCode}`);
  doc.text(`Beneficiary: ${snapshot.beneficiaryName}`);

  doc.moveDown();

  doc.text(
    `Amount: ${snapshot.companyAmount} ${snapshot.companyCurrency}`,
  );
  
  doc.text(`Exchange Rate: ${snapshot.exchangeRate}`);

  doc.text(`Processed At: ${new Date(snapshot.processedAt).toLocaleString()}`);

  doc.moveDown();

  // QR code
  doc.image(qrImage, {
    fit: [100, 100],
    align: "center",
  });

  doc.moveDown(8);

  // Signature
  doc.fontSize(10).text(`Signature Hash: ${signatureHash}`);

  doc.moveDown(8);

  // Footer
  doc
    .fontSize(10)
    .fillColor("#666")
    .text(
      branding?.footerText || "Generated securely by Akera System",
      {align: "center"},
    );

  doc.end();

  // MongoDB can retry the payment callback. Keep each render private until commit.
  return buffer(doc);
}

function drawCorrespondentReceipt(doc, { company, receiptNumber, snapshot, qrImage }) {
  const ink = "#172B45";
  const accent = "#08665D";
  const amount = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 8 })
    .format(snapshot.companyAmount).replace(/[\u202f\u00a0]/g, " ");
  const date = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short", timeStyle: "medium", timeZone: "UTC",
  }).format(snapshot.processedAt);

  doc.fillColor(accent).font("Helvetica-Bold").fontSize(15).text(company.name);
  doc.moveDown().fillColor(ink).fontSize(24).text("Reçu de paiement");
  doc.font("Helvetica").fontSize(11).text(receiptNumber);
  doc.moveDown(2).fillColor(accent).font("Helvetica-Bold").fontSize(26)
    .text(amount + " " + snapshot.companyCurrency);
  for (const [label, value] of [
    ["Bénéficiaire", snapshot.beneficiaryName],
    ["Code de transaction", snapshot.transactionCode],
    ["Paiement effectué le", date + " UTC"],
  ]) {
    doc.moveDown(1.5).fillColor("#506175").font("Helvetica").fontSize(11).text(label);
    doc.fillColor(ink).font("Helvetica-Bold").fontSize(14).text(value);
  }
  doc.moveDown(2);
  const y = doc.y;
  doc.image(qrImage, 50, y, { width: 130 });
  doc.fontSize(12).text("Vérification du paiement", 198, y + 34);
  doc.font("Helvetica").fontSize(11).text(
    "Scannez ce code pour vérifier la validité du reçu auprès d’Akera.", 198, y + 55,
    { width: 265 },
  );
}
