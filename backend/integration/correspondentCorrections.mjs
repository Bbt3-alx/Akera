import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";

import AccountOperation from "../models/AccountOperation.js";
import AuditLog from "../models/AuditLog.js";
import Company from "../models/Company.js";
import CompanyCashMovement from "../models/CompanyCashMovement.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import Collection from "../models/CorrespondentCollection.js";
import Delivery from "../models/CorrespondentDelivery.js";
import Modification from "../models/CorrespondentModificationRequest.js";
import LedgerEntry from "../models/LedgerEntry.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import {
  cancelCorrespondentCollection, confirmCorrespondentCollection, createCorrespondentCollection,
} from "../services/correspondentCollection.service.js";
import {
  cancelCorrespondentDeliveryById, confirmCorrespondentDeliveryById, createCorrespondentDelivery,
} from "../services/correspondentDelivery.service.js";
import {
  approveCorrespondentModificationRequest, createCorrespondentCollectionModificationRequest,
  createCorrespondentDeliveryModificationRequest,
} from "../services/correspondentModificationRequest.service.js";
import { getAccountBalance } from "../services/ledger.service.js";
import { serializeCorrespondentDelivery } from "../serializers/correspondentDelivery.serializer.js";
import { serializeCorrespondentCollection } from "../serializers/correspondentCollection.serializer.js";
import { confirmCorrespondentDelivery } from "../services/correspondentDelivery.service.js";

let replica;
const id = () => new mongoose.Types.ObjectId();

before(async () => {
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
});

after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

async function fixture() {
  const company = await Company.create({
    name: "Test", code: String(id()), address: "Test", contact: "Test",
    baseCurrency: "FCFA", manager: id(),
  });
  const companyId = company._id;
  const scope = { company: companyId };
  const [manager, partner] = await CompanyMembership.create([
    { ...scope, user: company.manager, role: "manager", currency: "FCFA" },
    { ...scope, user: id(), role: "partner", currency: "GNF" },
  ]);
  const actor = (m) => ({ companyId, membershipId: m._id, role: m.role, userId: m.user });
  const mgr = actor(manager);
  const corr = actor(partner);
  await CompanyExchangeRate.create({
    ...scope, rate: 82000, from: "FCFA", to: "GNF", setBy: manager.user,
  });
  const deposit = (values = {}) => createCompanyCashDeposit({
    ...mgr, payload: { amount: 50_000_000, currency: "FCFA", method: "cash", idempotencyKey: "fund", ...values },
  });
  await deposit();
  const collection = await createCorrespondentCollection({
    ...corr, payload: { amount: 328_000_000, currency: "GNF", beneficiaryName: "Test", idempotencyKey: "tx" },
  });
  const payment = { ...mgr, collectionCode: collection.transactionCode,
    confirmationVersion: serializeCorrespondentCollection(collection).confirmationVersion };
  const delivery = (amount) => createCorrespondentDelivery({
    ...mgr, payload: {
      amount, currency: "GNF", correspondentMembershipId: partner.id,
      beneficiaryName: "Test", idempotencyKey: String(id()),
    },
  });
  const edit = (requestedValues) => createCorrespondentCollectionModificationRequest({
    ...corr, collectionId: collection._id, payload: { requestedValues, reason: "Correction" },
  });
  const resize = (target, amount) => createCorrespondentDeliveryModificationRequest({
    ...corr, deliveryId: target._id, payload: { requestedValues: { amount }, reason: "Correction" },
  });
  const approve = (request) => approveCorrespondentModificationRequest({ ...mgr, requestId: request._id });
  async function balances(held, reserved, cash = 50_000_000) {
    const member = await CompanyMembership.findById(partner._id);
    assert.equal(member.balance, held);
    assert.equal(member.reservedBalance, reserved);
    assert.equal((await Company.findById(companyId)).balance, cash);
    assert.equal(await getAccountBalance({ companyId, accountCode: "COMPANY_CASH", currency: "FCFA" }), cash);
    const gnf = { companyId, currency: "GNF" };
    assert.equal(await getAccountBalance({ ...gnf, accountCode: "CASH_HELD_BY_CORRESPONDENT" }), held);
    assert.equal(0 - await getAccountBalance({
      ...gnf, accountCode: "PARTNER_BALANCE", membershipId: partner._id,
    }), held);
  }
  return { scope, mgr, corr, deposit, collection, payment, delivery, edit, resize, approve, balances };
}

for (const byId of [true, false]) {
  test("27E.7 withdrawal checks the reviewed version by " + (byId ? "ID" : "code"), async () => {
    const f = await fixture();
    const d = await f.delivery(100_000_000);
    const confirm = (confirmationVersion) => byId
      ? confirmCorrespondentDeliveryById({ ...f.corr, deliveryId: d._id, confirmationVersion })
      : confirmCorrespondentDelivery({ ...f.corr, deliveryCode: d.deliveryCode, confirmationVersion });
    const version = serializeCorrespondentDelivery(d).confirmationVersion;
    await f.approve(await f.resize(d, 150_000_000));
    const journal = await LedgerEntry.find(f.scope).lean();
    await assert.rejects(confirm(version), { statusCode: 409, errorCode: "CONFIRMATION_STALE" });
    await assert.rejects(confirm(undefined), { statusCode: 409 });
    await f.balances(328_000_000, 150_000_000);
    assert.deepEqual(await LedgerEntry.find(f.scope).lean(), journal);
    const fresh = await Delivery.findById(d._id);
    assert.equal(fresh.status, "pending");
    await confirm(serializeCorrespondentDelivery(fresh).confirmationVersion);
    await f.balances(178_000_000, 0);
  });
}

test("27E.7 concurrent approval and payment cannot authorize an unseen amount", async () => {
  const f = await fixture();
  const change = await f.edit({ payoutAmount: 25_000_000 });
  const results = await Promise.allSettled([
    f.approve(change),
    confirmCorrespondentCollection(f.payment),
  ]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  const saved = await Collection.findById(f.collection._id);
  if (results[0].status === "fulfilled") {
    assert.equal(results[1].reason.errorCode, "CONFIRMATION_STALE");
    assert.equal(saved.status, "pending");
    assert.equal(saved.payoutAmount, 25_000_000);
    await f.balances(328_000_000, 0);
  } else {
    assert.equal(results[0].reason.statusCode, 409);
    assert.equal(saved.status, "paid");
    assert.equal(saved.payoutAmount, 20_000_000);
    await f.balances(328_000_000, 0, 30_000_000);
  }
});

test("a request opened before payment cannot rewrite a paid collection", async () => {
  const f = await fixture();
  const request = await f.edit({ payoutAmount: 25_000_000 });
  await confirmCorrespondentCollection(f.payment);
  await assert.rejects(f.approve(request), { statusCode: 409 });
  await assert.rejects(f.edit({ amount: 300_000_000 }), { statusCode: 409 });
  const saved = await Collection.findById(f.collection._id);
  assert.equal(saved.status, "paid");
  assert.equal(saved.payoutAmount, 20_000_000);
  assert.equal((await Modification.findById(request._id)).status, "pending");
  await f.balances(328_000_000, 0, 30_000_000);
});

test("an approved pending payout change affects cash only when paid and cannot be replayed", async () => {
  const f = await fixture();
  const request = await f.edit({ payoutAmount: 25_000_000 });
  await f.approve(request);
  await assert.rejects(f.approve(request), { errorCode: "CORRESPONDENT_MODIFICATION_REQUEST_NOT_FOUND" });
  await f.balances(328_000_000, 0);
  assert.equal(await LedgerEntry.countDocuments(f.scope), 4);
  const fresh = await Collection.findById(f.collection._id);
  await confirmCorrespondentCollection({ ...f.payment,
    confirmationVersion: serializeCorrespondentCollection(fresh).confirmationVersion });
  await f.balances(328_000_000, 0, 25_000_000);
  assert.equal(await LedgerEntry.countDocuments(f.scope), 6);
});

test("a corrected collection posts only the difference and cancels to zero", async () => {
  const f = await fixture();
  const original = await LedgerEntry.find(f.scope).sort({ _id: 1 }).lean();
  await f.approve(await f.edit({ amount: 300_000_000 }));
  await f.balances(300_000_000, 0);
  const adjustment = await AccountOperation.findOne({ ...f.scope, type: "withdrawal" });
  assert.equal(adjustment.amount, 28_000_000);
  assert.ok(adjustment.linkedCorrespondentCollection.equals(f.collection._id));
  assert.equal(adjustment.ledgerEntries.length, 2);
  const ids = original.map((row) => row._id);
  assert.deepEqual(await LedgerEntry.find({ _id: { $in: ids } }).sort({ _id: 1 }).lean(), original);
  await cancelCorrespondentCollection(f.payment);
  await f.balances(0, 0);
  await assert.rejects(f.edit({ amount: 310_000_000 }), { statusCode: 409 });
});

test("only one competing approval can change the same original amounts", async () => {
  const f = await fixture();
  const a = await f.edit({ amount: 330_000_000 });
  const b = await f.edit({ amount: 340_000_000 });
  const results = await Promise.allSettled([f.approve(a), f.approve(b)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.statusCode, 409);
  assert.equal(await AuditLog.countDocuments({
    companyId: f.mgr.companyId, action: "CORRESPONDENT_MODIFICATION_REQUEST_APPROVE",
  }), 1);
  await f.balances(results[0].status === "fulfilled" ? 330_000_000 : 340_000_000, 0);
});

test("a correction cannot spend reserved funds or relabel existing money", async () => {
  const f = await fixture();
  await f.delivery(310_000_000);
  await assert.rejects(f.approve(await f.edit({ amount: 300_000_000 })), { statusCode: 409 });
  await assert.rejects(f.edit({ currency: "FCFA" }), { statusCode: 409 });
  await assert.rejects(f.edit({ payoutCurrency: "GNF" }), { statusCode: 409 });
  assert.equal((await Collection.findById(f.collection._id)).amount, 328_000_000);
  await f.balances(328_000_000, 310_000_000);
});

test("shrinking a delivery releases the difference and preserves unrelated reservations", async () => {
  const f = await fixture();
  const d = await f.delivery(100_000_000);
  const other = await f.delivery(5_000_000);
  await f.approve(await f.resize(d, 60_000_000));
  await f.balances(328_000_000, 65_000_000);
  const stale = await f.resize(d, 70_000_000);
  await confirmCorrespondentDeliveryById({ ...f.corr, deliveryId: d._id,
    confirmationVersion: serializeCorrespondentDelivery(await Delivery.findById(d._id)).confirmationVersion });
  await assert.rejects(f.approve(stale), { statusCode: 409 });
  await f.balances(268_000_000, 5_000_000);
  await cancelCorrespondentDeliveryById({ ...f.mgr, deliveryId: other._id });
  await f.balances(268_000_000, 0);
});

test("growing a delivery requires only the delta to be available and cancellation releases it", async () => {
  const f = await fixture();
  const d = await f.delivery(100_000_000);
  await assert.rejects(f.approve(await f.resize(d, 329_000_000)), { statusCode: 409 });
  assert.equal((await Delivery.findById(d._id)).amount, 100_000_000);
  await f.approve(await f.resize(d, 328_000_000));
  await f.balances(328_000_000, 328_000_000);
  await cancelCorrespondentDeliveryById({ ...f.mgr, deliveryId: d._id });
  await f.balances(328_000_000, 0);
});

test("a failed request audit cannot leave an unreported pending modification", async () => {
  const f = await fixture();
  const db = mongoose.connection.db;
  const collMod = AuditLog.collection.name;
  await db.command({ collMod, validator: { companyId: { $ne: f.mgr.companyId } } });
  try {
    await assert.rejects(f.edit({ payoutAmount: 24_000_000 }), { code: 121 });
    assert.equal(await Modification.countDocuments(f.scope), 0);
  } finally {
    await db.command({ collMod, validator: {} });
  }
});

test("failed approval audit rolls back the target, balances, adjustment and decision", async () => {
  const f = await fixture();
  const request = await f.edit({ amount: 300_000_000 });
  const db = mongoose.connection.db;
  const collMod = AuditLog.collection.name;
  await db.command({ collMod, validator: { companyId: { $ne: f.mgr.companyId } } });
  try {
    await assert.rejects(f.approve(request), { code: 121 });
    assert.equal((await Collection.findById(f.collection._id)).amount, 328_000_000);
    assert.equal((await Modification.findById(request._id)).status, "pending");
    assert.equal(await AccountOperation.countDocuments(f.scope), 1);
    assert.equal(await LedgerEntry.countDocuments(f.scope), 4);
    await f.balances(328_000_000, 0);
  } finally {
    await db.command({ collMod, validator: {} });
  }
  await f.approve(request);
  await f.balances(300_000_000, 0);
});

test("cash retries compare normalized deposit details and never re-credit the company", async () => {
  const f = await fixture();
  const first = await f.deposit();
  const replay = await f.deposit({ method: " cash ", reference: " ", note: null });
  assert.ok(first._id.equals(replay._id));
  for (const change of [
    { amount: 12_000_000 }, { currency: "GNF" }, { method: "bank" }, { reference: "X" }, { note: "X" },
  ]) {
    await assert.rejects(f.deposit(change), { statusCode: 409, errorCode: "IDEMPOTENCY_KEY_CONFLICT" });
  }
  assert.equal(await CompanyCashMovement.countDocuments(f.scope), 1);
  await f.balances(328_000_000, 0);
});

test("two different cash deposits racing on one key have a single winner", async () => {
  const f = await fixture();
  const results = await Promise.allSettled([12_000_000, 15_000_000].map((amount) =>
    f.deposit({ amount, idempotencyKey: "same" })));
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.errorCode, "IDEMPOTENCY_KEY_CONFLICT");
  assert.equal(await CompanyCashMovement.countDocuments(f.scope), 2);
  await f.balances(328_000_000, 0, results[0].status === "fulfilled" ? 62_000_000 : 65_000_000);
});
