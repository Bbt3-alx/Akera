import { buffer } from "node:stream/consumers";
import PDFDocument from "pdfkit";
import { check } from "./core.js";

const titles = {
  cash: "Reçu de transfert",
  advance: "Attestation d’avance",
  repayment: "Reçu de remboursement",
  refund: "Reçu de restitution",
};
const money = (value, currency = "GNF") =>
  value.toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ") + " " + currency;

// Only immutable fields from the customer's own document are printed.
export async function counterReceipt(state, reference) {
  const r = state.finance.receipts.find((row) => row.id === reference || row.ref === reference);
  check(r && Object.hasOwn(titles, r.kind), "Document introuvable.", 404);
  const doc = new PDFDocument({
    size: "A4",
    margin: 54,
    info: { Title: titles[r.kind], Author: "Akera", CreationDate: new Date(r.at) },
  });
  const bytes = buffer(doc);
  const ink = "#161922",
    grey = "#535d69";
  doc.fillColor(ink).font("Helvetica-Bold").fontSize(16).text("Akera");
  doc.moveDown(2).fontSize(25).text(titles[r.kind]).moveDown(0.4);
  doc
    .fontSize(11)
    .font("Helvetica")
    .fillColor(grey)
    .text(r.ref + "   /   " + r.at.slice(0, 16).replace("T", " ") + " UTC")
    .moveDown(2);
  function row(label, value) {
    const h = Math.max(
      20,
      doc.font("Helvetica-Bold").fontSize(11).heightOfString(value, { width: 290 }) + 6,
    );
    if (doc.y + h + 14 > 774) doc.addPage();
    const y = doc.y;
    doc.strokeColor("#dce1e7").moveTo(54, y).lineTo(540, y).stroke();
    doc
      .font("Helvetica")
      .fillColor(grey)
      .text(label, 54, y + 10, { width: 180 });
    doc
      .font("Helvetica-Bold")
      .fillColor(ink)
      .text(value, 250, y + 10, { width: 290, align: "right" });
    doc.y = y + h + 14;
  }
  row("Client", r.client);
  if (r.kind !== "repayment") {
    row("Transfert", r.transferRef);
    row("Bénéficiaire", r.beneficiary);
    row("Montant du transfert", money(r.total, "FCFA"));
  }
  row(
    {
      cash: "Somme encaissée",
      refund: "Somme restituée",
      advance: "Somme avancée",
      repayment: "Somme remboursée",
    }[r.kind],
    money(r.kind === "advance" ? r.gross : r.amount),
  );
  if (r.kind === "advance") row("Encaissé à l’octroi", money(0));
  if (r.kind === "repayment") {
    for (const line of r.allocations) {
      row("Imputé sur " + line.ref, money(line.amount));
      row("Reste sur ce transfert", money(line.balance));
    }
  }
  if (r.kind === "repayment" || r.kind === "advance") row("Solde dû à cette date", money(r.balance));
  doc
    .moveDown(2)
    .font("Helvetica")
    .fillColor(grey)
    .fontSize(10)
    .text("Conservez ce document. Il ne permet pas de retirer des fonds.", 54, doc.y);
  doc.end();
  return bytes;
}
