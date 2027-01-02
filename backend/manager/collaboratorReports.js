import { buffer } from "node:stream/consumers";
import PDFDocument from "pdfkit";
import { check } from "./core.js";

const kinds = {
  cash: "Transfert",
  advance: "Avance",
  repayment: "Remboursement",
  refund: "Restitution",
  order: "Remise",
  default: "Impayé signalé",
  name: "Nom corrigé",
};
const statuses = {
  pending: "À payer",
  partial: "Partiel",
  paid: "Payé",
  cancelled: "Annulé",
  incident: "Incident",
  suspended: "Suspendu",
  verify: "À vérifier",
  done: "Enregistré",
};
const clean = (value) =>
  value
    .normalize("NFD")
    .replace(/\p{Mark}/gu, "")
    .trim()
    .toLocaleLowerCase("fr-FR");
const singleLine = (value) =>
  value
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, " ")
    .trim();

function validDate(value) {
  if (!value) return true;
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// Match the on-screen labels before filtering, even when only one namesake
// remains. The opaque key itself never appears as an export column.
function authorLabels(rows) {
  const names = new Map();
  for (const { actor, actorKey } of rows) {
    const name = clean(actor);
    if (!names.has(name)) names.set(name, new Set());
    names.get(name).add(actorKey);
  }
  const keys = new Set([...names.values()].flatMap((set) => (set.size > 1 ? [...set] : [])));
  let length = 4;
  while (new Set([...keys].map((key) => key.slice(0, length))).size < keys.size) length++;
  return (row) =>
    keys.has(row.actorKey)
      ? row.actor + " · " + row.actorKey.slice(0, length).toUpperCase()
      : row.actor;
}

export function activityReport(state, request) {
  const {
    scope,
    revision,
    privateRevision,
    author = "",
    kind = "",
    status = "",
    from = "",
    to = "",
    term = "",
  } = request ?? {};
  check(scope === "team" || scope === "personal", "Choisissez le périmètre du rapport.");
  const collective = scope === "team";
  check(!collective || state.permissions.includes("reports"), "Accès aux rapports retiré.", 403);
  check(
    Number.isSafeInteger(revision) &&
      Number.isSafeInteger(privateRevision) &&
      state.revision === revision &&
      state.privateRevision === privateRevision,
    "L’activité a changé. Actualisez la liste avant de recommencer.",
    409,
  );
  check(
    [author, kind, status, from, to, term].every((v) => typeof v === "string") &&
      (!author || (collective && /^[a-f0-9]{24}$/.test(author))) &&
      (!kind || Object.hasOwn(kinds, kind)) &&
      (!status || Object.hasOwn(statuses, status)),
    "Filtres de rapport invalides.",
  );
  check(
    validDate(from) && validDate(to) && (!from || !to || from <= to),
    "Vérifiez les dates du rapport.",
  );

  // Only the current server projection supplies rows, authors and amounts.
  // A reader of team reports may also export a strictly personal activity.
  const visible = state.activity.filter((row) => collective || row.mine);
  const label = authorLabels(collective ? visible : []);
  const search = clean(term);
  const rows = [];
  const totals = { transfers: 0, collected: 0, delivered: 0, refunded: 0 };
  for (const row of visible) {
    const day = row.at.slice(0, 10);
    if (
      (author && row.actorKey !== author) ||
      (kind && row.kind !== kind) ||
      (status && row.status !== status) ||
      (from && day < from) ||
      (to && day > to)
    )
      continue;
    const operation = kinds[row.kind];
    const decision = statuses[row.status];
    if (
      search &&
      !clean([row.ref, row.name, operation, decision, row.actor].join(" ")).includes(search)
    )
      continue;
    const amount = ["default", "name"].includes(row.kind) ? null : row.amount;
    check(
      amount === null || (Number.isSafeInteger(amount) && amount >= 0),
      "Montant indisponible.",
      409,
    );
    rows.push({
      at: row.at,
      ref: singleLine(row.ref),
      kind: operation,
      name: singleLine(row.name),
      actor: singleLine(label(row)),
      status: decision,
      amount,
    });
    if (["cash", "advance"].includes(row.kind)) totals.transfers++;
    if (["cash", "repayment"].includes(row.kind)) totals.collected += amount;
    if (row.kind === "order") totals.delivered += amount;
    if (row.kind === "refund") totals.refunded += amount;
  }
  check(
    Object.values(totals).every(Number.isSafeInteger),
    "Les totaux dépassent la précision disponible. Réduisez la période.",
  );
  return {
    scope,
    companyName: singleLine(state.companyName),
    ownerName: singleLine(state.ownerName),
    viewerName: singleLine(state.name),
    from,
    to,
    filtered: Boolean(author || kind || status || from || to || search),
    rows,
    totals,
  };
}

export function csvCell(value) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = singleLine(value);
  // Quotes alone do not stop spreadsheet applications from evaluating cells.
  const prefix = /^[\s\p{Cf}]*[=+@-]/u.test(text.normalize("NFKC")) ? "'" : "";
  return '"' + prefix + text.replaceAll('"', '""') + '"';
}

export function reportCsv(report) {
  const rows = [
    [
      "Date (UTC)",
      "Référence",
      "Opération",
      "Client ou destinataire",
      "Auteur",
      "Statut",
      "Montant (GNF)",
    ],
    ...report.rows.map((r) => [r.at, r.ref, r.kind, r.name, r.actor, r.status, r.amount]),
  ];
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(";")).join("\r\n") + "\r\n";
}

const utc = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "UTC",
});
const integer = new Intl.NumberFormat("fr-FR");
const gnf = (amount) =>
  amount == null ? "—" : integer.format(amount).replace(/\s/g, " ") + " GNF";
const date = (iso) => iso.split("-").reverse().join("/");

export async function reportPdf(report) {
  const team = report.scope === "team";
  const title = team ? "Activité de l’établissement" : "Mon activité";
  const doc = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margin: 0,
    autoFirstPage: false,
    info: { Title: title, Author: "Akera" },
  });
  const bytes = buffer(doc);
  const ink = "#111318",
    grey = "#535D69";
  const left = 36,
    right = 806;
  let page = 0,
    y;
  const font = (size, bold = false) =>
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(size);
  function rule(top) {
    doc.moveTo(left, top).lineTo(right, top).strokeColor("#DCE1E7").stroke();
  }
  const columns = [
    ["Date (UTC)", 36, 96],
    ["Opération", 144, 130],
    ["Client ou destinataire", 286, 166],
    ["Auteur", 464, 106],
    ["Statut", 582, 76],
    ["Montant", 670, 136],
  ];
  function startPage() {
    doc.addPage();
    page++;
    font(15, true).fillColor(ink).text("Akera", left, 29);
    font(10).fillColor(grey).text(title, 110, 33);
    font(9).text("Page " + page, 700, 33, { width: 106, align: "right" });
    rule(53);
    y = 67;
    if (page === 1) {
      font(16, true).fillColor(ink).text(report.companyName, left, y, { width: 770 });
      font(11)
        .fillColor(grey)
        .text(
          "Établissement de " + report.ownerName + "   /   " + report.viewerName,
          left,
          doc.y + 4,
          { width: 770 },
        );
      const period =
        [report.from && "Du " + date(report.from), report.to && "Au " + date(report.to)]
          .filter(Boolean)
          .join("   /   ") || "Toutes les dates";
      const count = report.rows.length;
      font(10).text(
        period +
          "   /   " +
          count +
          (count > 1 ? " opérations" : " opération") +
          (report.filtered ? "   /   Filtres appliqués" : ""),
        left,
        doc.y + 6,
      );
      y = doc.y + 17;
      const t = report.totals;
      const metrics = [
        ["Transferts et avances", integer.format(t.transfers)],
        ["Encaissé", gnf(t.collected)],
        ["Remis sur ordre", gnf(t.delivered)],
        ["Restitué", gnf(t.refunded)],
      ];
      for (const [i, [label, value]] of metrics.entries()) {
        const x = left + i * 195;
        font(10).fillColor(grey).text(label, x, y);
        font(12, true)
          .fillColor(ink)
          .text(value, x, y + 15);
      }
      y += 45;
    }
    doc.rect(left - 6, y, right - left + 12, 24).fill("#F5F7F9");
    for (const [label, x, width] of columns) {
      font(9, true)
        .fillColor(grey)
        .text(label, x, y + 8, { width, align: label === "Montant" ? "right" : "left" });
    }
    y += 24;
    rule(551);
    font(9)
      .fillColor(grey)
      .text(
        "Une avance augmente la dette du client et ne compte pas dans les encaissements.",
        left,
        562,
      );
  }
  startPage();
  for (const row of report.rows) {
    const values = [
      utc.format(new Date(row.at)),
      row.kind + "\n" + row.ref,
      row.name,
      row.actor,
      row.status,
      gnf(row.amount),
    ];
    const cells = columns.map(([, x, width], i) => ({
      x,
      text: values[i],
      bold: i === 5,
      options: { width, lineGap: 1.5, align: i === 5 ? "right" : "left" },
    }));
    const height =
      Math.max(...cells.map((c) => font(10, c.bold).heightOfString(c.text, c.options))) + 16;
    if (y + height > 546) startPage();
    for (const c of cells) {
      font(10, c.bold)
        .fillColor(ink)
        .text(c.text, c.x, y + 8, c.options);
    }
    y += height;
    rule(y);
  }
  if (!report.rows.length)
    font(11)
      .fillColor(grey)
      .text("Aucune opération pour cette sélection.", left, y + 18);
  doc.end();
  return bytes;
}
