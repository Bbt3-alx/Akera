import assert from "node:assert/strict";
import { test } from "node:test";
import { blankState } from "../manager/core.js";
import { mobileActions as actions, mobileView } from "../manager/mobileMoney.js";
import { paymentActions } from "../manager/payments.js";
import { policy, counterPolicy } from "../manager/commands.js";
import { authorizeLocal } from "../manager/delegation.js";
import { receiptPdf } from "../manager/paymentsReceipt.js";
import { mobileReceipt } from "../manager/mobileReceipt.js";

const operator = {
  memberId: "manager",
  role: "manager",
  actorName: "Guichet test",
  now: "2027-01-02T10:00:00.000Z",
};
const holder = {
  ...operator,
  role: "correspondent",
  memberId: "point",
  correspondentWorkspace: true,
  pinVerified: true,
};
const phone = "+223 00 00 00 00";
const request = {
  client: "Client fictif",
  amount: 100_000,
  phone,
  provider: "orange",
  expectedRate: 16.4,
  clientRate: 16.5,
};
const desk = {
  kind: "deposit",
  amount: 1000,
  phone,
  provider: "orange",
  operatorRef: "OP-TEST-07",
};

function book() {
  const s = blankState();
  s.companyName = "Entreprise de test";
  s.settings.rate = 16.4;
  s.cost = 16.2;
  s.cash.main = 250_000;
  s.members.push({
    id: holder.memberId,
    role: "correspondent",
    status: "active",
    name: "Point A",
    gnf: 0,
  });
  s.private.clientRates = { point: 16.5 };
  return s;
}

test("les droits Transfert, Rapports et Gestion restent distincts pour Mobile Money", () => {
  const s = book();
  const viewer = {
    owner: s.members[0],
    memberId: "point",
    member: { id: "a" },
    permissions: ["reports"],
  };
  for (const key of ["confirmMobile", "postMobile", "rejectMobile"]) {
    assert.deepEqual(policy(key).roles, ["manager"]);
    assert.throws(() => counterPolicy(key), { statusCode: 403 });
    assert.throws(() => authorizeLocal(s, viewer, key, {}), { statusCode: 403 });
  }
  assert.deepEqual(counterPolicy("requestMobile").roles, ["correspondent"]);
  assert.throws(() => authorizeLocal(s, viewer, "requestMobile", {}), { statusCode: 403 });
  assert.equal(mobileView(s, "point", viewer).operations.length, 0);
});

test("numéro, montant, taux et opérateur sont contrôlés avant toute collecte", () => {
  const s = book();
  const before = structuredClone(s);
  for (const invalid of [
    { provider: "unknown" },
    { amount: 0 },
    { amount: 1.1 },
    { amount: Number.MAX_SAFE_INTEGER + 1 },
    { phone: "123" },
    { phone: "tel:00000000" },
    { phone: "1".repeat(16) },
    { kind: "withdrawal" },
    { client: " " },
    { advance: true },
    { expectedRate: 14 },
    { clientRate: 17 },
    { currency: "GNF" },
  ]) {
    assert.throws(() => actions.requestMobile(s, { ...request, ...invalid }, holder));
    assert.deepEqual(s, before);
  }
});

test("le dépôt exclut les circuits parallèles de paiement et de correction", async () => {
  const s = book();
  const { id, transferId } = actions.requestMobile(s, request, holder);
  const [row] = s.mobileMoney.operations;
  assert.equal(row.phone, "+22300000000");
  assert.equal(row.gross, undefined);
  assert.equal(mobileView(s, "point").operations[0].gross, 1_650_000);
  assert.equal(mobileView(s, "autre").operations.length, 0);
  assert.equal(s.transfers[0].code, undefined);
  const before = structuredClone(s);
  await assert.rejects(paymentActions.payTransfer(s, { transferId, amount: 1 }, operator));
  assert.throws(() => paymentActions.requestChange(s, { transferId, kind: "name" }, holder));
  assert.throws(() =>
    paymentActions.decideChange(s, { transferId, kind: "cancel", approve: true }, operator),
  );
  await assert.rejects(actions.confirmMobile(s, { id, operatorRef: "" }, operator));
  assert.deepEqual(s, before);
  await actions.confirmMobile(s, { id, operatorRef: "OP-TEST-01", amount: 1 }, operator);
  assert.equal(s.cash.main, 150_000);
  assert.equal(s.payments[0].margin, 20_000);
  assert.equal(s.receipts[0].amount, 100_000);
  assert.deepEqual(await receiptPdf(s, row.ref), await mobileReceipt(s, id));
  assert.throws(() => actions.rejectMobile(s, { id, reason: "Test" }, operator), {
    statusCode: 409,
  });
});

test("une référence de guichet ne peut pas servir deux fois chez le même opérateur", async () => {
  const s = book();
  actions.postMobile(s, desk, operator);
  const { id } = actions.requestMobile(s, request, holder);
  const before = structuredClone(s);
  const operatorRef = " op- test-07  ";
  assert.throws(
    () => actions.postMobile(s, { ...desk, operatorRef, kind: "withdrawal" }, operator),
    { statusCode: 409 },
  );
  await assert.rejects(actions.confirmMobile(s, { id, operatorRef }, operator), {
    statusCode: 409,
  });
  assert.deepEqual(s, before);
  actions.postMobile(s, { ...desk, provider: "wave" }, operator);
  assert.equal(s.cash.main, 252_000);
});

test("une caisse insuffisante laisse le dépôt en attente sans preuve ni débit", async () => {
  const s = book();
  s.cash.main = request.amount - 1;
  const { id } = actions.requestMobile(s, request, holder);
  const before = structuredClone(s);
  await assert.rejects(actions.confirmMobile(s, { id, operatorRef: "OP-TEST-01" }, operator), {
    statusCode: 409,
  });
  assert.deepEqual(s, before);
  assert.equal(s.receipts.length, 0);
  assert.equal(s.payments.length, 0);
});

test("une perte interdit la délégation et impose une couverture explicite du titulaire", () => {
  const s = book();
  s.private.clientRates.point = 16;
  const terms = { ...request, clientRate: 16 };
  assert.throws(() => actions.requestMobile(s, terms, { ...holder, delegated: true }));
  assert.throws(() => actions.requestMobile(s, terms, holder));
  assert.equal(s.transfers.length, 0);
  actions.requestMobile(s, { ...terms, coverage: 40_000, acceptLoss: true }, holder);
  assert.equal(s.members[0].gnf, 1_640_000);
  assert.equal(mobileView(s, "point").operations[0].gross, 1_600_000);
});
