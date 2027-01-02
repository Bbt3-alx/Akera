import { check } from "./core.js";

const status = {
  pending: "À payer",
  partial: "Partiel",
  paid: "Payé",
  suspended: "Suspendu",
  cancelled: "Annulé",
  verify: "À vérifier",
  incident: "Incident",
};
const operations = {
  cash: "Comptant",
  advance: "Avance",
  repayment: "Remboursement",
  refund: "Restitution",
  withdrawal: "Retrait",
  coverage: "Couverture",
  loss: "Perte couverte",
  recovery: "Recouvrement",
  order: "Remise",
  default: "Impayé signalé",
  name: "Nom corrigé",
};
const companyActions = {
  requestMobile: "Collecte Mobile Money",
  collectTransfer: "Collecte",
  repayAdvance: "Remboursement",
  coverAdvance: "Couverture",
  decideChange: "Correction",
  refundTransfer: "Restitution",
  orderDeliver: "Remise",
  orderResolve: "Remise vérifiée",
};
const day = (at) => at.slice(0, 10);
// An invalid day such as 29 February in a non-leap year can be normalised
// silently by Date.parse. Match the stored day to the parsed UTC day.
const validDate = (at) =>
  typeof at === "string" &&
  Number.isFinite(Date.parse(at)) &&
  day(new Date(at).toISOString()) === day(at);
const date = (at) => day(at).split("-").reverse().join("/") + " " + at.slice(11, 16);
const clean = (value) =>
  value
    .normalize("NFD")
    .replace(/\p{Mark}/gu, "")
    .trim()
    .toLocaleLowerCase("fr-FR");
const safe = (n) => Number.isSafeInteger(n) && n >= 0;
function sum(rows, value) {
  return rows.reduce((total, r) => {
    const amount = value(r);
    const next = total + amount;
    check(
      Number.isSafeInteger(amount) && Number.isSafeInteger(next),
      "Montant indisponible ou total trop élevé. Réduisez la période.",
      409,
    );
    return next;
  }, 0);
}
const ref = (t) => [t.ref, t.externalRef].filter(Boolean).join(" / ");
const remaining = (t) =>
  ["pending", "partial"].includes(t.status) ? Math.max(0, t.total - t.paid) : 0;

// Used inside the authenticated holder read transaction only. Never return this
// context as a workspace response or serialize raw records into a report.
export function holderContext(book, holder) {
  const local = (r) => r.correspondentId === holder.id;
  const ids = new Set(book.transfers.filter(local).map((t) => t.id));
  // The workspace projection omits currency. Settled and cancelled orders
  // imported at opening can be in FCFA, unlike new GNF orders.
  const orderCurrencies = new Map(
    book.orders.filter(local).map((o) => [o.id, o.currency ?? "GNF"]),
  );
  const receiptActors = new Map();
  for (const r of book.private.clientReceipts ?? []) {
    if (!ids.has(r.transferId)) continue;
    const author = book.private.localAuthors?.[r.id];
    if (author) receiptActors.set(r.id, { id: author.id, name: author.name });
  }
  const deliveryActors = new Map();
  for (const d of book.private.orderHistory ?? []) {
    if (d.amount && orderCurrencies.has(d.orderId) && d.delegateId)
      deliveryActors.set(d.id, d.delegateId);
  }
  const localEvents = (book.private.localEvents ?? []).filter((e) => ids.has(e.transferId));
  const ledger = [];
  let openedAt = book.openedAt;
  let openingHeld = book.openingGnf?.[holder.id],
    invitedLater = false;
  for (const event of [...book.audit].reverse()) {
    if (event.action === "invite" && event.ref === holder.id && openingHeld == null) {
      // Correspondents created after activation start with zero, unlike a takeover.
      openedAt = event.at;
      openingHeld = 0;
      invitedLater = true;
    }
    for (const c of event.changes ?? []) {
      if (c.currency !== "GNF" || c.account !== holder.id) continue;
      const { at, ref, action } = event;
      ledger.push({ at, ref, action, before: c.before, after: c.after });
    }
  }
  return {
    openedAt,
    openingHeld,
    invitedLater,
    orderCurrencies,
    ledger,
    receiptActors,
    deliveryActors,
    localEvents,
  };
}

// Verify the entire chain, including its tie-out to today's balance. In
// particular, a gap outside the selected interval cannot silently become zero.
function companyBalances(s, filters, warnings) {
  const rows = s.ledger ?? [];
  const { openedAt, openingHeld } = s;
  let last = openedAt;
  let n = openingHeld;
  const first = rows[0];
  const opening = !s.invitedLater;
  const valid =
    validDate(openedAt) &&
    safe(n) &&
    (opening
      ? first?.action === "Ouverture" &&
        first.at === openedAt &&
        first.before === 0 &&
        first.after === n
      : n === 0) &&
    rows.slice(opening ? 1 : 0).every((row) => {
      if (
        !validDate(row.at) ||
        row.at < last ||
        row.before !== n ||
        !safe(row.after) ||
        row.action === "Ouverture"
      )
        return false;
      last = row.at;
      n = row.after;
      return true;
    }) &&
    n === s.held;
  if (!valid) {
    warnings.push(
      "Avoir entreprise non reconstituable. L’ouverture ou la continuité du journal GNF n’est pas vérifiable.",
    );
    return [null, null];
  }
  const { from, to } = filters;
  if ((from && from < day(openedAt)) || (to && to < day(openedAt))) {
    warnings.push(
      "Les soldes antérieurs à l’ouverture du registre le " +
        date(openedAt) +
        " UTC sont indisponibles.",
    );
  }
  let start = from && from < day(openedAt) ? null : openingHeld;
  let end = to && to < day(openedAt) ? null : openingHeld;
  for (const row of rows) {
    if (from && day(row.at) < from) start = row.after;
    if (!to || day(row.at) <= to) end = row.after;
  }
  return [start, end];
}

// Count actual changes in physical cash exactly once. A recovery changes the
// split of existing funds. Coverage only adds the cash contribution. Corrections
// and opening transfers may lack a dated private counter-entry.
function cashChanges(receipts, movements, deliveries) {
  return [
    ...receipts
      .filter((r) => r.kind !== "advance")
      .map((r) => ({
        at: r.at,
        kind: r.kind,
        ref: r.ref,
        delta: r.kind === "refund" ? -r.amount : r.amount,
      })),
    ...deliveries.map((d) => ({ at: d.at, kind: "order", ref: d.ref, delta: -d.amount })),
    ...movements
      .filter((m) => m.contribution || m.kind === "withdrawal")
      .map((m) => ({
        at: m.at,
        ref: m.ref,
        kind: m.kind,
        delta: m.kind === "withdrawal" ? -m.amount : m.contribution,
      })),
  ];
}

const missing = [null, null];
function replay(openedAt, filters, initial, expected, events) {
  if (!validDate(openedAt) || !safe(initial) || events.some(([at]) => !validDate(at)))
    return missing;
  let start = initial,
    end = initial,
    current = initial;
  for (const [at, delta] of events.sort((a, b) => a[0].localeCompare(b[0]))) {
    if (at < openedAt || !Number.isSafeInteger(delta)) return missing;
    current += delta;
    if (!safe(current)) return missing;
    if (filters.from && day(at) < filters.from) start = current;
    if (!filters.to || day(at) <= filters.to) end = current;
  }
  if (current !== expected) return missing;
  return [
    filters.from && filters.from < day(openedAt) ? null : start,
    filters.to && filters.to < day(openedAt) ? null : end,
  ];
}

function privateBalances(s, filters, held, changes, warnings) {
  const { receipts, privateTerms, physical, incomplete, debt } = s.finance;
  const origins = new Map(
    receipts.filter((r) => ["cash", "advance"].includes(r.kind)).map((r) => [r.transferId, r]),
  );
  const complete =
    !incomplete &&
    s.transfers.every((t) => {
      const initial = origins.get(t.id);
      return (
        initial &&
        initial.at === t.at &&
        initial.kind === (t.advance ? "advance" : "cash") &&
        privateTerms[t.id] &&
        !t.externalRef &&
        !t.legacyId &&
        !(t.history ?? []).some((h) => h.label.startsWith("Montant corrigé"))
      );
    });
  const cash =
    !complete || held[1] == null
      ? missing
      : replay(
          s.openedAt,
          filters,
          s.openingHeld,
          physical,
          changes.map((m) => [m.at, m.delta]),
        );
  const reserve = cash.map((v, i) => (v == null || v < held[i] ? null : v - held[i]));
  const debts =
    !complete || s.transfers.some((t) => t.advance && t.status === "cancelled")
      ? missing
      : replay(
          s.openedAt,
          filters,
          0,
          debt,
          receipts.flatMap((r) =>
            r.kind === "advance"
              ? [[r.at, r.gross]]
              : r.kind === "repayment"
                ? [[r.at, -r.amount]]
                : [],
          ),
        );
  if ([cash, reserve, debts].some((pair) => pair.includes(null))) {
    warnings.push(
      "Certains soldes privés ne sont pas vérifiables sur la période. Les données manquantes ne sont pas estimées.",
    );
  }
  return [
    ["Part privée en caisse", ...reserve],
    ["Espèces présentes", ...cash],
    ["Créances clients", ...debts],
  ];
}

function teamSections(s, transfers, receipts, deliveries, select, add) {
  const entries = [];
  for (const r of receipts) {
    const author = s.receiptActors?.get(r.id);
    entries.push({
      at: r.at,
      id: author?.id,
      name: author?.name ?? s.name,
      ref: r.ref,
      kind: r.kind,
      amount: r.kind === "advance" ? r.gross : r.amount,
    });
  }
  for (const d of deliveries) {
    entries.push({ ...d, id: s.deliveryActors?.get(d.id), name: d.actor, kind: "order" });
  }
  for (const e of select(s.localEvents ?? [])) {
    const t = transfers.get(e.transferId);
    if (t)
      entries.push({
        at: e.at,
        id: e.author.id,
        name: e.author.name,
        ref: t.ref,
        kind: e.kind,
        amount: null,
      });
  }
  // Keep homonyms distinct by their original delegation, including suspended accounts.
  const groups = new Map();
  for (const e of select(entries)) {
    const key = e.id ?? null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const authors = new Map(
    [...groups].map(([key, rows], i) => [
      key,
      rows[0].name + (key == null ? " (titulaire)" : " · " + (i + 1)),
    ]),
  );
  add(
    "Activité par opérateur",
    ["Opérateur", "Opérations", "Encaissé (GNF)", "Avancé (GNF)", "Restitué (GNF)", "Remis (GNF)"],
    [...groups].map(([key, rows]) => [
      authors.get(key),
      rows.length,
      ...[["cash", "repayment"], ["advance"], ["refund"], ["order"]].map((kinds) =>
        sum(
          rows.filter((r) => kinds.includes(r.kind)),
          (r) => r.amount,
        ),
      ),
    ]),
  );
  add(
    "Détail de l’équipe",
    ["Date UTC", "Opérateur", "Opération", "Référence", "Montant (GNF)"],
    select(entries).map((e) => [
      date(e.at),
      authors.get(e.id ?? null),
      operations[e.kind],
      e.ref,
      e.amount,
    ]),
    "L’octroi d’une avance ne constitue pas un encaissement. Les changements de nom et signalements n’ont pas de montant.",
  );
}

function clientSections(s, filters, receipts, transfers, byId, add, warnings) {
  const { partner: clientId } = filters;
  const { clients, privateTerms } = s.finance;
  const client = clients.find((c) => c.id === clientId);
  check(!clientId || client, "Client introuvable dans cet établissement.", 404);
  const labels = new Map(clients.map((c, i) => [c.id, c.name + " · " + (i + 1)]));
  const grouped = new Map();
  const key = (id) => privateTerms[id]?.clientId;
  const events = new Map();
  const origins = new Map();
  const unavailable = new Set();
  const prior = new Set();
  for (const r of s.finance.receipts) {
    const id = key(r.transferId);
    if (!id || (clientId && id !== clientId) || !["advance", "repayment"].includes(r.kind))
      continue;
    if (r.kind === "advance") origins.set(r.transferId, r);
    if (!events.has(id)) events.set(id, []);
    events.get(id).push([r.at, r.kind === "advance" ? r.gross : -r.amount]);
  }
  for (const t of s.transfers) {
    const id = key(t.id);
    if (!id || !t.advance) continue;
    if (!clientId && filters.from && validDate(t.at) && day(t.at) < filters.from) prior.add(id);
    if (
      privateTerms[t.id].incomplete ||
      origins.get(t.id)?.at !== t.at ||
      t.status === "cancelled" ||
      (t.history ?? []).some((h) => h.label.startsWith("Montant corrigé"))
    ) {
      unavailable.add(id);
    }
  }
  if (clientId) grouped.set(clientId, []);
  for (const t of transfers) {
    const id = key(t.id);
    if (id && (!clientId || id === clientId)) grouped.set(id, []);
  }
  const details = [];
  for (const r of receipts) {
    const id = key(r.transferId);
    if (clientId && id !== clientId) continue;
    if (id && !grouped.has(id)) grouped.set(id, []);
    if (id) grouped.get(id).push(r);
    const name = labels.get(id) ?? r.client + " (sans fiche)";
    details.push([
      date(r.at),
      name,
      operations[r.kind],
      r.ref,
      ref(byId.get(r.transferId)),
      r.kind === "advance" ? r.gross : r.amount,
    ]);
  }
  const index = new Map(clients.map((c) => [c.id, c]));
  // No transaction this month does not mean the client has cleared a debt.
  // Only drop inactive clients when their opening debt is verifiably zero.
  const balances = new Map();
  for (const id of new Set([...grouped.keys(), ...prior])) {
    const c = index.get(id);
    const pair =
      !c || c.unresolved?.length || unavailable.has(id)
        ? missing
        : replay(s.openedAt, filters, 0, c.debt, events.get(id) ?? []);
    if (!grouped.has(id) && pair[0] !== 0) grouped.set(id, []);
    balances.set(id, pair);
  }
  let partial = false;
  add(
    "Activité des clients",
    [
      "Client",
      "Dette initiale (GNF)",
      "Avances (GNF)",
      "Remboursé (GNF)",
      "Dette finale (GNF)",
      "Comptant (GNF)",
      "Restitué (GNF)",
    ],
    [...grouped].map(([id, rows]) => {
      const [start, end] = balances.get(id);
      if (start == null || end == null) partial = true;
      const amount = (kind) =>
        sum(
          rows.filter((r) => r.kind === kind),
          (r) => (kind === "advance" ? r.gross : r.amount),
        );
      return [
        labels.get(id) ?? "Fiche indisponible",
        start,
        amount("advance"),
        amount("repayment"),
        end,
        amount("cash"),
        amount("refund"),
      ];
    }),
    "Dettes à l’ouverture et à la clôture de la période. Les opérations sans fiche ne sont pas regroupées par nom.",
  );
  if (partial)
    warnings.push(
      "L’historique ne permet pas de justifier toutes les dettes clients aux dates sélectionnées.",
    );
  add(
    "Journal des clients",
    ["Date UTC", "Client", "Opération", "Justificatif", "Transfert source", "Montant (GNF)"],
    details,
  );
}

// The shared statement is a separate allow-list. No local authors, private
// balances, customer records or derived summaries are queried for that audience.
export function holderReport(s, filters) {
  const { audience, topic, from, to, partner, desc = true } = filters;
  const shared = audience === "shared";
  const common = ["summary", "transactions", "advances", "cash", "orders"];
  const personal = ["clients", "profits", "team"];
  check(shared || audience === "private", "Type de relevé invalide.");
  check(
    common.includes(topic) || (!shared && personal.includes(topic)),
    "Rapport indisponible pour cette audience.",
    403,
  );
  const cleanFilter = (v) => (v && v !== "all" ? v : "");
  const mode = cleanFilter(filters.kind),
    state = cleanFilter(filters.status);
  const query = clean(filters.term ?? "");
  check(
    (!partner || topic === "clients") &&
      (topic === "transactions" || (!query && !mode && !state)) &&
      (!mode || ["advance", "cash"].includes(mode)) &&
      (!state || Object.hasOwn(status, state)),
    "Filtres incompatibles avec ce rapport.",
  );
  const full = topic === "summary";
  const showing = (key) => full || topic === key;
  const warnings = [];
  const invalidDate =
    "Certaines dates ne sont pas valides. Les lignes sans date vérifiable sont exclues des flux.";
  const select = (rows) =>
    rows
      .filter((r) => {
        if (!validDate(r.at)) {
          if (!warnings.includes(invalidDate)) warnings.push(invalidDate);
          return false;
        }
        return (!from || day(r.at) >= from) && (!to || day(r.at) <= to);
      })
      .sort((a, b) => a.at.localeCompare(b.at) * (desc ? -1 : 1));
  const sections = [];
  const add = (title, columns, rows, note = "", totals = []) =>
    sections.push({ title, columns, rows, note, totals });
  const byId = new Map(s.transfers.map((t) => [t.id, t]));
  const transfers = select(s.transfers).filter((t) => {
    if ((state && t.status !== state) || (mode && !!t.advance !== (mode === "advance")))
      return false;
    if (!query) return true;
    const values = [t.ref, t.externalRef];
    if (!shared) values.push(t.beneficiary, t.client);
    return clean(values.join(" ")).includes(query);
  });
  const payments = select(s.payments);
  const currency = (o) => s.orderCurrencies?.get(o.id) ?? o.currency ?? "GNF";
  const allDeliveries = s.orders
    .filter((o) => currency(o) === "GNF")
    .flatMap((o) => o.deliveries.map((d) => ({ ...d, ref: o.ref, recipient: o.recipient })));
  const deliveries = select(allDeliveries);
  const receipts = shared ? [] : select(s.finance.receipts);
  const movements = shared ? [] : select(s.finance.movements);
  const collected = () =>
    sum(
      receipts.filter((r) => ["cash", "repayment"].includes(r.kind)),
      (r) => r.amount,
    );
  const returned = () =>
    sum(
      receipts.filter((r) => r.kind === "refund"),
      (r) => r.amount,
    );
  const delivered = () => sum(deliveries, (d) => d.amount);
  const paid = () => sum(payments, (p) => p.amount);
  const total = () => sum(transfers, (t) => t.total);
  const held =
    showing("cash") || (shared && showing("advances"))
      ? companyBalances(s, filters, warnings)
      : null;
  const journal = held?.[1] == null ? [] : select(s.ledger.filter((e) => e.action !== "Ouverture"));
  const delta = (entry) => entry.after - entry.before;
  const variation = held?.[1] == null ? null : sum(journal, delta);

  if (!shared && s.finance.incomplete && topic !== "orders") {
    warnings.push(
      "Certaines fiches privées sont incomplètes. Les totaux privés connus sont provisoires.",
    );
  }
  if (full) {
    const kpis = [
      ["Transferts créés, avances comprises", transfers.length, "opérations"],
      ["Dont avances", transfers.filter((t) => t.advance).length, "opérations"],
      ["Montant actuel des transferts créés", total(), "FCFA"],
      ["Versements effectués sur la période", paid(), "FCFA"],
      ["Remises effectuées sur ordre", delivered(), "GNF"],
      ["Variation de l’avoir entreprise", variation, "GNF"],
    ];
    if (!shared)
      kpis.push(
        ["Encaissé auprès des clients", collected(), "GNF"],
        ["Restitué aux clients", returned(), "GNF"],
        [
          "Retraits de bénéfices",
          sum(
            movements.filter((m) => m.kind === "withdrawal"),
            (m) => m.amount,
          ),
          "GNF",
        ],
      );
    add(
      "Synthèse de la période",
      ["Indicateur", "Valeur", "Unité"],
      kpis,
      "Chaque mouvement est compté à sa date effective. Les versements peuvent concerner des transferts antérieurs.",
    );
  }
  if (showing("cash")) {
    const balances = [["Avoir entreprise", ...held]];
    const changes = shared
      ? []
      : cashChanges(s.finance.receipts, s.finance.movements, allDeliveries);
    if (!shared) balances.push(...privateBalances(s, filters, held, changes, warnings));
    add(
      "Soldes de la période",
      ["Compte", "Ouverture (GNF)", "Clôture (GNF)"],
      balances,
      "Solde avant le premier mouvement et après le dernier mouvement de la période. L’apport initial est hors flux. Une valeur absente est non vérifiable.",
    );
    const refs = new Set([...s.transfers, ...s.orders].map((r) => r.ref));
    for (const r of s.refunds) if (r.receipt) refs.add(r.receipt);
    add(
      "Avoir de l’entreprise",
      ["Date UTC", "Opération", "Référence", "Variation (GNF)", "Solde (GNF)"],
      journal.map((e) => [
        date(e.at),
        companyActions[e.action] ?? "Mouvement",
        refs.has(e.ref) ? e.ref : "—",
        delta(e),
        e.after,
      ]),
      "Seuls les mouvements de la part entreprise figurent dans ce journal.",
      [["Variation (GNF)", variation ?? "Indisponible"]],
    );
    if (!shared) {
      add(
        "Mouvements d’espèces",
        ["Date UTC", "Mouvement", "Référence", "Entrée (GNF)", "Sortie (GNF)"],
        select(changes).map((e) => [
          date(e.at),
          operations[e.kind],
          e.ref,
          Math.max(0, e.delta),
          Math.max(0, -e.delta),
        ]),
        "Seul l’apport en espèces d’une couverture augmente la caisse.",
        [
          ["Encaissements clients (GNF)", collected()],
          ["Restitutions (GNF)", returned()],
        ],
      );
    }
  }

  if (showing("transactions")) {
    add(
      "Transferts créés",
      [
        "Date UTC",
        "Référence",
        shared ? "Mode" : "Client / bénéficiaire",
        "État",
        "Total (FCFA)",
        "Versé (FCFA)",
        "À verser (FCFA)",
      ],
      transfers.map((t) => [
        date(t.at),
        ref(t),
        shared
          ? operations[t.advance ? "advance" : "cash"]
          : [t.client, t.beneficiary, t.advance ? "Avance" : "Comptant"].join(" / "),
        status[t.status],
        t.total,
        t.paid,
        remaining(t),
      ]),
      "Sélection par date de création. Montants, états et cumuls à la génération, versements antérieurs repris compris.",
      [
        ["Montant des transferts (FCFA)", total()],
        ["Déjà versé (FCFA)", sum(transfers, (t) => t.paid)],
        ["À verser (FCFA)", sum(transfers, remaining)],
      ],
    );
  }
  if (full) {
    add(
      "Versements aux bénéficiaires",
      ["Date UTC", "Versement", "Transfert", "Montant (FCFA)"],
      payments.map((p) => [date(p.at), p.ref, ref(byId.get(p.transferId)), p.amount]),
      "Versements enregistrés à leur date effective. Les cumuls de reprise ne constituent pas des versements sur la période.",
      [["Versé sur la période (FCFA)", paid()]],
    );
  }
  if (showing("advances")) {
    const advances = new Map(s.advances.map((a) => [a.transferId, a]));
    const rows = transfers.filter((t) => t.advance);
    add(
      "Avances accordées",
      [
        "Date UTC",
        "Transfert",
        "État",
        "Total (FCFA)",
        "Dû à l’entreprise (GNF)",
        ...(shared ? [] : ["Client", "Dette client (GNF)"]),
      ],
      rows.map((t) => {
        const a = advances.get(t.id);
        return [
          date(t.at),
          ref(t),
          a?.unrecoverable && a.due > 0 ? "Impayé signalé" : status[t.status],
          t.total,
          a?.due ?? null,
          ...(shared ? [] : [t.client, s.finance.privateTerms[t.id]?.debt ?? null]),
        ];
      }),
      "Avances créées sur la période. Le reliquat est celui du jour de génération.",
    );
    if (shared) {
      const events = journal.filter((e) => ["repayAdvance", "coverAdvance"].includes(e.action));
      const refs = new Set(s.transfers.map((t) => t.ref));
      add(
        "Règlements des créances",
        ["Date UTC", "Mouvement", "Transfert source", "Crédit entreprise (GNF)"],
        events.map((e) => [
          date(e.at),
          companyActions[e.action],
          refs.has(e.ref) ? e.ref : "—",
          delta(e),
        ]),
        "Seule la part effectivement créditée à l’entreprise apparaît. Une opération peut être répartie sur plusieurs avances.",
        [["Crédit entreprise (GNF)", variation == null ? "Indisponible" : sum(events, delta)]],
      );
    } else {
      const repayments = receipts.filter((r) => r.kind === "repayment");
      add(
        "Remboursements des clients",
        ["Date UTC", "Reçu", "Client", "Transfert imputé", "Imputé (GNF)", "Reste après (GNF)"],
        repayments.flatMap((r) =>
          r.allocations.map((a) => [
            date(r.at),
            r.ref,
            r.client,
            ref(byId.get(a.transferId)),
            a.amount,
            a.balance,
          ]),
        ),
        "Une ligne par imputation. Le total des encaissements compte chaque reçu une seule fois.",
        [["Remboursé (GNF)", sum(repayments, (r) => r.amount)]],
      );
    }
  }
  if (showing("orders")) {
    add(
      "Ordres émis",
      ["Date UTC", "Ordre / destinataire", "État", "Devise", "Ordonné", "Remis", "Reste"],
      select(s.orders).map((o) => [
        date(o.at),
        o.ref + " / " + o.recipient,
        o.cancelled ? "Annulé" : o.sent === o.amount ? "Soldé" : o.sent ? "Partiel" : "À remettre",
        currency(o),
        o.amount,
        o.sent,
        o.cancelled ? 0 : o.amount - o.sent,
      ]),
      "Ordres de la période avec leurs cumuls actuels, y compris les montants repris à l’ouverture.",
    );
    add(
      "Remises effectuées",
      ["Date UTC", "Ordre", "Destinataire", ...(shared ? [] : ["Opérateur"]), "Montant (GNF)"],
      deliveries.map((d) => [
        date(d.at),
        d.ref,
        d.recipient,
        ...(shared ? [] : [d.actor]),
        d.amount,
      ]),
      "Remises en GNF à leur date de livraison, même sur les ordres antérieurs. Les cumuls repris sans date de remise sont exclus.",
      [["Remis (GNF)", delivered()]],
    );
  }
  if (!shared) {
    if (showing("clients")) clientSections(s, filters, receipts, transfers, byId, add, warnings);
    if (showing("profits")) {
      add(
        "Bénéfices des transferts créés",
        [
          "Date UTC",
          "Transfert",
          "Acquis (GNF)",
          "En attente (GNF)",
          "Disponible (GNF)",
          "Retiré (GNF)",
          "Affecté (GNF)",
        ],
        transfers.map((t) => {
          const row = s.finance.privateTerms[t.id];
          return [
            date(t.at),
            ref(t),
            ...["earned", "pending", "available", "withdrawn", "allocated"].map((k) =>
              !row || row.incomplete ? null : row[k],
            ),
          ];
        }),
        "Situation à la génération des transferts de la période. Les marges disponibles à une date passée ne sont pas historisées.",
      );
      add(
        "Mouvements privés",
        [
          "Date UTC",
          "Référence",
          "Opération",
          "Transfert",
          "Montant (GNF)",
          "Bénéfice utilisé (GNF)",
          "Apport (GNF)",
        ],
        movements.map((m) => [
          date(m.at),
          m.ref,
          operations[m.kind],
          m.transferId ? ref(byId.get(m.transferId)) : "—",
          m.amount,
          m.profit,
          m.contribution,
        ]),
        "Un recouvrement est déjà inclus dans le mouvement d’origine. Une couverture par bénéfice ne constitue pas un nouvel apport.",
        [
          [
            "Retraits (GNF)",
            sum(
              movements.filter((m) => m.kind === "withdrawal"),
              (m) => m.amount,
            ),
          ],
          [
            "Bénéfices affectés (GNF)",
            sum(
              movements.filter((m) => m.kind === "coverage"),
              (m) => m.profit,
            ),
          ],
        ],
      );
    }
    if (showing("team")) teamSections(s, byId, receipts, deliveries, select, add);
  }
  return { sections, warnings };
}
