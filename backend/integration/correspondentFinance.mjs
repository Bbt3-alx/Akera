import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import { blankState } from "../manager/core.js";
import { initializePayments, paymentActions } from "../manager/payments.js";
import { financeActions, financeView } from "../manager/privateFinance.js";
import { counterReceipt } from "../manager/correspondentReceipt.js";
import { reserves } from "../manager/treasuryReserves.js";

const act = { ...financeActions, ...paymentActions };
const ctx = {
  role: "correspondent",
  memberId: "a",
  actorName: "Titulaire A",
  now: "2026-10-09T12:00:00.000Z",
  session: {},
  pinVerified: true,
  correspondentWorkspace: true,
};
const other = { ...ctx, memberId: "b", actorName: "Titulaire B" };
const boss = { ...ctx, role: "manager", memberId: "manager", correspondentWorkspace: false };
const noPin = { ...ctx, pinVerified: false };
const payload = {
  client: "Client Exemple",
  beneficiary: "Bénéficiaire",
  amount: 1_000_000,
  clientRate: 16.5,
};
const card = {
  name: "Client Exemple",
  phone: "+224 610 20 30 40",
  address: "Lieu privé",
  notes: "mémo privé",
};
const view = (s) => financeView(s, ctx.memberId);
const terms = (s, key) => view(s).privateTerms[key];
const existing = (s, id) => s.transfers.find((t) => t.id === id);

function fixture(t) {
  t.mock.method(mongoose.model("ManagerReceipt"), "create", async ([row], options) => {
    assert.equal(options.session, ctx.session);
    assert.ok(!JSON.stringify(row).includes(card.notes));
  });
  return {
    ...blankState(),
    cash: { main: 100_000_000 },
    settings: { rate: 16.4, roundGNF: 100, roundFCFA: 100, threshold: 50_000_000 },
    members: [ctx, other].map(({ memberId, role }) => ({ id: memberId, role, gnf: 0 })),
  };
}

function advance(s, clientId = act.saveClient(s, card, ctx).id, extra = {}) {
  return act.collectTransfer(s, { ...payload, clientId, advance: true, ...extra }, ctx).id;
}

async function pay(s, transferId, amount) {
  return act.payTransfer(
    s,
    {
      transferId,
      amount,
      code: existing(s, transferId).code,
      agreement: true,
      identityChecked: true,
    },
    boss,
  );
}

function change(s, transferId, total) {
  const kind = total === undefined ? "cancel" : "amount";
  act.requestChange(s, { transferId, kind, total, reason: "Demande" }, ctx);
  act.decideChange(s, { transferId, approve: true, reason: "Vérifié" }, boss);
}

test("aucune avance sans fiche locale, comptant libre, données privées et reçu figé", (t) => {
  const s = fixture(t);
  assert.throws(() => act.saveClient(s, { ...card, phone: "abc" }, ctx));
  assert.throws(() => act.saveClient(s, { ...card, name: " " }, ctx));
  assert.throws(() => act.saveClient(s, card, boss));
  const own = act.saveClient(s, card, ctx).id;
  const foreign = act.saveClient(s, card, other).id;
  assert.throws(() => act.saveClient(s, { ...card, id: foreign }, ctx));
  assert.throws(() => advance(s, foreign));
  assert.throws(() => act.collectTransfer(s, { ...payload, advance: true }, ctx));
  assert.throws(() => act.collectTransfer(s, payload, noPin));
  const { id, code, receiptId } = act.collectTransfer(s, payload, ctx);
  const first = view(s).receipts[0];
  assert.deepEqual(
    [first.id, first.kind, first.amount, first.balance],
    [receiptId, "cash", 16_500_000, 0],
  );
  assert.equal(view(s).physical, 16_500_000);
  assert.equal(view(s).privateCash, 100_000);
  assert.equal(view(s).pending, 100_000);
  assert.equal(s.members[0].gnf, 16_400_000);
  assert.equal(terms(s, id).clientId, undefined);
  assert.deepEqual(s.cash, { main: 100_000_000 });
  assert.equal(reserves(s).reserved, 0);
  act.requestChange(
    s,
    { transferId: id, kind: "name", beneficiary: "Correction", reason: "Faute" },
    ctx,
  );
  assert.equal(first.beneficiary, payload.beneficiary);
  const key = advance(s, own, { client: "Identité falsifiée" });
  assert.equal(existing(s, key).client, card.name);
  const receipt = view(s).receipts[0];
  assert.deepEqual([receipt.kind, receipt.amount, receipt.balance], ["advance", 0, 16_500_000]);
  assert.equal(view(s).physical, 16_500_000);
  assert.equal(view(s).clients[0].debt, 16_500_000);
  const publicState = { ...s, private: undefined };
  for (const secret of [
    own,
    foreign,
    card.phone,
    card.notes,
    card.address,
    receipt.id,
    "16.5",
    "16500000",
  ]) {
    assert.ok(!JSON.stringify(publicState).includes(secret));
  }
  assert.ok(!JSON.stringify(view(s).receipts).includes(code));
  assert.deepEqual(financeView(s, other.memberId).receipts, []);
  assert.equal(financeView(s, other.memberId).clients[0].debt, 0);
});

test("FIFO par identifiant, deux homonymes, répartition manuelle et validité de chaque ligne avant écriture", (t) => {
  const s = fixture(t);
  const firstId = act.saveClient(s, card, ctx).id;
  const secondId = act.saveClient(s, card, ctx).id;
  const a = advance(s, firstId, { amount: 11_500_000, currency: "GNF" });
  const b = advance(s, firstId, { amount: 500_000, clientRate: 16.8 });
  const c = advance(s, secondId);
  const repay = (amount, allocations, actor = ctx) =>
    act.repayAdvance(s, { transferId: b, amount, allocations }, actor);
  const pre = structuredClone(s);
  assert.throws(() => repay(100, undefined, noPin));
  assert.throws(() => repay(100, undefined, other));
  assert.throws(() =>
    repay(100, [
      { transferId: a, amount: 50 },
      { transferId: c, amount: 50 },
    ]),
  );
  assert.throws(() =>
    repay(100, [
      { transferId: a, amount: 50 },
      { transferId: a, amount: 50 },
    ]),
  );
  assert.throws(() => repay(19_900_001));
  assert.deepEqual(s, pre);
  const { receiptId } = repay(12_000_000);
  const snapshot = view(s).receipts.find((r) => r.id === receiptId);
  assert.equal(snapshot.balance, 7_900_000);
  assert.deepEqual(
    snapshot.allocations.map(({ transferId, amount, balance }) => [transferId, amount, balance]),
    [
      [a, 11_500_000, 0],
      [b, 500_000, 7_900_000],
    ],
  );
  assert.equal(terms(s, c).debt, 16_500_000);
  const d = advance(s, firstId);
  repay(55, [{ transferId: d, amount: 55 }]);
  assert.equal(terms(s, b).debt, 7_900_000);
  assert.equal(terms(s, d).debt, 16_499_945);
  assert.equal(snapshot.balance, 7_900_000);
  assert.equal(terms(s, b).rate, 16.8);
});

test("ancien registre, reprise progressive, contrôle de la part et aucun encaissement inventé", (t) => {
  const s = fixture(t);
  const old = {
    total: 1_000_000,
    paid: 400_000,
    rate: 16.4,
    held: 8_200_000,
    at: "2026-10-08",
    client: card.name,
    beneficiary: payload.beneficiary,
    correspondentId: ctx.memberId,
    proof: "Pièce 1",
    externalRef: "HIST-01",
  };
  initializePayments(s, { advances: [old] }, boss);
  s.members[0].gnf = old.held;
  const transferId = s.transfers[0].id;
  const { id: clientId } = act.saveClient(s, card, ctx);
  const unrelated = act.saveClient(s, { ...card, name: "Autre Personne" }, ctx).id;
  const second = advance(s, unrelated);
  assert.throws(() => advance(s, clientId));
  assert.throws(() => act.repayAdvance(s, { transferId, amount: 1 }, ctx));
  assert.deepEqual(view(s).clients.find((r) => r.id === clientId).unresolved, ["HIST-01"]);
  assert.equal(view(s).incomplete, 1);
  assert.equal(terms(s, transferId), undefined);
  assert.equal(terms(s, second).debt, 16_500_000);
  const p = {
    transferId,
    clientId,
    reference: "HIST-01",
    clientRate: 16.5,
    repaid: 8_250_000,
    gross: 16_500_000,
  };
  for (const changes of [
    { reference: "autre" },
    { repaid: 8_200_000 },
    { gross: 16_600_000 },
    { withdrawn: 40_001 },
  ])
    assert.throws(() => act.reconcileTransfer(s, { ...p, ...changes }, ctx));
  assert.throws(() => act.reconcileTransfer(s, p, noPin));
  act.reconcileTransfer(s, p, ctx);
  assert.equal(view(s).available, 0);
  assert.equal(terms(s, transferId).debt, 8_250_000);
  assert.equal(view(s).receipts.length, 1);
  assert.equal(s.members[0].gnf, old.held);
  assert.equal(view(s).movements.length, 0);
  act.repayAdvance(s, { transferId, amount: 8_250_000 }, ctx);
  assert.equal(s.members[0].gnf, 16_400_000);
  assert.equal(view(s).available, 0);
  act.reconcileTransfer(s, { transferId, reference: "HIST-01", withdrawn: 25_000 }, ctx);
  assert.equal(view(s).available, 15_000);
  assert.equal(view(s).incomplete, 0);
  assert.equal(view(s).receipts.length, 2);
  assert.throws(() => act.reconcileTransfer(s, { ...p, withdrawn: 0 }, ctx));
});

test("plafonds par transfert, retrait FIFO au PIN et refus atomique des dépassements", async (t) => {
  const s = fixture(t);
  const a = advance(s);
  act.repayAdvance(s, { transferId: a, amount: 8_250_000 }, ctx);
  await pay(s, a, 400_000);
  assert.deepEqual([view(s).available, view(s).pending, view(s).privateCash], [40_000, 10_000, 50_000]);
  const withdraw = (amount, actor = ctx) => act.withdrawProfit(s, { amount }, actor);
  for (const actor of [other, boss, noPin]) assert.throws(() => withdraw(25_000, actor));
  withdraw(25_000);
  assert.equal(view(s).available, 15_000);
  const b = act.collectTransfer(s, payload, ctx).id;
  await pay(s, b, 600_000);
  const pre = structuredClone(s);
  assert.throws(() => withdraw(75_001));
  assert.deepEqual(s, pre);
  withdraw(50_000);
  assert.deepEqual(
    view(s).movements[0].allocations.map((r) => [r.transferId, r.amount]),
    [
      [a, 15_000],
      [b, 35_000],
    ],
  );
  assert.equal(view(s).available, 25_000);
  assert.equal(s.members[0].gnf, 24_600_000);
  assert.equal(view(s).physical, 24_675_000);
  assert.equal(financeView(s, other.memberId).movements.length, 0);
});

test("un comptant annulé conserve son brut encaissé, même après restitution intégrale", async (t) => {
  const s = fixture(t);
  const { id: transferId } = act.collectTransfer(s, { ...payload, amount: 100_000 }, ctx);
  const initial = structuredClone(view(s).receipts[0]);
  assert.equal(initial.amount, 1_650_000);
  change(s, transferId);
  const cancelled = terms(s, transferId);
  assert.deepEqual(
    [cancelled.gross, cancelled.repaid, cancelled.refund],
    [0, initial.amount, initial.amount],
  );
  assert.equal(view(s).physical, initial.amount);
  assert.equal(s.refunds[0].amount, 1_640_000);
  await act.refundTransfer(s, { transferId }, ctx);
  const settled = terms(s, transferId);
  assert.equal(settled.repaid, initial.amount);
  assert.equal(settled.refund, 0);
  assert.equal(view(s).physical, 0);
  const [refund, cash] = view(s).receipts;
  assert.deepEqual(cash, initial);
  assert.equal(refund.kind, "refund");
  assert.equal(refund.amount, initial.amount);
});

test("annulation après versement, réservation locale et restitution des deux parts une seule fois", async (t) => {
  const s = fixture(t);
  const transferId = advance(s);
  await pay(s, transferId, 400_000);
  act.repayAdvance(s, { transferId, amount: 8_250_000 }, ctx);
  const repayment = structuredClone(view(s).receipts[0]);
  assert.equal(repayment.kind, "repayment");
  const originalPdf = await counterReceipt({ finance: view(s) }, repayment.id);
  act.withdrawProfit(s, { amount: 25_000 }, ctx);
  change(s, transferId);
  assert.equal(terms(s, transferId).refund, 1_650_000);
  assert.equal(view(s).available, 15_000);
  assert.equal(view(s).physical, 8_225_000);
  assert.equal(s.refunds[0].amount, 1_640_000);
  assert.equal(terms(s, transferId).debt, 0);
  const refund = (actor) => act.refundTransfer(s, { transferId }, actor);
  await assert.rejects(refund(noPin));
  await assert.rejects(refund(other));
  s.exchanges.push({ id: "x", gnf: 7_000_000, delivered: 0, at: "2026-10-08" });
  await assert.rejects(refund(ctx), /Réservation/);
  s.exchanges.length = 0;
  await refund(ctx);
  const r = view(s).receipts[0];
  assert.deepEqual([r.kind, r.amount, r.balance], ["refund", 1_650_000, 0]);
  assert.equal(s.receipts[0].amount, 1_640_000);
  assert.equal(view(s).physical, 6_575_000);
  const after = view(s);
  assert.deepEqual(after.receipts.find((r) => r.id === repayment.id), repayment);
  const reprinted = await counterReceipt({ finance: after }, repayment.id);
  assert.ok(reprinted.equals(originalPdf), "Le PDF du remboursement a changé après restitution.");
  assert.equal(s.members[0].gnf, 6_560_000);
  assert.equal(terms(s, transferId).refund, 0);
  await assert.rejects(refund(ctx));
  assert.equal(view(s).receipts.length, 3);
});

test("pas de trop-perçu, dette résiduelle au taux initial et aucun reçu de restitution artificiel", async (t) => {
  const s = fixture(t);
  const transferId = advance(s);
  await pay(s, transferId, 400_000);
  act.repayAdvance(s, { transferId, amount: 5_000_000 }, ctx);
  change(s, transferId);
  assert.equal(terms(s, transferId).debt, 1_600_000);
  assert.equal(terms(s, transferId).refund, 0);
  assert.equal(s.refunds.length, 0);
  await assert.rejects(act.refundTransfer(s, { transferId }, ctx));
  act.repayAdvance(s, { transferId, amount: 1_600_000 }, ctx);
  assert.equal(view(s).available, 40_000);
  assert.equal(s.members[0].gnf, 6_560_000);
  assert.equal(s.advances[0].due, 0);
});

test("couverture mixte, seul l’apport augmente la caisse, remboursement tardif sans double crédit", async (t) => {
  const s = fixture(t);
  const a = act.collectTransfer(s, { ...payload, amount: 20_000_000 }, ctx).id;
  await pay(s, a, 20_000_000);
  const transferId = advance(s);
  await pay(s, transferId, 400_000);
  act.repayAdvance(s, { transferId, amount: 8_250_000 }, ctx);
  act.reportDefault(s, { transferId }, ctx);
  await pay(s, transferId, 600_000);
  const cover = (profit, actor = ctx) =>
    act.coverAdvance(s, { transferId, amount: 8_200_000, profit }, actor);
  const before = view(s).physical;
  assert.throws(() => cover(2_050_001));
  assert.throws(() => cover(2_000_000, noPin));
  cover(2_000_000);
  assert.equal(view(s).physical, before + 6_200_000);
  assert.equal(view(s).movements[0].contribution, 6_200_000);
  assert.equal(view(s).available, 50_000);
  assert.equal(s.advances[0].due, 0);
  assert.equal(view(s).debt, 8_250_000);
  const company = s.members[0].gnf;
  act.repayAdvance(s, { transferId, amount: 8_250_000 }, ctx);
  assert.equal(s.members[0].gnf, company);
  assert.equal(view(s).available, 100_000);
  assert.equal(view(s).movements[0].kind, "recovery");
  assert.equal(terms(s, transferId).recovered, 8_200_000);
  assert.equal(view(s).debt, 0);
  assert.equal(view(s).physical, before + 6_200_000 + 8_250_000);
});

test("la correction préserve la marge payée même après arrondi du montant fixé en GNF", async (t) => {
  const s = fixture(t);
  const transferId = advance(s, undefined, { currency: "GNF", amount: 10_000_000 });
  act.repayAdvance(s, { transferId, amount: 5_000_000 }, ctx);
  await pay(s, transferId, 303_000);
  assert.equal(view(s).available, 30_800);
  act.withdrawProfit(s, { amount: 30_800 }, ctx);
  change(s, transferId, 500_000);
  assert.equal(terms(s, transferId).earned, 30_800);
  assert.equal(view(s).available, 0);
  assert.equal(view(s).privateCash, 0);
  assert.equal(terms(s, transferId).gross, 5_000_000 + 197_000 * 16.5);
  change(s, transferId, 303_000);
  assert.equal(terms(s, transferId).earned, 30_800);
  assert.equal(terms(s, transferId).debt, 0);
  assert.equal(view(s).privateCash, 0);
  assert.equal(existing(s, transferId).status, "paid");
  assert.equal(view(s).receipts.at(-1).gross, 10_000_000);
});

test("une perte nécessite l’accord explicite et la couverture exacte, sans marge négative disponible", (t) => {
  const s = fixture(t);
  const loss = { ...payload, clientRate: 16.3, coverage: 100_000 };
  assert.throws(() => act.collectTransfer(s, loss, ctx));
  assert.throws(() => act.collectTransfer(s, { ...loss, acceptLoss: true, coverage: 99_999 }, ctx));
  act.collectTransfer(s, { ...loss, acceptLoss: true }, ctx);
  assert.equal(view(s).physical, 16_400_000);
  assert.equal(view(s).available, 0);
  assert.equal(view(s).movements[0].contribution, 100_000);
});

test("restitution de l’arrondi privé sans aucun mouvement ni reçu public", async (t) => {
  const s = fixture(t);
  const transferId = advance(s);
  await pay(s, transferId, 400_000);
  // La part entreprise est arrondie au GNF inférieur sur le cumul.
  act.repayAdvance(s, { transferId, amount: 6_600_001 }, ctx);
  change(s, transferId);
  assert.equal(s.members[0].gnf, 6_560_000);
  assert.equal(terms(s, transferId).refund, 1);
  assert.deepEqual(s.refunds, []);
  const publicState = () => structuredClone({ ...s, private: undefined });
  const before = publicState();
  const { receiptId } = await act.refundTransfer(s, { transferId }, ctx);
  assert.deepEqual(publicState(), before);
  assert.equal(view(s).receipts[0].id, receiptId);
  assert.equal(view(s).receipts[0].amount, 1);
  assert.equal(view(s).physical, 6_600_000);
  assert.equal(view(s).available, 40_000);
  await assert.rejects(act.refundTransfer(s, { transferId }, ctx));
});

test("annulation d’une avance à perte sans encaissement ni restitution client", async (t) => {
  const s = fixture(t);
  const transferId = advance(s, undefined, { clientRate: 16.3, coverage: 100_000, acceptLoss: true });
  assert.equal(view(s).physical, 100_000);
  change(s, transferId);
  assert.equal(terms(s, transferId).refund, 0);
  assert.equal(s.refunds[0].amount, 100_000);
  await act.refundTransfer(s, { transferId }, ctx);
  assert.equal(view(s).receipts.length, 1);
  assert.equal(view(s).movements[0].kind, "recovery");
  assert.equal(view(s).movements[0].amount, 100_000);
  assert.equal(view(s).available, 0);
  assert.equal(view(s).privateCash, 100_000);
  assert.equal(s.members[0].gnf, 0);
});

test("reprise d’un comptant annulé à l’ouverture, confirmation avant restitution", async (t) => {
  const s = fixture(t);
  const transfer = {
    ...payload,
    total: 1_000_000,
    rate: 16.4,
    correspondentId: ctx.memberId,
    at: "2026-10-02",
    paid: 400_000,
    externalRef: "EXT",
    proof: "Registre",
  };
  const refund = { externalRef: transfer.externalRef, amount: 9_840_000, at: "2026-10-03" };
  initializePayments(s, { transfers: [transfer], paymentRefunds: [refund] }, boss);
  s.members[0].gnf = 16_400_000;
  const transferId = s.transfers[0].id;
  await assert.rejects(act.refundTransfer(s, { transferId }, ctx));
  assert.equal(view(s).available, 0);
  act.reconcileTransfer(
    s,
    {
      transferId,
      reference: "EXT",
      clientRate: 16.5,
      gross: 16_500_000,
      repaid: 16_500_000,
      withdrawn: 10_000,
    },
    ctx,
  );
  assert.equal(view(s).receipts.length, 0);
  assert.equal(terms(s, transferId).refund, 9_900_000);
  assert.equal(view(s).available, 30_000);
  await act.refundTransfer(s, { transferId }, ctx);
  assert.equal(view(s).physical, 6_590_000);
  assert.equal(view(s).privateCash, 30_000);
  assert.equal(view(s).receipts[0].amount, 9_900_000);
  assert.equal(s.receipts[0].amount, 9_840_000);
});

test("les identifiants de registre ne sont pas des clés de prototype pour les mouvements privés", async (t) => {
  const s = fixture(t);
  const actor = { ...ctx, memberId: "constructor" };
  s.members[0].id = actor.memberId;
  const id = act.collectTransfer(s, payload, actor).id;
  await pay(s, id, 200_000);
  act.withdrawProfit(s, { amount: 15_000 }, actor);
  assert.equal(financeView(s, actor.memberId).movements[0].amount, 15_000);
  assert.deepEqual(financeView(s, other.memberId).movements, []);
});

test("une ancienne avance annulée reprend la part d’origine, jamais le faux taux de l’entreprise", async (t) => {
  const s = fixture(t);
  const old = {
    ...payload,
    total: 1_000_000,
    rate: 16.4,
    correspondentId: ctx.memberId,
    at: "2026-10-02",
    paid: 400_000,
    held: 8_200_000,
    externalRef: "AV-01",
    proof: "Registre",
  };
  const refund = { externalRef: old.externalRef, amount: 1_640_000, at: "2026-10-03" };
  initializePayments(s, { advances: [old], paymentRefunds: [refund] }, boss);
  s.members[0].gnf = old.held;
  const transferId = s.transfers[0].id;
  s.private.terms = { [transferId]: { gross: 16_400_000, rate: 16.4, repaid: old.held, loss: 0 } };
  assert.equal(terms(s, transferId), undefined);
  const { id: clientId } = act.saveClient(s, card, ctx);
  act.reconcileTransfer(
    s,
    {
      transferId,
      clientId,
      reference: old.externalRef,
      clientRate: 16.5,
      gross: 16_500_000,
      repaid: 8_250_000,
      withdrawn: 25_000,
    },
    ctx,
  );
  assert.equal(view(s).receipts.length, 0);
  assert.equal(terms(s, transferId).refund, 1_650_000);
  assert.equal(terms(s, transferId).gross, 6_600_000);
  assert.equal(view(s).available, 15_000);
  await act.refundTransfer(s, { transferId }, ctx);
  assert.equal(view(s).physical, 6_575_000);
});

test("surcoût d’arrondi signalé avant la suspension, aucun débit implicite", async (t) => {
  const s = fixture(t);
  Object.assign(s.settings, { rate: 16.62, roundGNF: 1 });
  const transferId = advance(s, undefined, {
    amount: 5435,
    clientRate: 16.55,
    coverage: 380,
    acceptLoss: true,
  });
  await pay(s, transferId, 5434);
  const before = structuredClone(s);
  assert.throws(
    () => act.requestChange(s, { transferId, kind: "cancel", reason: "Annulation" }, ctx),
    /perte supplémentaire de 1 GNF/,
  );
  assert.deepEqual(s, before);
});

test("incident sous le cumul versé, aucun bénéfice supplémentaire à la clôture", async (t) => {
  const s = fixture(t);
  const { id: transferId } = act.collectTransfer(s, payload, ctx);
  await pay(s, transferId, 600_000);
  assert.equal(view(s).available, 60_000);
  change(s, transferId, 500_000);
  assert.equal(view(s).available, 0);
  assert.equal(existing(s, transferId).status, "incident");
  act.resolveOverpayment(s, { transferId, kind: "loss", amount: 100_000, reason: "Décision" }, boss);
  assert.equal(view(s).available, 60_000);
  assert.equal(view(s).receipts[0].amount, 16_500_000);
});
