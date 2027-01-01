import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mongoose from "mongoose";
import { blankState } from "../manager/core.js";
import { correspondentView } from "../manager/correspondent.js";
import { initializePayments, importCollections, paymentActions as act } from "../manager/payments.js";
import { reserves } from "../manager/treasuryReserves.js";

const manager = {
  role: "manager",
  actorName: "Bréhima",
  memberId: "manager",
  now: "2026-10-09T16:07:00.000Z",
  session: {},
  pinVerified: true,
};
const origin = { ...manager, role: "correspondent", memberId: "moussa", actorName: "Moussa" };
const employee = { ...manager, role: "employee", memberId: "employee", actorName: "Fatou" };
const payload = { client: "Ibrahim", beneficiary: "Aminata", amount: 1_000_000, clientRate: 16.5 };
const doc = { documentType: "CNI", documentNumber: "TEST-001", identityChecked: true };
const old = {
  ...payload,
  total: 5_000_000,
  paid: 2_000_000,
  rate: 16.4,
  correspondentId: "moussa",
  externalRef: "MD-45872",
  at: "2026-10-07",
};

function fixture() {
  return {
    ...blankState(),
    companyId: String(new mongoose.Types.ObjectId()),
    companyName: "Entreprise test",
    cash: { main: 5_000_000, employee: 2_000_000 },
    cost: 16.3,
    settings: { rate: 16.4, roundFCFA: 100, roundGNF: 100, threshold: 1_000_000 },
    members: [
      { id: "moussa", role: "correspondent", gnf: 0 },
      { id: "ousmane", role: "correspondent", gnf: 0 },
    ],
  };
}

// Unit boundary only. The API tests exercise the MongoDB transaction and actual PDF download.
function snapshots(t) {
  const records = [];
  t.mock.method(mongoose.model("ManagerReceipt"), "create", async ([row], options) => {
    assert.equal(options.session, manager.session);
    records.push(row);
  });
  return records;
}

test("reprise, preuve originale ou double, ancien code désactivé et séparation des dossiers", async (t) => {
  const records = snapshots(t);
  const s = fixture();
  initializePayments(
    s,
    { transfers: [old, { ...old, externalRef: "Y", proof: "décharge 12" }] },
    manager,
  );
  const [valid, blocked] = s.transfers;
  assert.equal(valid.status, "partial");
  assert.equal(blocked.status, "verify");
  assert.equal(s.members[0].gnf, 0);
  assert.equal(s.cash.main, 5_000_000);
  const payment = { transferId: blocked.id, amount: 3_000_000, ...doc, code: old.externalRef };
  await assert.rejects(act.payTransfer(s, payment, manager));
  const proof = { reference: "Caisse-01", amount: 2_000_000 };
  const verify = (proofs) => act.verifyTransfer(s, { transferId: blocked.id, proofs }, manager);
  assert.throws(() => verify([proof]));
  assert.throws(() => verify([proof, { ...proof, reference: " Caisse 01 " }]));
  assert.throws(() => verify([proof, { ...proof, reference: "Décharge", amount: 2_000_001 }]));
  verify([proof, { ...proof, reference: "Décharge" }]);
  assert.equal(blocked.status, "partial");
  assert.notEqual(blocked.code, old.externalRef);
  await assert.rejects(act.payTransfer(s, payment, manager));
  assert.equal(records.length, 0);
  const code = blocked.code;
  const result = await act.payTransfer(s, { ...payment, code }, manager);
  assert.deepEqual([result.remaining, result.cumulative, s.cash.main], [0, 5_000_000, 2_000_000]);
  assert.equal(records.length, 1);
  assert.equal(records[0].snapshot.amount, 3_000_000);
  assert.equal(records[0].snapshot.remaining, 0);
  assert.ok(!JSON.stringify(records).includes(code));
  assert.ok(!JSON.stringify(records).includes(doc.documentNumber));
  assert.equal(blocked.code, undefined);
  await assert.rejects(act.payTransfer(s, { ...payment, code }, manager));
  const s2 = fixture();
  initializePayments(s2, { transfers: [old] }, manager);
  act.verifyTransfer(
    s2,
    { transferId: s2.transfers[0].id, proofs: [{ ...proof, original: true }] },
    manager,
  );
  assert.equal(s2.transfers[0].status, "partial");
});

test("deux caisses, contrôle sur le total initial et conservation du premier reçu après correction", async (t) => {
  const records = snapshots(t);
  const s = fixture();
  s.transits.push({ amount: 1_000_000, status: "pending" });
  const { id: transferId, code } = act.collectTransfer(s, { ...payload, amount: 5_000_000 }, origin);
  const first = { transferId, code, amount: 2_000_000, ...doc };
  await assert.rejects(act.payTransfer(s, first, employee), /accord/);
  first.agreement = true;
  await assert.rejects(act.payTransfer(s, { ...first, amount: 2_000_001 }, employee), /insuffisante/);
  await act.payTransfer(s, first, employee);
  assert.deepEqual(s.cash, { main: 5_000_000, employee: 0 });
  assert.equal(s.transfers[0].code, code);
  assert.throws(() =>
    act.requestChange(s, { transferId, kind: "replace", beneficiary: "A", reason: "Erreur" }, manager),
  );
  act.requestChange(
    s,
    { transferId, kind: "name", beneficiary: "Aminata Camara", reason: "Faute" },
    origin,
  );
  const second = { transferId, code, amount: 3_000_000, identityChecked: true };
  await assert.rejects(act.payTransfer(s, second, manager));
  const decision = { transferId, approve: true, samePerson: true, reason: "Vérification" };
  assert.throws(() => act.decideChange(s, decision, manager), /concorde/);
  act.decideChange(s, { ...decision, ...doc }, manager);
  assert.equal(s.transfers[0].code, code);
  await assert.rejects(act.payTransfer(s, second, manager), /pièce/);
  await act.payTransfer(s, { ...second, ...doc }, manager);
  assert.equal(s.cash.main, 2_000_000);
  assert.equal(records[0].snapshot.beneficiary, "Aminata");
  assert.equal(records[1].snapshot.beneficiary, "Aminata Camara");
  assert.equal(records[0].snapshot.remaining, 3_000_000);
  assert.notEqual(records[0].hash, records[1].hash);
  assert.notEqual(records[0].ref, records[1].ref);
});

test("le correspondant retrouve la demande refusée, sa décision et le transfert d’origine", async (t) => {
  snapshots(t);
  for (const [request, label] of [
    [{ kind: "replace", beneficiary: "Fatou" }, "Remplacement du bénéficiaire refusé"],
    [{ kind: "name", beneficiary: "Aminata Camara" }, "Correction du nom refusée"],
    [{ kind: "amount", total: 850_000 }, "Correction du montant refusée"],
    [{ kind: "cancel" }, "Annulation du solde refusée"],
  ]) {
    const s = fixture();
    const { id: transferId, code } = act.collectTransfer(s, payload, origin);
    if (request.kind === "name") {
      // Before payment a spelling correction is immediate, without a decision.
      await act.payTransfer(s, { transferId, code, ...doc, amount: 400_000, agreement: true }, manager);
    }
    const view = () => correspondentView(s, s.members[0], "titulaire").transfers[0];
    const before = view();
    act.requestChange(s, { transferId, ...request, reason: "Demande" }, origin);
    assert.equal(view().canReveal, false);
    act.decideChange(s, { transferId, approve: false, reason: "Décision fictive" }, manager);
    const { history, ...after } = view();
    const { history: previous, ...initial } = before;
    assert.deepEqual(after, initial);
    assert.equal(s.transfers[0].code, code);
    assert.equal(history.length, previous.length + 2);
    assert.deepEqual(history.at(-1), {
      at: manager.now, actor: manager.actorName, label, reason: "Décision fictive",
    });
  }
});

test("une levée de suspension, une approbation et un ancien événement ne deviennent pas des refus", () => {
  const s = fixture();
  const { id: transferId } = act.collectTransfer(s, payload, origin);
  const transfer = s.transfers[0];
  transfer.history.push({ label: "Suspension levée", at: manager.now, actor: manager.actorName });
  act.requestChange(s, { transferId, kind: "hold", reason: "Contrôle" }, manager);
  act.decideChange(s, { transferId, approve: false, reason: "Vérifié" }, manager);
  act.requestChange(s, { transferId, kind: "replace", beneficiary: "Fatou", reason: "Erreur" }, origin);
  act.decideChange(s, { transferId, approve: true, reason: "Accord" }, manager);
  const { history, beneficiary } = correspondentView(s, s.members[0], "titulaire").transfers[0];
  assert.equal(beneficiary, "Fatou");
  assert.deepEqual(history.slice(-6).map((row) => row.label), [
    "Suspension levée", "Paiement suspendu", "Suspension levée",
    "Paiement suspendu", "Aminata → Fatou", "Demande approuvée",
  ]);
});

test("conversions sur multiples et arrondi cumulé des avances", () => {
  const s = fixture();
  const transfer = (p) => act.collectTransfer(s, { ...payload, ...p }, origin);
  assert.equal(transfer({ amount: 10_000_000, currency: "GNF" }).total, 606_000);
  assert.equal(s.transfers[0].companyShare, 9_938_400);
  assert.equal(s.private.terms[transfer({ amount: 606_100 }).id].gross, 10_000_700);
  assert.equal(s.private.terms[transfer({ amount: 600_000 }).id].gross, 9_900_000);
  const { id: transferId } = transfer({ advance: true });
  const tranches = [];
  for (let i = 0; i < 3; i++) {
    const before = s.members[0].gnf;
    act.repayAdvance(s, { transferId, amount: 5_500_000 }, origin);
    tranches.push(s.members[0].gnf - before);
  }
  assert.deepEqual(tranches, [5_466_666, 5_466_667, 5_466_667]);
  assert.equal(s.advances[0].due, 0);
  assert.throws(() => act.repayAdvance(s, { transferId, amount: 1 }, origin));
});

test("couverture immédiate des pertes, sans crédit en double", () => {
  const s = fixture();
  const loss = { ...payload, clientRate: 16.3, advance: true };
  assert.throws(() => act.collectTransfer(s, { ...loss, coverage: 99_999 }, origin), /perte/);
  assert.equal(s.transfers.length, 0);
  const { id: transferId } = act.collectTransfer(s, { ...loss, coverage: 100_000 }, origin);
  const balances = () => [s.members[0].gnf, s.advances[0].due];
  assert.deepEqual(balances(), [100_000, 16_300_000]);
  act.repayAdvance(s, { transferId, amount: 8_300_000 }, origin);
  assert.deepEqual(balances(), [8_400_000, 8_000_000]);
  act.repayAdvance(s, { transferId, amount: 8_000_000 }, origin);
  assert.deepEqual(balances(), [16_400_000, 0]);
});

test("un impayé ne bloque pas le reliquat et un paiement tardif ne recrédite pas l’entreprise", async (t) => {
  snapshots(t);
  const s = fixture();
  const { id: transferId, code } = act.collectTransfer(s, { ...payload, advance: true }, origin);
  const payment = { transferId, code, ...doc };
  await act.payTransfer(s, { ...payment, amount: 400_000, agreement: true }, manager);
  act.repayAdvance(s, { transferId, amount: 8_250_000 }, origin);
  act.reportDefault(s, { transferId }, origin);
  await act.payTransfer(s, { ...payment, amount: 600_000 }, manager);
  assert.equal(s.advances[0].due, 8_200_000);
  act.coverAdvance(s, { transferId, amount: 8_200_000 }, origin);
  act.repayAdvance(s, { transferId, amount: 8_250_000 }, origin);
  assert.equal(s.members[0].gnf, 16_400_000);
  assert.equal(s.advances[0].due, 0);
});

test("annulation d’avance, suspension et restitution du trop-perçu par le seul correspondant d’origine", async (t) => {
  snapshots(t);
  const s = fixture();
  const { id: transferId, code } = act.collectTransfer(s, { ...payload, advance: true }, origin);
  await act.payTransfer(s, { transferId, code, ...doc, amount: 400_000, agreement: true }, manager);
  act.repayAdvance(s, { transferId, amount: 8_250_000 }, origin);
  const request = { transferId, kind: "cancel", reason: "Client" };
  act.requestChange(s, request, origin);
  assert.equal(s.refunds.length, 0);
  act.decideChange(s, { ...request, approve: false }, manager);
  assert.equal(s.transfers[0].code, code);
  act.decideChange(s, { ...request, approve: true }, manager);
  assert.equal(s.transfers[0].status, "cancelled");
  assert.equal(reserves(s).reserved, 1_640_000);
  await assert.rejects(act.refundTransfer(s, { transferId }, { ...origin, memberId: "ousmane" }));
  await act.refundTransfer(s, { transferId }, origin);
  await assert.rejects(act.refundTransfer(s, { transferId }, origin));
  assert.equal(s.members[0].gnf, 6_560_000);
  assert.equal(s.receipts.length, 2);
  assert.equal(s.advances[0].due, 0);
});

test("régularisation motivée d’un trop-versé, sans écraser le paiement initial", async (t) => {
  snapshots(t);
  const s = fixture();
  const { id: transferId, code } = act.collectTransfer(s, { ...payload, amount: 5_000_000 }, origin);
  await act.payTransfer(s, { transferId, code, ...doc, amount: 3_000_000, agreement: true }, manager);
  const request = { transferId, kind: "amount", total: 2_500_000, reason: "Montant erroné" };
  act.requestChange(s, request, origin);
  act.decideChange(s, { ...request, approve: true }, manager);
  assert.equal(s.incidents[0].amount, 500_000);
  act.resolveOverpayment(
    s,
    { transferId, kind: "recovery", amount: 300_000, reason: "Retour en caisse" },
    manager,
  );
  assert.equal(s.incidents[0].remaining, 200_000);
  act.resolveOverpayment(
    s,
    { transferId, kind: "loss", amount: 200_000, reason: "Perte confirmée" },
    manager,
  );
  assert.equal(s.incidents[0].remaining, 0);
  assert.equal(s.cash.main, 2_300_000);
  assert.equal(s.receipts[0].amount, 3_000_000);
});

test("un code Akera historique reste valide sans recrédit de la collecte", () => {
  const s = fixture();
  const row = {
    _id: randomUUID(),
    correspondentMembership: "moussa",
    payoutCurrency: "FCFA",
    payoutAmount: 1_000_000,
    transactionCode: "TX-98765432",
    currency: "GNF",
    amount: 16_400_000,
    customerName: "Ibrahim",
    beneficiaryName: "Aminata",
    status: "pending",
  };
  importCollections(s, [row], manager);
  importCollections(s, [row], manager);
  assert.equal(s.transfers.length, 1);
  assert.equal(s.transfers[0].code, row.transactionCode);
  assert.equal(s.members[0].gnf, 0);
});

test("reprise détaillée, une décision par versement incomplet avant le déblocage", () => {
  const s = fixture();
  const installments = [
    { at: "2026-10-07", actor: "Fatou", amount: 1_500_000, reference: "R-32" },
    { at: "2026-10-08", actor: "Bréhima", amount: 500_000, reference: "R-33" },
  ];
  const transfers = [{ ...old, installments }];
  assert.throws(() =>
    initializePayments(fixture(), { transfers: [{ ...old, installments, paid: 1_000_000 }] }, manager),
  );
  initializePayments(s, { transfers }, manager);
  const t = s.transfers[0];
  const verify = (i) =>
    act.verifyTransfer(
      s,
      {
        transferId: t.id,
        reference: installments[i].reference,
        proofs: [{ reference: "pièce " + i, original: true, amount: installments[i].amount }],
      },
      manager,
    );
  assert.throws(() => verify(1));
  verify(0);
  assert.equal(t.status, "verify");
  assert.equal(t.code, undefined);
  verify(1);
  assert.equal(t.status, "partial");
  assert.equal(t.paid, 2_000_000);
  assert.equal(t.shareable, true);
  assert.equal(s.receipts.length, 0);
  assert.equal(s.cash.main, 5_000_000);
});

test("remboursement repris, aucune réduction avant la restitution réelle", async (t) => {
  snapshots(t);
  const s = fixture();
  s.members[0].gnf = 82_000_000;
  initializePayments(
    s,
    {
      transfers: [{ ...old, proof: "Ancien registre" }],
      paymentRefunds: [{ at: "2026-10-08", externalRef: old.externalRef, amount: 49_200_000 }],
    },
    manager,
  );
  const row = s.transfers[0];
  assert.equal(row.status, "cancelled");
  assert.equal(row.companyShare, 82_000_000);
  assert.equal(reserves(s).reserved, 49_200_000);
  await act.refundTransfer(s, { transferId: row.id }, origin);
  assert.equal(row.companyShare, 32_800_000);
  assert.equal(s.members[0].gnf, 32_800_000);
});
