import { crc32, deflateRawSync } from "node:zlib";
import { check } from "./core.js";

// Small, fixed OOXML package. Only generated paths, numeric or inline text cells;
// no formulas, macros, shared strings, external relationships or user-supplied XML.
const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const header = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const esc = (value) =>
  String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/_x([0-9a-f]{4})_/gi, "_x005F_x$1_")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function archive(parts) {
  const data = [],
    directory = [];
  let offset = 0;
  for (const [name, xml] of parts) {
    const filename = Buffer.from(name);
    const raw = Buffer.from(header + xml);
    const bytes = deflateRawSync(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(33, 12); // 1980-01-01
    local.writeUInt32LE(crc32(raw), 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(filename.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20, 4);
    local.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    data.push(local, filename, bytes);
    directory.push(entry, filename);
    offset += local.length + filename.length + bytes.length;
  }
  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(parts.length, 8);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...data, index, end]);
}

const styles =
  '<styleSheet xmlns="' +
  main +
  '">' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF27355A"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="3"><xf xfId="0"/><xf xfId="0" fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf xfId="0" numFmtId="3" applyNumberFormat="1"/></cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

function tab(rows, heads, filter) {
  check(rows.length <= 1048576, "Période trop longue pour Excel. Réduisez la sélection.");
  const widths = [];
  const lines = rows.map((row, i) => {
    const cells = row.map((v, j) => {
      const ref = String.fromCharCode(65 + j) + (i + 1);
      const value = v ?? "Non disponible";
      widths[j] = Math.max(widths[j] ?? 18, Math.min(65, String(value).length + 5));
      // Excel rounds numbers beyond 15 significant digits, keep their exact text.
      if (typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) < 1e15)
        return '<c r="' + ref + '" s="2"><v>' + value + "</v></c>";
      check(String(value).length <= 32767, "Une cellule dépasse la capacité d’Excel.");
      return (
        '<c r="' +
        ref +
        '" s="' +
        (heads.has(i) ? 1 : 0) +
        '" t="inlineStr"><is><t xml:space="preserve">' +
        esc(value) +
        "</t></is></c>"
      );
    });
    return '<row r="' + (i + 1) + '">' + cells.join("") + "</row>";
  });
  const cols = widths
    .map(
      (w, j) =>
        '<col min="' + (j + 1) + '" max="' + (j + 1) + '" width="' + w + '" customWidth="1"/>',
    )
    .join("");
  const last = String.fromCharCode(64 + widths.length);
  return (
    '<worksheet xmlns="' +
    main +
    '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
    cols +
    "</cols><sheetData>" +
    lines.join("") +
    "</sheetData>" +
    (filter && rows.length > 1 ? '<autoFilter ref="A1:' + last + rows.length + '"/>' : "") +
    "</worksheet>"
  );
}

export function workbook(report) {
  const info = [
    ["Akera", report.title],
    ["Entreprise", report.company],
    ["Périmètre", report.scope],
    ["Période", report.period],
    ["Généré le", report.issued],
    ...report.warnings.map((w) => ["Attention", w]),
  ];
  const heads = new Set([0]);
  const sheets = [];
  for (const [i, s] of report.sections.entries()) {
    heads.add(info.length);
    info.push([s.title, s.rows.length + " lignes"]);
    if (s.note) info.push(["Note", s.note]);
    if (s.totals) info.push(...s.totals);
    if (!i && report.summary) {
      heads.add(info.length);
      info.push(s.columns);
      for (const row of s.rows) info.push(row);
      continue;
    }
    const name = sheets.length + 1 + " " + s.title.replace(/[\\/?*[\]:]/g, " ");
    sheets.push([
      name.slice(0, 31).replace(/['\s]+$/g, ""),
      tab([s.columns, ...s.rows], new Set([0]), true),
    ]);
  }
  sheets.unshift(["Synthèse", tab(info, heads, false)]);
  const relationships = (items) =>
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    items
      .map(
        ([type, path], i) =>
          '<Relationship Id="rId' +
          (i + 1) +
          '" Type="' +
          rel +
          "/" +
          type +
          '" Target="' +
          path +
          '"/>',
      )
      .join("") +
    "</Relationships>";
  const names = sheets.map((_, i) => "worksheets/sheet" + (i + 1) + ".xml");
  const types = [
    ["workbook.xml", "sheet.main"],
    ["styles.xml", "styles"],
    ...names.map((n) => [n, "worksheet"]),
  ];
  return archive([
    [
      "[Content_Types].xml",
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        types
          .map(
            ([n, t]) =>
              '<Override PartName="/xl/' +
              n +
              '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
              t +
              '+xml"/>',
          )
          .join("") +
        "</Types>",
    ],
    ["_rels/.rels", relationships([["officeDocument", "xl/workbook.xml"]])],
    [
      "xl/workbook.xml",
      '<workbook xmlns="' +
        main +
        '" xmlns:r="' +
        rel +
        '"><sheets>' +
        sheets
          .map(
            ([name], i) =>
              '<sheet name="' +
              esc(name) +
              '" sheetId="' +
              (i + 1) +
              '" r:id="rId' +
              (i + 1) +
              '"/>',
          )
          .join("") +
        "</sheets></workbook>",
    ],
    [
      "xl/_rels/workbook.xml.rels",
      relationships([...names.map((n) => ["worksheet", n]), ["styles", "styles.xml"]]),
    ],
    ["xl/styles.xml", styles],
    ...sheets.map(([, xml], i) => ["xl/" + names[i], xml]),
  ]);
}
