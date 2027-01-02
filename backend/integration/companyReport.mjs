import assert from "node:assert/strict";
import test from "node:test";
import { blankState } from "../manager/core.js";
import { companyReport } from "../manager/companyReport.js";

const openedAt = "2026-12-20T12:00:00.000Z";
const before = "2026-12-31T23:59:59.999Z";
const first = "2027-01-01T00:00:00.000Z";
const last = "2027-01-31T23:59:59.999Z";
const after = "2027-02-01T00:00:00.000Z";
const month = { from: "2027-01-01", to: "2027-01-31" };
const section = (report, title) => {
  const found = report.sections.find((item) => item.title === title);
  assert.ok(found, title);
  return found;
};
const report = (s, topic, other = {}) => companyReport(s, { topic, ...month, ...other });
const change = (account, before, after) => ({
  account,
  before,
  after,
  currency: account === "main" ? "FCFA" : "GNF",
});
const event = (at, action, ...changes) => ({ at, action, changes });

function fixture() {
  const t = {
    id: "tx",
    at: before,
    ref: "TR-ancien",
    externalRef: "REG-A",
    client: "Fatou",
    beneficiary: "Aminata",
    correspondentId: "a",
    initial: 1000,
    total: 1000,
    paid: 650,
    status: "partial",
    advance: true,
    code: "CONFIDENTIEL",
    history: [],
  };
  const p = {
    transferId: t.id,
    cashId: "main",
    rate: 16.5,
    cost: 16.4,
    documentNumber: "CONFIDENTIEL",
  };
  return {
    ...blankState(),
    openedAt,
    private: { terms: { tx: { rate: "CONFIDENTIEL" } } },
    members: [
      {
        id: "a",
        name: "Boutique A",
        role: "correspondent",
        gnf: 7000,
        invitationCode: "CONFIDENTIEL",
      },
      { id: "b", name: "Boutique B", role: "correspondent", gnf: 9000 },
    ],
    openingCash: { main: 5000 },
    cash: { main: 4450 },
    openingGnf: { a: 2500, b: 9000 },
    audit: [
      event(after, "payTransfer", change("main", 4700, 4450)),
      event(last, "payTransfer", change("main", 4800, 4700)),
      event(last, "coverAdvance", change("a", 6000, 7000)),
      event(first, "repayAdvance", change("a", 3000, 6000)),
      event(first, "payTransfer", change("main", 5000, 4800)),
      event(before, "collectTransfer", change("a", 2500, 3000)),
      event(
        openedAt,
        "Ouverture",
        change("main", 0, 5000),
        change("a", 0, 2500),
        change("b", 0, 9000),
      ),
    ],
    movements: [
      {
        cashId: "main",
        at: first,
        before: 5000,
        amount: -200,
        after: 4800,
        ref: "V-1",
        kind: "Versement",
        note: "CONFIDENTIEL",
      },
      {
        cashId: "main",
        at: last,
        before: 4800,
        amount: -100,
        after: 4700,
        ref: "V-2",
        kind: "Versement",
      },
      {
        cashId: "main",
        at: after,
        before: 4700,
        amount: -250,
        after: 4450,
        ref: "V-3",
        kind: "Versement",
      },
    ],
    transfers: [
      {
        ...t,
        id: "tx2",
        at: last,
        ref: "TR-mois",
        correspondentId: "b",
        advance: false,
        status: "pending",
        paid: 0,
      },
      t,
    ],
    advances: [{ transferId: t.id, at: before, due: 450 }],
    payments: [
      { ...p, at: first, ref: "V-1", amount: 200, margin: 20, remaining: 700 },
      { ...p, at: last, ref: "V-2", amount: 100, margin: 10, remaining: 600 },
      { ...p, at: after, ref: "V-3", amount: 250, margin: 25, remaining: 350 },
    ],
    adjustments: [
      { at: first, ref: "RG-1", sourceAt: before, delta: -7, cost: 16.41, before: 16.4 },
      { at: after, ref: "RG-2", sourceAt: last, delta: 100, cost: 16.39, before: 16.41 },
    ],
  };
}

test("les flux de janvier suivent la date de chaque mouvement et excluent les ajustements futurs", () => {
  const state = fixture();
  const copy = structuredClone(state);
  const summary = report(state, "summary");
  const indicators = new Map(section(summary, "Synthèse").rows.map(([key, n]) => [key, n]));
  assert.equal(indicators.get("Transferts créés"), 1);
  assert.equal(indicators.get("Versements effectués"), 300);
  assert.equal(indicators.get("Résultat enregistré"), 23);
  assert.equal(indicators.get("Caisses à l’ouverture"), 5000);
  assert.equal(indicators.get("Caisses à la clôture"), 4700);
  assert.equal(indicators.get("Avoirs chez les correspondants à la clôture"), 16000);
  assert.equal(section(summary, "Transferts").rows[0][1], "TR-mois · REG-A");
  assert.deepEqual(
    section(summary, "Versements effectués").rows.map((row) => row[1]),
    ["V-2", "V-1"],
  );
  assert.deepEqual(
    section(summary, "Remboursements et couvertures").rows.map((row) => row[3]),
    [1000, 3000],
  );
  assert.equal(section(summary, "Avances de la période").rows.length, 0);
  assert.deepEqual(summary.warnings, []);
  assert.doesNotMatch(JSON.stringify(summary), /CONFIDENTIEL/);
  for (const part of summary.sections) {
    assert.ok(part.columns.length <= 7);
    for (const row of part.rows) {
      assert.equal(row.length, part.columns.length);
      assert.ok(
        row.every(
          (value) => value === null || typeof value === "string" || Number.isSafeInteger(value),
        ),
      );
    }
  }
  assert.deepEqual(state, copy);
});

test("les soldes du mois sont ceux de ses bornes UTC, les avoirs GNF restent distincts de la caisse", () => {
  const state = fixture();
  const summary = report(state, "summary");
  assert.deepEqual(section(summary, "Soldes des caisses").rows, [
    ["Caisse principale", 5000, 0, 300, 4700],
  ]);
  const balances = section(summary, "Avoirs détenus chez les correspondants").rows;
  assert.deepEqual(balances, [
    ["Boutique A", 3000, 4000, 0, 7000],
    ["Boutique B", 9000, 0, 0, 9000],
  ]);
  const initial = companyReport(state, { topic: "partners", to: "2026-12-20" });
  assert.deepEqual(section(initial, "Avoirs détenus chez les correspondants").rows[0], [
    "Boutique A",
    2500,
    0,
    0,
    2500,
  ]);
  const prior = companyReport(state, { topic: "cash", from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(section(prior, "Soldes des caisses").rows[0], [
    "Caisse principale",
    null,
    0,
    0,
    5000,
  ]);
  assert.ok(prior.warnings.length);
  const beforeOpening = companyReport(state, { topic: "cash", to: "2026-12-18" });
  assert.deepEqual(section(beforeOpening, "Soldes des caisses").rows[0].slice(1), [
    null,
    null,
    null,
    null,
  ]);
});

test("une rupture du journal, une clôture incohérente ou un solde initial inconnu ne fabriquent pas de solde", () => {
  for (const breakChain of [
    (s) => s.audit.splice(3, 1),
    (s) => s.members[0].gnf++,
    (s) => delete s.openingGnf.a,
    (s) => s.audit.at(-1).changes[1].after++,
    (s) => (s.audit[3].at = after),
  ]) {
    const s = fixture();
    breakChain(s);
    const result = report(s, "partners");
    const balances = section(result, "Avoirs détenus chez les correspondants").rows;
    assert.ok(result.warnings.length);
    assert.deepEqual(balances[0].slice(1), [null, null, null, null]);
    assert.equal(balances[1].at(-1), 9000);
    assert.equal(section(result, "Mouvements des avoirs").rows.length, 0);
  }
});

test("le relevé individuel et les créances ne révèlent aucune activité d’un autre correspondant", () => {
  const s = fixture();
  for (const topic of [
    "partners",
    "payments",
    "transactions",
    "advances",
    "incidents",
    "advanceList",
    "incidentList",
  ]) {
    const a = report(s, topic, { partner: "a" });
    assert.doesNotMatch(JSON.stringify(a), /Boutique B|TR-mois|CONFIDENTIEL/);
    const b = report(s, topic, { partner: "b" });
    assert.doesNotMatch(JSON.stringify(b), /Boutique A|TR-ancien|CONFIDENTIEL/);
  }
  assert.throws(() => report(s, "partners", { partner: "introuvable" }), /Correspondant/);
  assert.throws(() => report(s, "cash", { partner: "a" }), /Correspondant/);
  assert.throws(() => report(s, "summary", { status: "pending" }), /Filtre/);
  assert.throws(() => report(s, "__proto__"), /Rapport/);
  assert.throws(() => report({}, "cash"), /Registre/);
});

test("journal exporté sur toutes les pages, filtré par date de création, mode, référence et état", () => {
  const s = fixture();
  const model = s.transfers[0];
  s.transfers = Array.from({ length: 14 }, (_, i) => ({
    ...model,
    id: String(i),
    ref: "REF-" + i,
    externalRef: "Série " + i,
    at: "2027-01-" + String(i + 1).padStart(2, "0") + "T00:00:00.000Z",
    status: i === 2 ? "cancelled" : "pending",
    advance: i === 4,
  }));
  s.incidents = [{ transferId: "6" }];
  const options = { status: "due", desc: false, term: "serie", partner: "b" };
  const doc = report(s, "transactions", options);
  assert.equal(doc.sections[0].rows.length, 13);
  assert.equal(doc.sections[0].rows.at(-1)[1], "REF-13 · Série 13");
  assert.equal(report(s, "transactions", { ...options, kind: "cash" }).sections[0].rows.length, 12);
  assert.equal(report(s, "incidentList", options).sections[0].rows[0][1], "REF-6 · Série 6");
  assert.equal(report(s, "advanceList", options).sections[0].rows[0][1], "REF-4 · Série 4");
  assert.doesNotMatch(
    JSON.stringify(report(s, "transactions", { term: model.code })),
    /CONFIDENTIEL/,
  );
});

test("les versements repris avec justificatif ne créditent pas la période une seconde fois", () => {
  const s = fixture();
  s.transfers[1].previous = 100;
  s.transfers[1].installments = [
    { at: "2026-12-18T08:00:00.000Z", reference: "Reprise 1", amount: 100, proof: "CONFIDENTIEL" },
  ];
  const historical = companyReport(s, { topic: "payments", to: "2026-12-31" });
  assert.deepEqual(section(historical, "Versements effectués").totals, [["Versé (FCFA)", 0]]);
  assert.equal(section(historical, "Versements repris").rows[0][3], 100);
  assert.doesNotMatch(JSON.stringify(historical), /CONFIDENTIEL/);
  delete s.transfers[1].installments;
  assert.ok(companyReport(s, { topic: "payments" }).warnings.length);
});

test("remises, transits, restitutions et incidents sont datés de leur événement, sans motifs libres", () => {
  const s = fixture();
  s.orders = [
    {
      at: before,
      ref: "RT-A",
      amount: 5000,
      sent: 1500,
      correspondentId: "a",
      deliveries: [
        { at: first, amount: 1000 },
        { at: after, amount: 500 },
      ],
    },
  ];
  s.transits = [
    {
      ref: "RC-B",
      at: before,
      direction: "in",
      status: "received",
      amount: 600,
      counted: 600,
      collectedAt: first,
      receivedAt: after,
    },
  ];
  s.receipts = [{ at: last, ref: "RMB-1", amount: 300, kind: "refund", transferId: "tx" }];
  s.refunds = [{ at: before, amount: 300, paid: 300, transferId: "tx" }];
  s.incidents = [
    {
      at: last,
      ref: "INC-1",
      transferId: "tx",
      amount: 500,
      recovered: 30,
      remaining: 470,
      loss: 0,
    },
  ];
  s.transfers[1].history.push({
    at: first,
    label: "Suspension levée",
    refusedKind: "name",
    reason: "CONFIDENTIEL",
    proofs: ["CONFIDENTIEL"],
  });
  const summary = report(s, "summary");
  assert.equal(section(summary, "Ordres créés").rows.length, 0);
  assert.deepEqual(section(summary, "Remises sur ordre").totals, [["Remis (GNF)", 1000]]);
  assert.equal(section(summary, "Fonds en transit").rows.length, 1);
  assert.equal(section(summary, "Restitutions effectuées").rows.at(-1)[3], 300);
  assert.equal(section(summary, "Trop-versés").rows.length, 1);
  assert.equal(section(summary, "Décisions et suspensions").rows[0][2], "Demande refusée");
  assert.doesNotMatch(JSON.stringify(summary), /CONFIDENTIEL/);
});

test("le cumul d’un montant hors précision échoue avant génération", () => {
  const s = fixture();
  s.payments[0].amount = Number.MAX_SAFE_INTEGER;
  assert.throws(() => report(s, "payments"), /Total hors limites/);
});

test("le change dissocie accord, livraison en GNF et collecte en FCFA sans recompter la réception", () => {
  const s = fixture();
  s.exchanges = [
    { id: "e", ref: "CH-1", at: before, gnf: 5000, fcfa: 300, delivered: 2000, received: 150 },
  ];
  s.orders = [
    {
      ref: "RT-1",
      exchangeId: "e",
      deliveries: [
        { at: first, amount: 1000 },
        { at: after, amount: 1000 },
      ],
    },
  ];
  s.transits = [
    { ref: "TR-1", exchangeId: "e", at: before, collectedAt: last, receivedAt: after, amount: 150 },
  ];
  const jan = report(s, "exchange");
  assert.equal(section(jan, "Change partenaire").rows.length, 0);
  assert.deepEqual(section(jan, "Règlements de change").totals, [
    ["Livraisons (GNF)", 1000],
    ["Collectes (FCFA)", 150],
  ]);
  const feb = companyReport(s, { topic: "exchange", from: "2027-02-01" });
  assert.deepEqual(section(feb, "Règlements de change").totals, [
    ["Livraisons (GNF)", 1000],
    ["Collectes (FCFA)", 0],
  ]);
});

test("un solde courant conforme ne compense pas un montant erroné dans le journal FCFA", () => {
  const s = fixture();
  s.movements[1].amount++;
  const summary = report(s, "summary");
  const balances = section(summary, "Soldes des caisses").rows[0];
  assert.deepEqual(balances.slice(1), [null, null, null, null]);
  assert.ok(summary.warnings.length);
  const indicators = new Map(
    section(summary, "Synthèse").rows.map(([label, value]) => [label, value]),
  );
  assert.equal(indicators.get("Caisses à la clôture"), null);
  assert.equal(indicators.get("Avoirs chez les correspondants à la clôture"), 16000);
});

test("un compte ajouté après le démarrage a sa propre date de création et un avoir initial nul", () => {
  const s = fixture();
  s.members.push({ id: "c", role: "correspondent", name: "Boutique C", gnf: 150 });
  s.audit.unshift(event(last, "collectTransfer", change("c", 0, 150)), {
    at: first,
    action: "invite",
    ref: "c",
  });
  const actual = report(s, "partners", { partner: "c" });
  assert.deepEqual(section(actual, "Avoirs détenus chez les correspondants").rows, [
    ["Boutique C", 0, 150, 0, 150],
  ]);
  const earlier = companyReport(s, { topic: "partners", partner: "c", to: "2026-12-31" });
  assert.ok(earlier.warnings.length);
  assert.equal(section(earlier, "Avoirs détenus chez les correspondants").rows[0][4], null);
});

test("un ordre de reprise en FCFA conserve sa devise et reste hors des remises GNF datées", () => {
  const s = fixture();
  s.orders = [
    {
      at: first,
      ref: "RT-ancien",
      currency: "FCFA",
      amount: 4500,
      sent: 4500,
      recipient: "Guichet fictif",
      opening: true,
      cancelled: false,
      correspondentId: "a",
      deliveries: [],
    },
  ];
  const r = report(s, "orders");
  assert.deepEqual(section(r, "Ordres créés").rows[0].slice(4), ["FCFA", 4500, "Remis"]);
  assert.deepEqual(section(r, "Remises sur ordre").totals, [["Remis (GNF)", 0]]);
});

test("la date du 29 février sur une année non bissextile invalide les soldes de la caisse concernée", () => {
  const s = fixture();
  const invalid = "2027-02-29T10:00:00.000Z";
  s.movements[2].at = invalid;
  s.audit[0].at = invalid;
  const r = companyReport(s, { topic: "cash" });
  assert.deepEqual(section(r, "Soldes des caisses").rows[0].slice(1), [null, null, null, null]);
  assert.equal(section(r, "Mouvements de caisse").rows.length, 2);
  assert.ok(r.warnings.length);
});
