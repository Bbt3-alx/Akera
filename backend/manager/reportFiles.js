import { buffer } from "node:stream/consumers";
import { crc32, deflateSync } from "node:zlib";
import PDFDocument from "pdfkit";
import { csvCell } from "./collaboratorReports.js";

export function delimited(report) {
  const lines = [];
  // Each section has its own column names. Keep the same field count on every line.
  let width = 2;
  for (const section of report.sections) width = Math.max(width, section.columns.length);
  function line(row) {
    lines.push(row.map(csvCell).join(";") + ";".repeat(width - row.length));
  }
  line(["Akera", report.company]);
  line([report.title, report.scope]);
  line(["Période", report.period]);
  line(["Généré le", report.issued]);
  for (const warning of report.warnings) line(["Attention", warning]);
  for (const s of report.sections) {
    line([s.title, s.note || ""]);
    line(s.columns);
    for (const row of s.rows) line(row.map((v) => v ?? "Non disponible"));
    for (const total of s.totals ?? []) line(total);
  }
  return "\uFEFF" + lines.join("\r\n") + "\r\n";
}

// The profile holds only 48x48 validated RGB pixels. Never give a path or a URL to PDFKit.
function logoPng(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{9216}$/.test(value)) return;
  const pixels = Buffer.from(value, "base64");
  const chunk = (name, data) => {
    const part = Buffer.alloc(data.length + 12);
    part.writeUInt32BE(data.length);
    part.write(name, 4);
    data.copy(part, 8);
    part.writeUInt32BE(crc32(part.subarray(4, -4)), part.length - 4);
    return part;
  };
  const scan = Buffer.alloc(48 * 145);
  for (let i = 0; i < 48; i++) pixels.copy(scan, 145 * i + 1, 144 * i, 144 * (i + 1));
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.from([0, 0, 0, 48, 0, 0, 0, 48, 8, 2, 0, 0, 0])),
    chunk("IDAT", deflateSync(scan)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 8 });
const text = (v) =>
  (typeof v === "number" ? number.format(v) : String(v ?? "Non disponible"))
    .normalize("NFC")
    .replace(/\s+/gu, " ")
    .trim();

export async function printable(report, logo) {
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: 0,
    autoFirstPage: false,
    info: { Title: report.title, Author: "Akera" },
  });
  const output = buffer(doc);
  const mark = logoPng(logo);
  const left = 36,
    width = 770,
    bottom = 543;
  const ink = "#151B29",
    muted = "#485368";
  const font = (size = 10, bold = false) =>
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);
  const line = (top) =>
    doc
      .moveTo(left, top)
      .lineTo(left + width, top)
      .strokeColor("#DADFE9")
      .stroke();
  let page = 0,
    y = 0;
  function write(label, size = 10, bold = false, color = ink, gap = 5) {
    font(size, bold).fillColor(color).text(text(label), left, y, { width });
    y = doc.y + gap;
  }
  function next() {
    doc.addPage();
    page++;
    if (mark) doc.image(mark, left, 22, { width: 24 });
    font(13, true)
      .fillColor(ink)
      .text(text(report.company), left + (mark ? 32 : 0), 26, { width: 500 });
    y = Math.max(52, doc.y + 9);
    font(10).fillColor(muted).text(report.period, 548, 28, { width: 258, align: "right" });
    line(y);
    y += 12;
    write(report.title, 16, true);
    write(report.scope, 10, false, muted, 11);
    line(555);
    font(9)
      .fillColor(muted)
      .text("Akera    /    " + report.issued, left, 566);
    doc.text("Page " + page, 700, 566, { width: 106, align: "right" });
  }
  next();
  for (const warning of report.warnings) {
    if (y + font().heightOfString(text(warning), { width }) > bottom) next();
    write(warning, 10, false, "#764800");
  }
  for (const s of report.sections) {
    if (y + 92 + (s.note ? font(9).heightOfString(text(s.note), { width }) : 0) > bottom) next();
    const col = width / s.columns.length;
    const numeric = s.columns.map((_, j) => s.rows.some((row) => typeof row[j] === "number"));
    const opts = (i) => ({ width: col - 12, align: numeric[i] ? "right" : "left", lineGap: 1 });
    function height(row, head = false) {
      font(head ? 9 : 10, head);
      return Math.max(...row.map((value, i) => doc.heightOfString(text(value), opts(i)))) + 13;
    }
    function row(values, head = false) {
      const h = height(values, head);
      if (head) doc.rect(left, y, width, h).fill("#EEF2F7");
      font(head ? 9 : 10, head).fillColor(head ? muted : ink);
      values.forEach((v, i) => doc.text(text(v), left + col * i + 6, y + 6, opts(i)));
      y += h;
      if (!head) line(y);
    }
    function start(continued = false) {
      write(s.title + (continued ? " (suite)" : ""), 12, true, ink, 6);
      if (s.note && !continued) write(s.note, 9, false, muted, 7);
      row(s.columns, true);
    }
    start();
    if (!s.rows.length) {
      y += 6;
      write("Aucune opération sur cette période.", 10, false, muted);
    }
    for (const r of s.rows) {
      if (y + height(r) > bottom) {
        next();
        start(true);
      }
      row(r);
    }
    y += 8;
    for (const [label, value] of s.totals ?? []) {
      if (y + 25 > bottom) {
        next();
        write(s.title + " (suite)", 12, true);
      }
      write(label + "    " + text(value), 10, true);
    }
    y += 12;
  }
  doc.end();
  return output;
}
