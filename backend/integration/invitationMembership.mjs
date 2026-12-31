import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import AuditLog from "../models/AuditLog.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyInvitation from "../models/CompanyInvitation.js";
import CompanyMembership from "../models/CompanyMembership.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import transactions from "../routes/transactionRoute.js";
import { generateAccessToken } from "../utils/generateToken.js";
import { partnerReference } from "../utils/partnerReference.js";

const app = express();
const route = "/company-invitations";
let replica;
before(async () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.MAILTRAP_TOKEN = "unused-local-test";
  delete process.env.AKERA_TEST_SESSION_SECONDS;
  const { default: invitations } = await import("../routes/companyInvitationRoute.js");
  const { default: auth } = await import("../routes/auth.route.js");
  app.use(express.json());
  app.use(route, invitations);
  app.use("/transactions", transactions);
  app.use("/auth", auth);
  app.use(errorHandler);
  replica = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 90_000 }],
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

async function actor() {
  const user = await User.create({
    firstName: "Awa", lastName: "Test", email: randomUUID() + "@example.test",
    isVerified: true, password: randomBytes(24).toString("hex"),
  });
  const token = generateAccessToken(user);
  const call = (company, method = "get", path = route) => {
    const req = request(app)[method](path).set("Authorization", "Bearer " + token);
    return company ? req.set("x-company-id", company.id) : req;
  };
  return { user, call };
}

async function tenant(manager = null) {
  manager ??= await actor();
  const company = await Company.create({
    name: "Alpha", address: "Test", contact: "Test", code: randomUUID(),
    manager: manager.user._id, baseCurrency: "FCFA",
  });
  const admin = await CompanyMembership.create({
    company: company._id, user: manager.user._id, role: "manager", currency: "FCFA",
  });
  async function list(status) {
    const path = status ? route + "?status=" + status : route;
    const res = await manager.call(company, "get", path).expect(200).expect("Cache-Control", /no-store/);
    assert.doesNotMatch(res.text, /"(invitationCode|token|balance|permissions|password)":/);
    return res.body.data;
  }
  return { company, admin, manager, list };
}

async function accept({ manager, company }, person, role = "partner") {
  // Create the pending record directly. Acceptance uses the real route, without sending mail.
  const invitation = await CompanyInvitation.create({
    company: company._id, invitedBy: manager.user._id, role, email: person.user.email,
    expiresAt: new Date(Date.now() + 300_000), currency: "FCFA",
    startingBalance: role === "partner" ? 10_000 : 0,
  });
  const response = await person.call(null, "post", route + "/" + invitation.id + "/accept").expect(200);
  const membership = await CompanyMembership.findById(response.body.data.membership.id);
  return { invitation, membership };
}

test("verified members distinguish namesakes and two memberships of the same person", async () => {
  const a = await tenant();
  const b = await tenant(a.manager);
  const person = await actor();
  const one = await accept(a, person);
  const two = await accept(a, await actor());
  const three = await accept(b, person);
  await CompanyMembership.updateOne({ _id: one.membership.id }, { permissions: ["internal"] });
  const rows = await a.list();
  assert.equal(rows.length, 2);
  for (const { membership, invitation } of [one, two]) {
    const item = rows.find(i => i.id === invitation.id);
    assert.equal(item.company.id, a.company.id);
    assert.equal(item.membershipStatus, "active");
    assert.deepEqual(item.member, {
      name: "Awa Test", reference: partnerReference(membership.id), role: "partner", status: "active",
    });
  }
  const [other] = await b.list("accepted");
  assert.equal(other.company.id, b.company.id);
  assert.equal(other.member.reference, partnerReference(three.membership.id));
  assert.equal(new Set([...rows, other].map(i => i.member.reference)).size, 3);
});

test("member cards exclude private financial fields and invitation credentials", async () => {
  const a = await tenant();
  await accept(a, await actor());
  const [item] = await a.list();
  assert.equal(item.startingBalance, undefined);
  assert.deepEqual(Object.keys(item.member).sort(), ["name", "reference", "role", "status"]);
});

test("the employee reference survives a rename, with no access to invitation administration", async () => {
  const a = await tenant();
  const employee = await actor();
  await accept(a, employee, "employee");
  const [first] = await a.list();
  assert.match(first.member.reference, /^EM(-[0-9A-F]{4}){4}$/);
  await User.updateOne({ _id: employee.user.id }, { firstName: "Mina" });
  const [second] = await a.list();
  assert.deepEqual(second.member, {
    name: "Mina Test", reference: first.member.reference, role: "employee", status: "active",
  });
  await employee.call(a.company).expect(403);
});

test("the selected company and current manager membership control every read", async () => {
  const a = await tenant();
  const b = await tenant();
  await accept(b, a.manager);
  await request(app).get(route).expect(401);
  await a.manager.call(null).expect(400);
  await a.manager.call(b.company).query({ companyId: a.company.id, role: "manager" }).expect(403);
  await b.manager.call(a.company).expect(403);
  await CompanyMembership.updateOne({ _id: a.admin.id }, { status: "suspended" });
  await a.manager.call(a.company).expect(403);
});

const corruptions = {
  missing: () => ({ membership: null }),
  malformed: () => ({ membership: "malformed" }),
  orphaned: () => ({ membership: new mongoose.Types.ObjectId() }),
  "wrong company": async ({ person }) => ({ membership: (await accept(await tenant(), person)).membership._id }),
  "same name, different account": async ({ membership }) => {
    await CompanyMembership.updateOne({ _id: membership.id }, { user: (await actor()).user._id });
  },
  "no remaining user": async ({ membership }) => {
    await CompanyMembership.updateOne({ _id: membership.id }, { user: new mongoose.Types.ObjectId() });
  },
  "an unconfirmed membership": async ({ membership }) => {
    await CompanyMembership.updateOne({ _id: membership.id }, { status: "invited" });
  },
  "missing acceptance date": () => ({ acceptedAt: null }),
  "different inviter": () => ({ invitedBy: new mongoose.Types.ObjectId() }),
  "different role": () => ({ role: "employee" }),
};

for (const [label, corrupt] of Object.entries(corruptions)) {
  test("no inferred membership for an accepted invitation with " + label, async () => {
    const a = await tenant();
    const person = await actor();
    const { membership, invitation } = await accept(a, person);
    const changes = await corrupt({ person, membership });
    if (changes) {
      await CompanyInvitation.collection.updateOne({ _id: invitation._id }, { $set: changes });
    }
    const snapshot = () => CompanyInvitation.findById(invitation.id).lean();
    const previous = await snapshot();
    const [item] = await a.list();
    assert.equal(item.status, "accepted");
    assert.equal(item.member, undefined);
    assert.equal(item.membershipStatus, undefined);
    assert.deepEqual(await snapshot(), previous);
    assert.equal(await CompanyMembership.countDocuments({ company: a.company.id }), 2);
  });
}

test("duplicate accepted links in one company leave both invitations unconfirmed", async () => {
  const a = await tenant();
  const { membership, invitation } = await accept(a, await actor());
  const { email, company, invitedBy, role, expiresAt } = invitation;
  await CompanyInvitation.create({
    email, company, invitedBy, role, expiresAt, membership: membership.id,
    status: "accepted", acceptedAt: new Date(),
  });
  const rows = await a.list("accepted");
  assert.equal(rows.length, 2);
  assert.ok(rows.every(item => !item.member && !item.membershipStatus));
});

test("an existing session loses only its suspended company and preserves pending financial evidence", async () => {
  const a = await tenant();
  const b = await tenant();
  const person = await actor();
  const { invitation, membership } = await accept(a, person);
  await accept(b, person);
  await CompanyExchangeRate.create({
    company: a.company.id, rate: 82_000, from: "FCFA", to: "GNF", setBy: a.manager.user.id,
  });
  const payment = {
    approval: { rate: 82_000, partnerCurrency: "FCFA", partnerAmount: 5_000 },
    inputAmount: 5_000, inputCurrency: "FCFA", beneficiaryName: "Test", idempotencyKey: randomUUID(),
  };
  await person.call(a.company, "post", "/transactions").send(payment).expect(201);
  const scope = { company: a.company.id };
  const pending = await Transaction.findOne(scope).lean();
  const ledger = await LedgerEntry.find(scope).sort({ _id: 1 }).lean();
  assert.equal(pending.status, "pending");
  assert.equal(ledger.length, 4);
  assert.equal((await CompanyMembership.findById(membership.id)).balance, 5_000);
  // An existing state injected in the disposable database, not a suspension endpoint.
  await CompanyMembership.updateOne({ _id: membership.id }, { status: "suspended" });
  const result = await person.call(null, "get", "/auth/me").expect(200);
  assert.deepEqual(result.body.data.memberships.map(m => m.companyId), [b.company.id]);
  const fresh = { ...payment, idempotencyKey: randomUUID() };
  await person.call(a.company, "post", "/transactions").send(fresh).expect(403);
  await person.call(a.company, "get", "/transactions").expect(403);
  await person.call(b.company, "get", "/transactions").expect(200);
  await a.manager.call(a.company, "post", route + "/" + invitation.id + "/revoke").expect(404);
  const [item] = await a.list();
  assert.equal(item.status, "accepted");
  assert.equal(item.membershipStatus, "suspended");
  assert.equal(item.member.status, "suspended");
  assert.equal(item.member.reference, partnerReference(membership.id));
  assert.equal((await CompanyMembership.findById(membership.id)).balance, 5_000);
  assert.deepEqual(await Transaction.find(scope).lean(), [pending]);
  assert.deepEqual(await LedgerEntry.find(scope).sort({ _id: 1 }).lean(), ledger);
  assert.equal(await Receipt.countDocuments(scope), 0);
  assert.equal(await AuditLog.countDocuments({ companyId: a.company.id, action: "TRANSACTION_CREATE" }), 1);
});
