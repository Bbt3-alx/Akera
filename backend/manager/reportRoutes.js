import { getWorkspace, counterWorkspace } from "./commands.js";
import { check } from "./core.js";
import { companyReport } from "./companyReport.js";
import { holderReport, holderContext } from "./holderReport.js";
import { printable, delimited } from "./reportFiles.js";
import { workbook } from "./reportWorkbook.js";

const common = {
  summary: "Synthèse générale",
  transactions: "Transactions",
  advances: "Avances et créances",
  cash: "Mouvements de caisse",
  orders: "Ordres de retrait",
};
const titles = {
  company: {
    ...common,
    orders: "Ordres et fonds en transit",
    payments: "Versements effectués",
    partners: "Correspondants",
    exchange: "Change partenaire",
    results: "Résultats financiers",
    incidents: "Incidents",
    incidentList: "Transferts avec incident",
    advanceList: "Transferts à crédit",
  },
  private: {
    ...common,
    clients: "Relevé clients",
    profits: "Bénéfices",
    team: "Activité des collaborateurs",
  },
  shared: common,
};
const byPartner = [
  "transactions",
  "payments",
  "partners",
  "advances",
  "incidents",
  "advanceList",
  "incidentList",
];
const states = {
  pending: "À payer",
  partial: "Partiel",
  paid: "Payé",
  suspended: "Suspendu",
  verify: "À vérifier",
  cancelled: "Annulé",
  incident: "Incident",
  due: "À verser",
};
const date = (d) => d.split("-").reverse().join("/");
const formats = {
  pdf: "application/pdf",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  preview: "application/json",
};
const validDay = (d) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d;

export function makeReport(state, body, holder) {
  const {
    audience,
    topic,
    revision,
    privateRevision,
    memberId,
    from = "",
    to = "",
    term = "",
    kind = "",
    status = "",
    partner = "",
    desc = true,
  } = body ?? {};
  check(
    holder ? ["private", "shared"].includes(audience) : audience === "company",
    "Périmètre interdit.",
    403,
  );
  check(
    typeof topic === "string" && Object.hasOwn(titles[audience], topic),
    "Rapport indisponible.",
    403,
  );
  check(!holder || state.memberId === memberId, "Établissement indisponible.", 403);
  check(
    Number.isSafeInteger(revision) &&
      revision === state.revision &&
      (!holder ||
        (Number.isSafeInteger(privateRevision) && state.privateRevision === privateRevision)),
    "Le registre a changé. Actualisez le rapport.",
    409,
  );
  check(
    [from, to, term, kind, status, partner].every(
      (v) => typeof v === "string" && v.length <= 500,
    ) && typeof desc === "boolean",
    "Filtres invalides.",
  );
  const issued = new Date().toISOString();
  check(
    (!from && !to) || (validDay(from) && validDay(to) && from <= to && to <= issued.slice(0, 10)),
    "Vérifiez les dates du rapport.",
  );
  const journal = ["transactions", "advanceList", "incidentList"].includes(topic);
  check(
    journal
      ? ["", "all", "advance", "cash"].includes(kind) &&
          (["", "all"].includes(status) || Object.hasOwn(states, status)) &&
          (!holder || status !== "due")
      : !kind && !status && !term,
    "Filtre incompatible avec ce rapport.",
  );
  let name = "";
  if (partner) {
    if (holder && topic === "clients")
      name = state.finance.clients.find((c) => c.id === partner)?.name;
    if (!holder && byPartner.includes(topic))
      name = state.members.find((m) => m.role === "correspondent" && m.id === partner)?.name;
    check(name, "Sélection indisponible.", 403);
  }
  const filters = { topic, audience, from, to, term, kind, status, partner, desc };
  const data = holder ? holderReport(state, filters) : companyReport(state, filters);
  const label = holder
    ? (audience === "private" ? "Privé · " : "Relevé entreprise · ") + state.name
    : "Gestionnaire";
  // Search strings may include personal data or a reference intended for local use.
  const scope = [
    label,
    name,
    states[status],
    kind === "cash" ? "Comptant" : kind === "advance" ? "Avance" : "",
    term.trim() ? "Recherche appliquée" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    title: titles[audience][topic],
    company: state.companyName,
    scope,
    period: from ? date(from) + " – " + date(to) + " (UTC)" : "Toute la période (UTC)",
    issued: date(issued.slice(0, 10)) + " à " + issued.slice(11, 16) + " UTC",
    summary: topic === "summary",
    sections: data.sections,
    warnings: [...new Set(data.warnings)],
  };
}

export async function sendReport(req, res, holder) {
  const { companyId, format } = req.params;
  res.set("Cache-Control", "private, no-store");
  check(req.context.role === (holder ? "partner" : "manager"), "Accès refusé.", 403);
  check(Object.hasOwn(formats, format), "Format inconnu.", 404);
  const s = holder
    ? await counterWorkspace(companyId, req.user.id, null, null, holderContext)
    : await getWorkspace(companyId, req.user.id, true);
  const report = makeReport(s, req.body, holder);
  if (format === "preview") return res.json(report);
  const name = "akera-" + req.body.audience + "-" + req.body.topic + "." + format;
  const file =
    format === "pdf"
      ? await printable(report, s.logo)
      : format === "csv"
        ? delimited(report)
        : workbook(report);
  res.set(
    "Content-Disposition",
    (format === "pdf" ? "inline" : "attachment") + '; filename="' + name + '"',
  );
  res.type(formats[format]).send(file);
}
