import { check } from "./core.js";

const statuses = {
  pending: "À payer",
  partial: "Partiel",
  paid: "Payé",
  suspended: "Suspendu",
  verify: "À vérifier",
  cancelled: "Annulé",
  incident: "Incident",
};
const transitLabels = {
  requested: "Demandé",
  pending: "En transit",
  received: "Reçu",
  cancelled: "Annulé",
  blocked: "Écart",
};
const cashActions = {
  requestMobile: "Collecte Mobile Money",
  collectTransfer: "Collecte",
  repayAdvance: "Remboursement",
  coverAdvance: "Couverture",
  refundTransfer: "Restitution",
  orderDeliver: "Remise",
  orderResolve: "Remise vérifiée",
  decideChange: "Correction",
};
const dateFormat = new Intl.DateTimeFormat("fr-FR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "UTC",
});
const date = (at) => dateFormat.format(Date.parse(at));
const validDate = (at) =>
  typeof at === "string" &&
  Number.isFinite(Date.parse(at)) &&
  new Date(at).toISOString().slice(0, 10) === at.slice(0, 10);
const rate = (value) => value.toLocaleString("fr-FR", { maximumFractionDigits: 8 });
const clean = (s) =>
  s
    .normalize("NFD")
    .replace(/\p{Mark}/gu, "")
    .trim()
    .toLowerCase();
const payable = (t) => t.status === "pending" || t.status === "partial";
const ref = (t) => (t.externalRef ? t.ref + " · " + t.externalRef : t.ref);
const total = (rows, value) =>
  rows.reduce((sum, row) => {
    const n = value(row);
    check(
      Number.isSafeInteger(n) && Number.isSafeInteger(sum + n),
      "Total hors limites. Vérifiez la sélection.",
      409,
    );
    return sum + n;
  }, 0);

function table(title, columns, rows, totals = [], note = "") {
  return { title, columns, rows, totals, note };
}

function period(filters, warnings) {
  const { from = "", to = "", desc = true } = filters;
  const within = (at) => {
    if (!validDate(at)) {
      warnings.add(
        "Certaines dates ne sont pas valides. Les lignes sans date vérifiable sont exclues des flux.",
      );
      return false;
    }
    return (!from || at.slice(0, 10) >= from) && (!to || at.slice(0, 10) <= to);
  };
  function select(rows) {
    return rows
      .filter((r) => within(r.at))
      .sort((a, b) => (Date.parse(a.at) - Date.parse(b.at)) * (desc ? -1 : 1));
  }
  return { from, to, within, select };
}

// Opening figures are stock, never income. Verify each account independently,
// in posting order (including two writes in the same millisecond), all the way
// to the recorded balance. A gap must not silently turn into a zero.
function ledger(s, currency, accounts, { from, to, within }, warnings) {
  const initial = currency === "FCFA" ? s.openingCash : s.openingGnf;
  const events = [];
  const audit = [...s.audit].reverse();
  const chains = new Map(accounts.map((a) => [a.id, []]));
  // Two missing opposite cash entries could still leave the final balance
  // unchanged. Cross-check the independent cash movement record as well.
  const movements = new Map();
  if (currency === "FCFA") {
    for (const m of s.movements) {
      if (!movements.has(m.cashId)) movements.set(m.cashId, []);
      movements.get(m.cashId).push(m);
    }
  }
  const invitations = new Map();
  for (const event of audit) {
    if (event.action === "invite") invitations.set(event.ref, event.at);
    for (const change of event.changes ?? []) {
      if (change.currency !== currency) continue;
      const chain = chains.get(change.account);
      if (chain)
        chain.push({
          at: event.at,
          action: event.action,
          before: change.before,
          after: change.after,
        });
    }
  }
  const balances = accounts.map(({ id, name, current }) => {
    const chain = chains.get(id);
    const atOpening = !!initial && Object.hasOwn(initial, id);
    const createdAt = atOpening ? s.openedAt : invitations.get(id);
    let balance = atOpening ? initial[id] : 0;
    let valid = validDate(createdAt) && Number.isSafeInteger(balance) && balance >= 0;
    if (atOpening) {
      const first = chain.shift();
      valid &&=
        first?.action === "Ouverture" &&
        first.at === createdAt &&
        first.before === 0 &&
        first.after === balance;
    }
    if (currency === "FCFA") {
      const details = movements.get(id) ?? [];
      valid &&=
        details.length === chain.length &&
        details.every(
          (m, i) =>
            m.at === chain[i].at &&
            m.before === chain[i].before &&
            m.after === chain[i].after &&
            m.amount === m.after - m.before,
        );
    }
    let previous = createdAt;
    let opening = balance,
      closing = balance;
    const inputs = [],
      outputs = [],
      verified = [];
    for (const row of chain) {
      const { at, action, before, after } = row;
      valid &&=
        action !== "Ouverture" &&
        validDate(at) &&
        Date.parse(at) >= Date.parse(previous) &&
        before === balance &&
        Number.isSafeInteger(after) &&
        after >= 0;
      if (!valid) break;
      balance = after;
      previous = at;
      if (from && at.slice(0, 10) < from) opening = after;
      if (!to || at.slice(0, 10) <= to) closing = after;
      if (within(at)) {
        const delta = after - before;
        (delta > 0 ? inputs : outputs).push(Math.abs(delta));
        verified.push({ id, name, at, action, delta, after });
      }
    }
    if (!valid || current !== balance) {
      warnings.add(
        "Historique incomplet ou incohérent. Les soldes et variations non justifiables sont indisponibles pour les comptes concernés.",
      );
      return [name, null, null, null, null];
    }
    for (const item of verified) events.push(item);
    const start = createdAt.slice(0, 10);
    if ((from && from < start) || (to && to < start)) {
      warnings.add(
        "La période précède l’ouverture d’au moins un compte. Aucune valeur antérieure à son ouverture ne peut être établie.",
      );
    }
    if (to && to < start) return [name, null, null, null, null];
    return [
      name,
      from && from < start ? null : opening,
      total(inputs, (n) => n),
      total(outputs, (n) => n),
      closing,
    ];
  });
  return { balances, events };
}

function summaryBalances(balances, label, currency) {
  if (!balances.length) return [];
  return [
    [1, "à l’ouverture"],
    [4, "à la clôture"],
  ].map(([column, bound]) => [
    label + " " + bound,
    balances.some((row) => row[column] == null) ? null : total(balances, (row) => row[column]),
    currency,
  ]);
}

function accountTable(title, currency, balances) {
  return table(
    title,
    [
      "Compte",
      "Ouverture " + currency,
      "Entrées " + currency,
      "Sorties " + currency,
      "Clôture " + currency,
    ],
    balances,
    [],
    "Le premier jour du compte, le montant initial vient de son ouverture. Les entrées et sorties excluent ce montant. Les soldes non vérifiables sont indiqués comme indisponibles.",
  );
}

function transferTable(transfers, label, topic, advances) {
  const totals = [
    ["Montant des transferts (FCFA)", total(transfers, (t) => t.total)],
    ["Déjà versé (FCFA)", total(transfers, (t) => t.paid)],
    ["À verser (FCFA)", total(transfers, (t) => (payable(t) ? t.total - t.paid : 0))],
  ];
  if (topic === "advanceList") {
    const ids = new Set(transfers.map((t) => t.id));
    totals.push([
      "Créance actuelle (GNF)",
      total(
        advances.filter((a) => ids.has(a.transferId)),
        (a) => a.due,
      ),
    ]);
  }
  const name =
    topic === "advanceList"
      ? "Transferts à crédit"
      : topic === "incidentList"
        ? "Transferts avec incident"
        : "Transferts";
  return table(
    name,
    [
      "Création UTC",
      "Référence",
      "Bénéficiaire",
      "Correspondant",
      "Initial FCFA",
      "Mode",
      "État actuel",
    ],
    transfers.map((t) => [
      date(t.at),
      ref(t),
      t.beneficiary,
      label(t.correspondentId),
      t.initial,
      t.advance ? "Avance" : "Comptant",
      statuses[t.status],
    ]),
    totals,
    "Sélection par date de création. Les états, montants corrigés et cumuls de ces dossiers sont ceux de l’édition.",
  );
}

function results(s, payments, changes, period, net) {
  const acquisitions = period.select([
    ...s.movements.filter((m) => m.acquisition),
    ...s.transits.filter((t) => t.acquisition).map((t) => ({ ...t, at: t.collectedAt ?? t.at })),
  ]);
  return [
    table(
      "Résultat de la période",
      ["Indicateur", "Montant GNF"],
      [
        ["Marge réalisée", net.margin],
        ["Dont marges négatives", total(payments, (p) => Math.min(p.margin, 0))],
        ["Régularisations", net.delta],
        ["Résultat enregistré", net.result],
      ],
      [],
      "Les régularisations comptent à leur propre date. Les marges prévisionnelles sont exclues. Les pertes sur incidents restent exprimées en FCFA dans le rapport des incidents.",
    ),
    table(
      "Marges réalisées",
      ["Date UTC", "Versement", "Montant FCFA", "Taux", "Coût unitaire", "Marge GNF"],
      payments.map((p) => [date(p.at), p.ref, p.amount, rate(p.rate), rate(p.cost), p.margin]),
    ),
    table(
      "Régularisations",
      ["Date UTC", "Référence", "Origine", "Coût avant", "Nouveau coût", "Variation GNF"],
      changes.map((a) => [
        date(a.at),
        a.ref,
        a.source ?? "Stock",
        rate(a.before),
        rate(a.cost),
        a.delta,
      ]),
    ),
    table(
      "Acquisitions",
      ["Date UTC", "Référence", "Achat FCFA", "Stock précédent FCFA", "Coût d’achat", "Coût moyen"],
      acquisitions.map((a) => [
        date(a.at),
        a.ref,
        a.amount,
        a.acquisition.stock,
        rate(a.acquisition.unitCost),
        rate(a.acquisition.cost),
      ]),
    ),
  ];
}

// Historical changes can contain notes, proofs or identity records. Emit
// controlled labels only. Name changes must not re-publish the previous name.
function decisionLabel(item) {
  const { label, refusedKind } = item;
  if (refusedKind) return "Demande refusée";
  if (
    ["Paiement suspendu", "Suspension levée", "Solde annulé", "Demande approuvée"].includes(label)
  )
    return label;
  if (label.startsWith("Montant corrigé · ")) return "Montant corrigé";
  if (label.includes(" → ")) return "Nom ou bénéficiaire modifié";
  return null;
}

function incidents(s, selected, byTransfer, period) {
  const cases = period.select(s.incidents.filter(selected));
  const refunds = period.select(s.refunds.filter(selected));
  const completed = period.select(s.receipts.filter((r) => r.kind === "refund" && selected(r)));
  const decisions = [];
  for (const t of byTransfer.values()) {
    for (const h of t.history ?? []) {
      const label = decisionLabel(h);
      if (label) decisions.push({ at: h.at, ref: t.ref, label });
    }
  }
  return [
    table(
      "Trop-versés",
      [
        "Ouverture UTC",
        "Référence",
        "Transfert",
        "Excédent FCFA",
        "Recouvré FCFA",
        "Perte FCFA",
        "Reste FCFA",
      ],
      cases.map((c) => [
        date(c.at),
        c.ref,
        byTransfer.get(c.transferId).ref,
        c.amount,
        c.recovered,
        c.loss,
        c.remaining,
      ]),
      [],
      "Incidents ouverts sur la période. Les recouvrements, pertes et reliquats sont les cumuls à l’édition.",
    ),
    table(
      "Décisions et suspensions",
      ["Date UTC", "Transfert", "Événement"],
      period.select(decisions).map((d) => [date(d.at), d.ref, d.label]),
    ),
    table(
      "Restitutions décidées",
      ["Date UTC", "Transfert", "Montant GNF", "État actuel"],
      refunds.map((r) => [
        date(r.at),
        byTransfer.get(r.transferId).ref,
        r.amount,
        r.paid ? "Restitué" : "À restituer",
      ]),
    ),
    table(
      "Restitutions effectuées",
      ["Date UTC", "Transfert", "Reçu", "Part entreprise GNF"],
      completed.map((r) => [date(r.at), byTransfer.get(r.transferId).ref, r.ref, r.amount]),
      [["Restitué (GNF)", total(completed, (r) => r.amount)]],
    ),
  ];
}

function orders(s, period, name, warnings) {
  const orders = period.select(s.orders);
  const cancelled = period.select(
    s.orders.filter((o) => o.cancelledAt).map((o) => ({ ...o, at: o.cancelledAt })),
  );
  const delivered = period.select(
    s.orders.flatMap((o) => o.deliveries.map((d) => ({ ...d, order: o }))),
  );
  const events = [];
  for (const t of s.transits) {
    events.push({
      t,
      at: t.at,
      label: t.opening ? "Reprise" : t.direction === "out" ? "Envoi" : "Demande",
      amount: t.requested ?? t.amount,
    });
    if (t.collectedAt) events.push({ t, at: t.collectedAt, label: "Collecte", amount: t.amount });
    if (t.receivedAt) events.push({ t, at: t.receivedAt, label: "Comptage", amount: t.counted });
    if (t.resolution?.confirmedAt)
      events.push({
        t,
        at: t.resolution.confirmedAt,
        label: "Écart résolu",
        amount: t.resolution.value ?? null,
      });
  }
  if (
    s.orders.some(
      (o) =>
        o.opening &&
        o.sent > total(o.deliveries, (d) => d.amount) &&
        (!period.from || period.from <= s.openedAt?.slice(0, 10)),
    )
  )
    warnings.add(
      "Les cumuls d’ordres repris sans date de remise ne sont pas inclus dans les remises de la période.",
    );
  return [
    table(
      "Ordres créés",
      ["Date UTC", "Ordre", "Correspondant", "Destinataire", "Devise", "Montant", "État actuel"],
      orders.map((o) => [
        date(o.at),
        o.ref,
        name(o.correspondentId),
        o.recipient,
        o.currency ?? "GNF",
        o.amount,
        o.cancelled ? "Annulé" : o.sent === o.amount ? "Remis" : o.sent ? "Partiel" : "À remettre",
      ]),
    ),
    table(
      "Remises sur ordre",
      ["Date UTC", "Ordre", "Correspondant", "Devise", "Montant"],
      delivered.map(({ at, order, amount }) => [
        date(at),
        order.ref,
        name(order.correspondentId),
        order.currency ?? "GNF",
        amount,
      ]),
      [
        [
          "Remis (GNF)",
          total(
            delivered.filter((d) => (d.order.currency ?? "GNF") === "GNF"),
            (d) => d.amount,
          ),
        ],
      ],
    ),
    table(
      "Ordres annulés",
      ["Date UTC", "Ordre", "Correspondant", "Devise", "Reliquat annulé"],
      cancelled.map((o) => [
        date(o.at),
        o.ref,
        name(o.correspondentId),
        o.currency ?? "GNF",
        o.amount - o.sent,
      ]),
    ),
    table(
      "Fonds en transit",
      ["Date UTC", "Référence", "Sens", "Événement", "Montant FCFA", "État actuel"],
      period
        .select(events)
        .map(({ at, t, label, amount }) => [
          date(at),
          t.ref,
          t.direction === "in" ? "Entrée" : "Sortie",
          label,
          amount,
          transitLabels[t.status],
        ]),
      [],
      "Un transfert de fonds peut connaître plusieurs étapes. Les montants de ces étapes ne s’additionnent pas.",
    ),
  ];
}

// An agreement and its settlement can be months apart. A collection is
// credited when collected, even if a later handover is still in transit.
function exchangeSettlements(s, period) {
  const agreements = new Map(s.exchanges.map((e) => [e.id, e.ref]));
  const events = [];
  for (const o of s.orders) {
    if (!o.exchangeId) continue;
    for (const d of o.deliveries)
      events.push({ at: d.at, ref: o.ref, id: o.exchangeId, delivered: d.amount });
  }
  for (const t of s.transits) {
    if (t.collectedAt && t.exchangeId)
      events.push({ at: t.collectedAt, ref: t.ref, id: t.exchangeId, received: t.amount });
  }
  const selection = period.select(events);
  return table(
    "Règlements de change",
    ["Date UTC", "Accord", "Opération", "Livré GNF", "Collecté FCFA"],
    selection.map((row) => [
      date(row.at),
      agreements.get(row.id) ?? "Accord inconnu",
      row.ref,
      row.delivered ?? 0,
      row.received ?? 0,
    ]),
    [
      ["Livraisons (GNF)", total(selection, (row) => row.delivered ?? 0)],
      ["Collectes (FCFA)", total(selection, (row) => row.received ?? 0)],
    ],
    "Mouvements datés, y compris ceux des accords antérieurs. La collecte est comptée une seule fois avant la réception éventuelle en caisse.",
  );
}

const journals = ["transactions", "advanceList", "incidentList"];
const byPartner = [...journals, "partners", "payments", "advances", "incidents"];
const topics = [...byPartner, "summary", "results", "cash", "orders", "exchange"];

// Input is the authorised company projection, never the holder’s private book.
export function companyReport(s, filters) {
  const { topic, partner = "", status = "", term = "", kind = "" } = filters;
  check(topics.includes(topic), "Rapport entreprise inconnu.");
  check(
    Array.isArray(s?.audit) && Array.isArray(s?.members) && !s.legacy,
    "Registre indisponible.",
    403,
  );
  const partners = s.members.filter(
    (m) => m.role === "correspondent" && (!partner || m.id === partner),
  );
  check(
    !partner || (byPartner.includes(topic) && partners.length === 1),
    "Correspondant indisponible.",
  );
  check(
    (!status || ["all", "due"].includes(status) || Object.hasOwn(statuses, status)) &&
      ["", "all", "advance", "cash"].includes(kind),
    "Filtre de transfert invalide.",
  );
  check(
    journals.includes(topic) ||
      (!term && (!status || status === "all") && (!kind || kind === "all")),
    "Filtre non applicable à ce rapport.",
  );
  const names = new Map(s.members.map((m) => [m.id, m.name]));
  const name = (id) =>
    id === "main" ? "Caisse principale" : (names.get(id) ?? "Compte non identifié");
  const byTransfer = new Map(
    s.transfers.filter((t) => !partner || t.correspondentId === partner).map((t) => [t.id, t]),
  );
  const selected = (row) => byTransfer.has(row.transferId);
  const warnings = new Set();
  const periodFilter = period(filters, warnings);
  const { select } = periodFilter;
  const transfers = select([...byTransfer.values()]);
  const sections = [];
  const indicators = [];
  const include = (key) => topic === "summary" || topic === key;
  if (journals.includes(topic)) {
    const ids = new Set(s.incidents.map((i) => i.transferId));
    const search = clean(term);
    // Match the existing journal (including authorised lookup by code), but
    // neither the search expression nor the code belongs in the document.
    const matching = transfers.filter(
      (t) =>
        (topic !== "advanceList" || t.advance) &&
        (topic !== "incidentList" || ids.has(t.id)) &&
        (status === "due" ? payable(t) : !status || status === "all" || status === t.status) &&
        (!kind || kind === "all" || t.advance === (kind === "advance")) &&
        clean([t.ref, t.externalRef, t.beneficiary, t.client, t.code].join(" ")).includes(search),
    );
    return {
      sections: [transferTable(matching, name, topic, s.advances)],
      warnings: [...warnings],
    };
  }

  const payments = select(s.payments.filter(selected));
  const changes = select(s.adjustments);
  const advances = select(s.advances.filter(selected));
  const margin = include("results") ? total(payments, (p) => p.margin) : 0;
  const delta = include("results") ? total(changes, (a) => a.delta) : 0;
  const result = total([margin, delta], (v) => v);
  if (topic === "summary") {
    indicators.push(
      ["Transferts créés", transfers.length, "dossiers"],
      ["Volume initial", total(transfers, (t) => t.initial), "FCFA"],
      ["Avances accordées", advances.length, "dossiers"],
      ["Versements effectués", total(payments, (p) => p.amount), "FCFA"],
      [
        "Restitutions effectuées",
        total(
          select(s.receipts.filter((r) => r.kind === "refund" && selected(r))),
          (r) => r.amount,
        ),
        "GNF",
      ],
      ["Marge réalisée", margin, "GNF"],
      ["Régularisations", delta, "GNF"],
      ["Résultat enregistré", result, "GNF"],
    );
    sections.push(transferTable(transfers, name, topic, s.advances));
  }
  if (include("payments")) {
    sections.push(
      table(
        "Versements effectués",
        [
          "Date UTC",
          "Versement",
          "Transfert",
          "Correspondant",
          "Caisse",
          "Montant FCFA",
          "Reste après FCFA",
        ],
        payments.map((p) => {
          const t = byTransfer.get(p.transferId);
          return [
            date(p.at),
            p.ref,
            t.ref,
            name(t.correspondentId),
            name(p.cashId),
            p.amount,
            p.remaining,
          ];
        }),
        [["Versé (FCFA)", total(payments, (p) => p.amount)]],
        "Chaque tranche figure à sa propre date. Les versements de reprise restent hors des mouvements de caisse.",
      ),
    );
    if (!filters.from || filters.from <= s.openedAt?.slice(0, 10)) {
      const prior = [...byTransfer.values()].filter((t) => t.previous);
      const dated = select(
        prior.flatMap((t) => (t.installments ?? []).map((i) => ({ ...i, transfer: t.ref }))),
      );
      if (dated.length)
        sections.push(
          table(
            "Versements repris",
            ["Date UTC", "Transfert", "Référence", "Montant FCFA", "Justification"],
            dated.map((i) => [
              date(i.at),
              i.transfer,
              i.reference,
              i.amount,
              i.verified || i.proof ? "Justifié" : "À vérifier",
            ]),
            [],
            "Ces montants ont déjà été intégrés aux soldes d’ouverture.",
          ),
        );
      if (prior.some((t) => !t.installments?.length))
        warnings.add(
          "Les cumuls antérieurs sans détail daté ne sont pas inclus dans les versements de la période.",
        );
    }
  }
  if (include("partners") || topic === "advances") {
    const accounts = partners.map((m) => ({ id: m.id, name: m.name, current: m.gnf }));
    const { balances, events } = ledger(s, "GNF", accounts, periodFilter, warnings);
    if (topic === "summary")
      indicators.push(...summaryBalances(balances, "Avoirs chez les correspondants", "GNF"));
    if (include("partners")) {
      const activity = new Map(
        partners.map((m) => [m.id, { name: m.name, transfers: [], payments: [] }]),
      );
      for (const t of transfers) activity.get(t.correspondentId)?.transfers.push(t);
      for (const p of payments)
        activity.get(byTransfer.get(p.transferId).correspondentId)?.payments.push(p);
      sections.push(
        table(
          "Activité des correspondants",
          ["Correspondant", "Créations", "Volume initial FCFA", "Versements FCFA"],
          [...activity.values()].map((row) => [
            row.name,
            row.transfers.length,
            total(row.transfers, (t) => t.initial),
            total(row.payments, (p) => p.amount),
          ]),
        ),
        accountTable("Avoirs détenus chez les correspondants", "GNF", balances),
        table(
          "Mouvements des avoirs",
          ["Date UTC", "Correspondant", "Opération", "Variation GNF", "Après GNF"],
          select(events).map((e) => [
            date(e.at),
            e.name,
            cashActions[e.action] ?? "Mouvement",
            e.delta,
            e.after,
          ]),
        ),
      );
    }
    if (include("advances")) {
      const movements = select(
        events.filter((e) => ["coverAdvance", "repayAdvance"].includes(e.action)),
      );
      sections.push(
        table(
          "Avances de la période",
          [
            "Création UTC",
            "Transfert",
            "Correspondant",
            "Client",
            "Initial FCFA",
            "Part due actuelle GNF",
            "État actuel",
          ],
          advances.map((a) => {
            const t = byTransfer.get(a.transferId);
            return [
              date(a.at),
              ref(t),
              name(t.correspondentId),
              t.client,
              t.initial,
              a.due,
              !a.due ? "Soldée" : a.unrecoverable ? "Impayé signalé" : "En cours",
            ];
          }),
          [],
          "Les créances actuelles sur les correspondants ne représentent pas la dette privée des clients en fin de période.",
        ),
        table(
          "Remboursements et couvertures",
          ["Date UTC", "Correspondant", "Opération", "Part entreprise GNF"],
          movements.map((m) => [date(m.at), m.name, cashActions[m.action], m.delta]),
          [],
          "Les remboursements affectés à plusieurs avances n’apparaissent qu’une fois pour la part créditée à l’entreprise.",
        ),
      );
    }
  }
  if (include("cash")) {
    const accounts = Object.entries(s.cash).map(([id, current]) => ({
      id,
      name: name(id),
      current,
    }));
    const { balances } = ledger(s, "FCFA", accounts, periodFilter, warnings);
    if (topic === "summary") indicators.push(...summaryBalances(balances, "Caisses", "FCFA"));
    const moves = select(s.movements);
    sections.push(
      accountTable("Soldes des caisses", "FCFA", balances),
      table(
        "Mouvements de caisse",
        [
          "Date UTC",
          "Caisse",
          "Référence",
          "Opération",
          "Avant FCFA",
          "Variation FCFA",
          "Après FCFA",
        ],
        moves.map((m) => [date(m.at), name(m.cashId), m.ref, m.kind, m.before, m.amount, m.after]),
        [
          ["Entrées (FCFA)", total(moves, (m) => Math.max(0, m.amount))],
          ["Sorties (FCFA)", total(moves, (m) => Math.max(0, -m.amount))],
        ],
      ),
    );
  }
  if (include("exchange")) {
    const buyers = new Map(s.buyers.map((b) => [b.id, b.name]));
    const agreements = select(s.exchanges);
    sections.push(
      table(
        "Change partenaire",
        [
          "Date UTC",
          "Référence",
          "Acheteur",
          "Accord GNF",
          "Accord FCFA",
          "Livré GNF",
          "Reçu FCFA",
        ],
        agreements.map((e) => [
          date(e.at),
          e.ref,
          buyers.get(e.buyerId) ?? "Acheteur inconnu",
          e.gnf,
          e.fcfa,
          e.delivered,
          e.received,
        ]),
        [
          ["Accords (GNF)", total(agreements, (e) => e.gnf)],
          ["Accords (FCFA)", total(agreements, (e) => e.fcfa)],
          ["Reste à livrer à l’édition (GNF)", total(agreements, (e) => e.gnf - e.delivered)],
          ["Reste à recevoir à l’édition (FCFA)", total(agreements, (e) => e.fcfa - e.received)],
        ],
        "Sélection par date d’accord. Les livraisons et réceptions sont des cumuls à l’édition.",
      ),
      exchangeSettlements(s, periodFilter),
    );
  }
  if (include("orders")) sections.push(...orders(s, periodFilter, name, warnings));
  if (include("results"))
    sections.push(...results(s, payments, changes, periodFilter, { margin, delta, result }));
  if (include("incidents")) sections.push(...incidents(s, selected, byTransfer, periodFilter));
  if (topic === "summary") {
    sections.unshift(
      table(
        "Synthèse",
        ["Indicateur", "Valeur", "Unité"],
        indicators,
        [],
        "Les transferts sont datés de leur création. Les paiements et régularisations sont comptés le jour de leur enregistrement.",
      ),
    );
  }
  return { sections, warnings: [...warnings] };
}
