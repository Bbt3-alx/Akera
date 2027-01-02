import assert from "node:assert/strict";
import test from "node:test";
import { holderContext, holderReport } from "../manager/holderReport.js";
import { importLegacyTreasury } from "../manager/treasuryOpening.js";

const openedAt = "2025-12-01T10:00:00.000Z";
const dec = "2025-12-31T23:59:59.999Z";
const jan = "2026-01-01T00:00:00.000Z";
const mid = "2026-01-12T10:00:00.000Z";
const end = "2026-01-31T23:59:59.999Z";
const feb = "2026-02-01T00:00:00.000Z";
const holder = { id: "account-1", name: "Titulaire fictif" };
const author = { id: "delegate-key-A", name: "Opératrice fictive" };
const homonym = { id: "delegate-key-B", name: author.name };
const period = { from: "2026-01-01", to: "2026-01-31" };

function example() {
  const transfers = [dec, jan, jan].map((at, i) => ({
    id: "t" + i,
    ref: "TR-" + i,
    at,
    client: "Màriame test",
    beneficiary: "Destinataire privé",
    total: 100,
    paid: i ? 0 : 100,
    status: i ? "pending" : "paid",
    advance: i > 0,
    history: [],
    correspondentId: holder.id,
    code: "NE-PAS-EXPORTER",
    rate: 16.4,
  }));
  const entries = [
    [openedAt, "Ouverture", "entreprise", 0, 1000],
    [dec, "collectTransfer", "TR-0", 1000, 2640],
    [mid, "repayAdvance", "TR-1", 2640, 3740],
    [mid, "coverAdvance", "TR-2", 3740, 3840],
    [end, "orderDeliver", "RT-1", 3840, 3340],
    [feb, "orderDeliver", "RT-1", 3340, 3140],
  ];
  const orders = [
    {
      at: dec,
      ref: "RT-1",
      id: "o1",
      recipient: "Guichet 1",
      amount: 700,
      sent: 700,
      correspondentId: holder.id,
      deliveries: [
        { at: end, id: "first", amount: 500, actor: author.name },
        { at: feb, id: "last", amount: 200, actor: holder.name },
      ],
    },
  ];
  const receipts = transfers.map((t, i) => ({
    id: "r" + i,
    ref: "CLI-" + i,
    kind: t.advance ? "advance" : "cash",
    gross: [1650, 1500, 600][i],
    at: t.at,
    amount: t.advance ? 0 : 1650,
    transferId: t.id,
    client: t.client,
    allocations: [],
  }));
  receipts.push({
    id: "rep",
    ref: "CLI-rep",
    at: mid,
    kind: "repayment",
    amount: 1200,
    transferId: "t1",
    client: "Màriame test",
    allocations: [
      { transferId: "t1", amount: 800, balance: 700 },
      { transferId: "t2", amount: 400, balance: 200 },
    ],
  });
  const book = {
    openedAt,
    openingGnf: { [holder.id]: 1000 },
    transfers,
    orders,
    audit: entries.reverse().map(([at, action, ref, before, after]) => ({
      at,
      action,
      ref,
      changes: [
        { currency: "GNF", account: "foreign", before: 80, after: 200000 },
        { currency: "GNF", account: holder.id, before, after },
      ],
    })),
    private: {
      clientReceipts: receipts,
      localAuthors: { r1: author, r2: homonym },
      localEvents: [
        { transferId: "t2", author, at: mid, kind: "default" },
        {
          transferId: "unrelated",
          author: { id: "foreign", name: "Autre établissement" },
          at: mid,
          kind: "name",
        },
      ],
      orderHistory: [{ orderId: "o1", id: "first", delegateId: author.id, amount: 500 }],
    },
  };
  const terms = (debt) => ({
    debt,
    earned: 5,
    pending: 4,
    available: 3,
    withdrawn: 1,
    allocated: 1,
    rate: 16.5,
    clientId: "c1",
  });
  return {
    ...holderContext(book, holder),
    name: holder.name,
    memberId: holder.id,
    held: 3140,
    transfers,
    orders,
    payments: [{ at: jan, ref: "REG-1", amount: 100, transferId: "t0", actor: "Opérateur Mali" }],
    advances: [
      { transferId: "t1", due: 600 },
      { transferId: "t2", due: 50, unrecoverable: true },
    ],
    refunds: [],
    finance: {
      clients: [
        { name: "Màriame test", id: "c1", phone: "PRIVÉ", debt: 900, unresolved: [] },
        { name: "Màriame test", id: "c2", debt: 0, unresolved: [] },
      ],
      receipts,
      privateTerms: { t0: terms(0), t1: terms(700), t2: terms(200) },
      debt: 900,
      physical: 3230,
      privateCash: 90,
      incomplete: 0,
      movements: [
        {
          at: mid,
          kind: "coverage",
          ref: "PRV-1",
          amount: 100,
          contribution: 90,
          profit: 10,
          transferId: "t2",
        },
        { at: end, kind: "withdrawal", ref: "PRV-2", amount: 10, contribution: 0, profit: 10 },
      ],
    },
  };
}
const report = (s, topic, options = {}) =>
  holderReport(s, { ...period, audience: "private", topic, ...options });
const section = (r, title) => r.sections.find((s) => s.title === title);

test("la synthèse distingue les transferts, les versements et les remises à leur date effective", () => {
  const r = report(example(), "summary");
  assert.deepEqual(r.warnings, []);
  const totals = Object.fromEntries(r.sections[0].rows);
  assert.equal(totals["Transferts créés, avances comprises"], 2);
  assert.equal(totals["Encaissé auprès des clients"], 1200);
  assert.equal(totals["Versements effectués sur la période"], 100);
  assert.equal(totals["Remises effectuées sur ordre"], 500);
  assert.equal(section(r, "Ordres émis").rows.length, 0);
  const repayments = section(r, "Remboursements des clients");
  assert.equal(repayments.totals[0][1], 1200);
  assert.deepEqual(
    repayments.rows.map((row) => row[4]),
    [800, 400],
  );
  for (const table of r.sections) {
    assert.ok(table.columns.length <= 7);
    for (const row of table.rows) {
      assert.equal(row.length, table.columns.length);
      assert.ok(
        row.every((v) => v === null || typeof v === "string" || Number.isSafeInteger(v)),
        table.title,
      );
    }
  }
});
test("clôture rapprochée au GNF, apport partiel sans double crédit et limites UTC inclusives", () => {
  const s = example();
  const r = report(s, "cash");
  assert.deepEqual(r.sections[0].rows, [
    ["Avoir entreprise", 2640, 3340],
    ["Part privée en caisse", 10, 90],
    ["Espèces présentes", 2650, 3430],
    ["Créances clients", 0, 900],
  ]);
  const previous = report(s, "cash", { from: "2025-12-01", to: "2025-12-31" });
  assert.deepEqual(previous.sections[0].rows[0], ["Avoir entreprise", 1000, 2640]);
  assert.equal(section(previous, "Avoir de l’entreprise").totals[0][1], 1640);
  assert.equal(section(r, "Mouvements d’espèces").rows.find((row) => row[2] === "PRV-1")[3], 90);
  const before = report(s, "cash", { from: "2025-11-01", to: "2025-12-31" });
  assert.deepEqual(before.sections[0].rows[0], ["Avoir entreprise", null, 2640]);
  assert.ok(before.warnings.length);
});
test("une lacune du registre ou un dossier repris n’est jamais transformé en zéro", () => {
  const s = example();
  s.ledger[2].before++;
  const broken = report(s, "summary");
  assert.equal(section(broken, "Soldes de la période").rows[0][1], null);
  assert.equal(section(broken, "Avoir de l’entreprise").rows.length, 0);
  assert.ok(broken.warnings.length);
  const restored = example();
  restored.finance.incomplete = 1;
  restored.transfers[0].externalRef = "Reprise";
  const r = report(restored, "cash");
  assert.equal(r.sections[0].rows[0][1], 2640);
  assert.equal(r.sections[0].rows[2][1], null);
  assert.ok(r.warnings.length);
  const corrected = example();
  corrected.finance.physical++;
  assert.equal(report(corrected, "cash").sections[0].rows[2][2], null);
});
test("le relevé partagé n’utilise ni les données privées ni une recherche nominative", () => {
  const s = example();
  const shared = { audience: "shared" };
  Object.defineProperty(s, "finance", {
    get() {
      throw Error("Lecture de la partie privée");
    },
  });
  for (const topic of ["summary", "cash", "orders", "transactions", "advances"]) {
    const r = report(s, topic, shared);
    const text = JSON.stringify(r);
    for (const field of [
      "Màriame",
      "Destinataire privé",
      "Opératrice",
      "delegate-key",
      "Autre établissement",
      "NE-PAS-EXPORTER",
      "16.4",
      "PRV-",
      "CLI-",
      "1500",
      "200000",
    ]) {
      assert.ok(!text.includes(field), field);
    }
  }
  const settlements = section(report(s, "advances", shared), "Règlements des créances");
  assert.deepEqual(
    settlements.rows.map((r) => r[3]),
    [1100, 100],
  );
  assert.equal(
    report(s, "transactions", { ...shared, term: "mariame" }).sections[0].rows.length,
    0,
  );
  for (const topic of ["team", "clients", "profits"])
    assert.throws(() => report(s, topic, shared), { statusCode: 403 });
  assert.throws(() => report(s, "transactions", { ...shared, partner: "c1" }));
});
test("les homonymes sont distingués par fiche et par délégation, y compris pour les remises", () => {
  const s = example();
  assert.equal(
    section(report(s, "clients", { partner: "c2" }), "Journal des clients").rows.length,
    0,
  );
  assert.equal(
    section(report(s, "clients", { partner: "c1" }), "Journal des clients").rows.length,
    3,
  );
  assert.throws(() => report(s, "clients", { partner: "étranger" }));
  const r = report(s, "team");
  const groups = section(r, "Activité par opérateur").rows;
  const peers = groups.filter((r) => r[0].startsWith(author.name));
  assert.equal(peers.length, 2);
  assert.notEqual(peers[0][0], peers[1][0]);
  assert.equal(peers.find((r) => r[5] === 500)[3], 1500);
  assert.doesNotMatch(JSON.stringify(r), /delegate-key|Autre établissement/);
});
test("le journal exporte toutes les lignes dans le bon ordre et retrouve la référence de reprise", () => {
  const s = example();
  s.transfers = Array.from({ length: 13 }, (_, i) => ({
    ...s.transfers[1],
    id: "T" + i,
    ref: "R-" + i,
    at: jan.slice(0, 11) + String(i).padStart(2, "0") + jan.slice(13),
    externalRef: "Antérieur-" + i,
  }));
  const query = { status: "pending", kind: "advance", term: "mariame", desc: false };
  const rows = report(s, "transactions", query).sections[0].rows;
  assert.equal(rows.length, 13);
  assert.equal(rows[0][1], "R-0 / Antérieur-0");
  assert.equal(rows.at(-1)[1], "R-12 / Antérieur-12");
  const result = report(s, "transactions", { ...query, term: "anterieur-12", audience: "shared" });
  assert.deepEqual(
    result.sections[0].rows.map((r) => r[1]),
    ["R-12 / Antérieur-12"],
  );
  assert.equal(report(s, "transactions", { ...query, kind: "cash" }).sections[0].rows.length, 0);
  s.transfers[0].total = Number.MAX_SAFE_INTEGER;
  assert.throws(() => report(s, "transactions", query), { statusCode: 409 });
});

test("le relevé d’une fiche sépare le solde antérieur et un remboursement multi-avances", () => {
  const s = example();
  const client = { partner: "c1", from: "2026-01-02" };
  assert.deepEqual(
    report(s, "clients", client).sections[0].rows[0].slice(1),
    [2100, 0, 1200, 900, 0, 0],
  );
  s.finance.clients[0].unresolved = ["reprise"];
  const incomplete = report(s, "clients", client);
  assert.deepEqual(incomplete.sections[0].rows[0].slice(1), [null, 0, 1200, null, 0, 0]);
  assert.ok(incomplete.warnings.length);
});

test("une restitution diminue les espèces une seule fois, le recouvrement interne ne les augmente pas", () => {
  const s = example();
  s.transfers[0].status = "cancelled";
  s.finance.receipts.push({
    at: feb,
    transferId: "t0",
    kind: "refund",
    ref: "CLI-restitution",
    amount: 20,
  });
  s.finance.movements.push({
    at: feb,
    kind: "recovery",
    ref: "PRV-recouvrement",
    amount: 10,
    contribution: 0,
    profit: 0,
  });
  s.finance.physical -= 20;
  s.ledger.push({
    at: feb,
    action: "refundTransfer",
    ref: "RMB-1",
    before: s.held,
    after: s.held - 10,
  });
  s.held -= 10;
  const r = report(s, "cash", { from: "2026-02-01", to: "2026-02-01" });
  assert.deepEqual(r.sections[0].rows[2], ["Espèces présentes", 3430, 3210]);
  assert.deepEqual(r.sections[0].rows[1], ["Part privée en caisse", 90, 80]);
  assert.equal(section(r, "Mouvements d’espèces").rows.length, 2);
});
test("un compte invité après l’ouverture part de zéro uniquement à partir de son invitation", () => {
  const s = example();
  const ctx = holderContext(
    {
      audit: [{ at: mid, action: "invite", ref: holder.id }],
      openedAt,
      openingGnf: {},
      private: {},
      transfers: [],
      orders: [],
    },
    holder,
  );
  const later = { ...s, ...ctx, held: 0, orders: [], transfers: [] };
  const a = report(later, "cash", { audience: "shared" });
  assert.deepEqual(a.sections[0].rows[0], ["Avoir entreprise", null, 0]);
  const b = report(later, "cash", { audience: "shared", from: "2026-01-12" });
  assert.deepEqual(b.sections[0].rows[0], ["Avoir entreprise", 0, 0]);
  const lost = report({ ...later, invitedLater: false }, "cash", {
    audience: "shared",
    from: "2026-01-12",
  });
  assert.deepEqual(lost.sections[0].rows[0], ["Avoir entreprise", null, null]);
});

test("un ordre historique en FCFA conserve sa devise sans gonfler les remises GNF", () => {
  const s = example();
  const book = { audit: [], orders: [], transfers: [], private: {} };
  importLegacyTreasury(
    book,
    [
      {
        _id: "test-ordre-1",
        currency: "FCFA",
        status: "confirmed",
        referenceCode: "RT-PASSÉ",
        beneficiaryName: "Guichet fictif",
        correspondentMembership: holder.id,
        amount: 4500,
      },
    ],
    { now: jan },
  );
  // The counter view keeps the original identifier but omits the currency.
  const { currency, ...visible } = book.orders[0];
  assert.equal(currency, "FCFA");
  s.orders.push(visible);
  s.orderCurrencies = holderContext(book, holder).orderCurrencies;
  for (const audience of ["shared", "private"]) {
    const r = report(s, "orders", { audience });
    const issued = section(r, "Ordres émis");
    assert.equal(issued.rows[0][issued.columns.indexOf("Devise")], "FCFA");
    assert.equal(issued.rows[0][issued.columns.indexOf("Remis")], 4500);
    assert.deepEqual(section(r, "Remises effectuées").totals, [["Remis (GNF)", 500]]);
  }
});

test("sans opération du mois, la créance reportée reste visible pour tous et sur la fiche", () => {
  const s = example();
  const february = { from: "2026-02-01", to: "2026-02-28" };
  const one = section(
    report(s, "clients", { ...february, partner: "c1" }),
    "Activité des clients",
  ).rows;
  assert.deepEqual(one[0].slice(1), [900, 0, 0, 900, 0, 0]);
  for (const topic of ["clients", "summary"]) {
    assert.deepEqual(section(report(s, topic, february), "Activité des clients").rows, one);
  }
});

test("les dates impossibles et les dates absentes ne justifient pas les soldes privés", () => {
  for (const invalid of ["2026-01-99T10:00:00.000Z", "2026-02-29T10:00:00.000Z", null]) {
    const s = example();
    s.finance.receipts.at(-1).at = invalid;
    const r = report(s, "summary");
    const cash = section(r, "Soldes de la période").rows;
    assert.deepEqual(cash[2].slice(1), [null, null]);
    assert.deepEqual(cash[3].slice(1), [null, null]);
    assert.equal(section(r, "Activité des clients").rows[0][4], null);
    assert.ok(r.warnings.length);
  }
});
