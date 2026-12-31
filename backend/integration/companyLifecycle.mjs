import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { after, before, test } from "node:test";
import express from "express";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import CompanyBranding from "../models/CompanyBranding.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyInvitation from "../models/CompanyInvitation.js";
import CompanyMembership from "../models/CompanyMembership.js";
import { CompanyFinanceArchive, CompanyRecovery, CompanyMandate } from "../models/CompanyRecovery.js";
import MembershipReturn from "../models/MembershipReturn.js";
import AuditLog from "../models/AuditLog.js";
import User from "../models/User.js";
import Transaction from "../models/Transaction.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import { runRecovery } from "../services/companyRecovery.service.js";
import { processFrozenCompany } from "../services/companyLifecycle.service.js";
import { payTransactionService } from "../services/transaction.service.js";
import { upsertCompanyExchangeRate } from "../services/companyExchangeRate.service.js";
import { writeJournalEntries } from "../services/ledger.service.js";
import { generateAccessToken } from "../utils/generateToken.js";
import { startLifecycleLab } from "./support/companyLifecycleLab.mjs";
import memberships from "../routes/membershipRoute.js";
import recovery from "../routes/companyRecoveryRoute.js";
import transactions from "../routes/transactionRoute.js";
import cash from "../routes/companyCashRoute.js";
import branding from "../routes/companyBrandingRoute.js";
import exchange from "../routes/companyExchangeRateRoute.js";

const app = express();
const day = 86_400_000;
const start = Date.parse("2027-01-01T00:00:00.000Z");
const end = start + 60 * day;
const campaign = randomUUID();
let lab, replSet;

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.MAILTRAP_TOKEN = "unused-local-test";
  delete process.env.AKERA_TEST_SESSION_SECONDS;
  const { default: auth } = await import("../routes/auth.route.js");
  const { default: invitations } = await import("../routes/companyInvitationRoute.js");
  app.use(express.json());
  app.use("/memberships", memberships);
  app.use("/company-recoveries", recovery);
  app.use("/transactions", transactions);
  app.use("/company/cash", cash);
  app.use("/company/branding", branding);
  app.use("/company/exchange-rate", exchange);
  app.use("/auth", auth);
  app.use("/company-invitations", invitations);
  app.use(errorHandler);
  replSet = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    instanceOpts: [{ launchTimeout: 90_000 }],
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await connect(start);
});

async function connect(now) {
  await mongoose.connect(replSet.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  lab = await startLifecycleLab({ replSet, now: new Date(now) });
}

after(async () => {
  lab?.stop();
  await mongoose.disconnect();
  await replSet?.stop();
});

const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const command = extra => ({ commandId: randomUUID(), ...extra });
const reason = "Examen du mandat terminé";
const decision = (requestId, choice = "approve") => command({
  requestId, decision: choice, reason, verified: true,
});

async function person() {
  const user = await User.create({
    firstName: "Test", lastName: "Démonstration", email: randomUUID() + "@example.test",
    password: randomBytes(24).toString("hex"), isVerified: true,
  });
  const token = generateAccessToken(user);
  function call(method, path, company) {
    const req = request(app)[method](path).set("Authorization", "Bearer " + token);
    return company ? req.set("x-company-id", company.id) : req;
  }
  return {
    id: user._id, call, user,
    get: key => call("get", "/company-recoveries/" + key),
    post: (key, body) => call("post", "/company-recoveries/" + key).send(body),
    leave: (member, last = false, payload = {}) => call("post", "/memberships/mine/" + member.id + "/leave")
      .send(command({ version: 0, confirmFreeze: last, ...payload })),
  };
}

async function join(company, user, role, balance = 0) {
  return CompanyMembership.create({ company: company.id, user: user.id, role, balance, currency: "FCFA" });
}

function payment() {
  return {
    approval: { rate: 82_000, partnerCurrency: "FCFA", partnerAmount: 1_000 },
    inputAmount: 1_000, inputCurrency: "FCFA", beneficiaryName: "Test", idempotencyKey: randomUUID(),
  };
}

function deposit(company, owner) {
  return createCompanyCashDeposit({
    companyId: company.id, userId: owner.id,
    payload: { currency: "FCFA", amount: 10_000, method: "cash", idempotencyKey: randomUUID() },
  });
}

async function setup({ owner = null, partner = null, records = false } = {}) {
  lab.setTime(start);
  owner ??= await person();
  partner ??= await person();
  const company = await Company.create({
    name: "Société Démo", contact: "Contact Test", address: "Adresse Test", baseCurrency: "FCFA",
    code: randomUUID(), manager: owner.id,
  });
  const admin = await join(company, owner, "manager");
  const account = await join(company, partner, "partner", 120_000);
  const companyId = company.id;
  const scope = { company: companyId };
  await CompanyExchangeRate.create({ ...scope, rate: 82_000, from: "FCFA", to: "GNF", setBy: owner.id });
  await writeJournalEntries({
    companyId, userId: owner.id, entries: [
      { accountCode: "OPENING_BALANCE", currency: "FCFA", debit: 120_000, credit: 0 },
      { accountCode: "PARTNER_BALANCE", currency: "FCFA", debit: 0, credit: 120_000, membership: account._id },
    ],
  });
  const send = order => partner.call("post", "/transactions", company).send(order);
  if (records) {
    await CompanyBranding.create({ ...scope, footerText: "Test", primaryColor: "#113366", logoUrl: "demo-only" });
    await deposit(company, owner);
    await send(payment()).expect(201);
    const tx = await Transaction.findOne(scope);
    await payTransactionService({ companyId, managerId: owner.id, transactionCode: tx.transactionCode });
  }
  const order = payment();
  await send(order).expect(201);
  const receipt = records ? await Receipt.findOne(scope) : null;
  if (records) assert.ok(receipt);
  return { company, companyId, scope, owner, partner, admin, account, order, send };
}

async function snapshot(f) {
  const { scope, companyId, account } = f;
  const [company, archive, partner, ledger, orders, receipts] = await Promise.all([
    Company.findById(companyId), CompanyFinanceArchive.findById(companyId), CompanyMembership.findById(account.id),
    LedgerEntry.find(scope).sort({ _id: 1 }).lean(), Transaction.find(scope).sort({ _id: 1 }).lean(),
    Receipt.find(scope).sort({ _id: 1 }).lean(),
  ]);
  assert.equal(ledger.reduce((net, row) => net + row.debit - row.credit, 0), 0);
  assert.ok(Boolean(company) !== Boolean(archive));
  return {
    partner: partner.balance, currency: partner.currency, cash: (company ?? archive).balance,
    entries: ledger.length, ledger: digest(ledger),
    orders: orders.map(t => [t.transactionCode, t.status]), transactions: digest(orders),
    receipts: receipts.length, documents: digest(receipts),
  };
}

async function freeze(f) {
  const before = await snapshot(f);
  const result = await f.owner.leave(f.admin, true).expect(200);
  const saved = await Company.findById(f.companyId);
  assert.equal(saved.status, "inactive");
  assert.equal(saved.freeze.reason, "last_manager_left");
  assert.equal(saved.freeze.frozenAt.getTime(), start);
  assert.equal(saved.freeze.deadline.getTime(), end);
  assert.equal(String(saved.freeze.actor), String(f.owner.id));
  assert.equal(saved.freeze.generation, result.body.data.frozen.generation);
  assert.equal(await CompanyMembership.countDocuments({ ...f.scope, status: "active", role: "manager" }), 0);
  assert.deepEqual(await snapshot(f), before);
  f.generation = saved.freeze.generation;
  f.before = before;
}

async function prove(f, scenario, expected, events = []) {
  const after = await snapshot(f);
  assert.deepEqual(after, f.before);
  const profile = await Company.findById(f.companyId);
  assert.equal(profile?.status ?? "retired", expected);
  const audit = await AuditLog.find({ companyId: f.companyId }).sort({ Timestamp: 1, _id: 1 }).lean();
  const relevant = audit.filter(a => ["Company", "CompanyRecovery"].includes(a.collectionName));
  assert.ok(relevant.some(a => a.details.action === "freeze"));
  for (const item of relevant) {
    assert.ok(item.details.reason && item.details.commandId && item.userId && item.targetId);
    assert.ok(item.changes.previous && item.changes.next);
    assert.equal(item.details.result, "applied");
  }
  if (expected === "retired") assert.equal(relevant.filter(a => a.details.action === "retire").length, 1);
  const requests = await CompanyRecovery.find(f.scope).sort({ submittedAt: 1 }).lean();
  const managers = await CompanyMembership.countDocuments({ ...f.scope, status: "active", role: "manager" });
  assert.equal(managers, expected === "active" ? 1 : 0);
  if (requests.some(r => r.status === "pending")) assert.equal(expected, "inactive");
  const evidence = {
    campaign, scenario, company: digest(f.companyId).slice(0, 16), before: f.before, after,
    expected, managers, events,
    requests: requests.map(({ status, submittedAt, deadline, acceptedAt, decidedAt }) =>
      ({ status, submittedAt, deadline, acceptedAt, decidedAt })),
    audit: relevant.map(a => ({
      action: a.details.action, previous: a.changes.previous, next: a.changes.next, at: a.Timestamp,
      command: digest(a.details.commandId).slice(0, 16), actor: digest(a.userId).slice(0, 16),
    })),
  };
  console.log("R10C1-EVIDENCE " + JSON.stringify(evidence));
}

async function mandate(f, values = {}) {
  const reviewer = values.reviewer ?? await person();
  const applicant = values.applicant ?? await person();
  const manager = values.manager ?? await person();
  await lab.authorize(reviewer.id);
  const grant = await lab.verify({
    companyId: f.companyId, requesterId: applicant.id, managerId: manager.id, verifiedBy: reviewer.id,
  });
  return { reviewer, applicant, manager, grant };
}

async function submit(m) {
  const body = command({ mandateId: m.grant });
  const { body: { data } } = await m.applicant.post("submit", body).expect(200);
  assert.equal(data.status, "pending");
  return data.id;
}

test("freeze revokes live APIs, blocks delegated writes and preserves the original intent owner", async () => {
  const a = await setup();
  const b = await setup({ owner: a.owner, partner: a.partner });
  const pending = await CompanyInvitation.create({
    company: a.company.id, email: (await person()).user.email, status: "pending", invitedBy: a.owner.id,
    role: "partner", currency: "FCFA", startingBalance: 10000, expiresAt: new Date(Date.now() + day),
  });
  await freeze(a);
  assert.equal(a.before.partner, 119_000);
  const routes = [
    ["post", "/transactions"], ["post", "/transactions/intent/close"], ["get", "/transactions"],
    ["post", "/company/cash/deposits"], ["put", "/company/exchange-rate"], ["put", "/company/branding"],
  ];
  for (const [method, path] of routes) {
    const result = await a.partner.call(method, path, a.company).send({}).expect(403);
    assert.equal(result.body.errorCode, "COMPANY_FROZEN");
  }
  await assert.rejects(deposit(a.company, a.owner), { errorCode: "COMPANY_FROZEN" });
  await assert.rejects(upsertCompanyExchangeRate({
    companyId: a.companyId, userId: a.owner.id, role: "manager", payload: { rate: 83_000 },
  }), { errorCode: "COMPANY_FROZEN" });
  await assert.rejects(writeJournalEntries({
    companyId: a.companyId, userId: a.owner.id, entries: [
      { accountCode: "OPENING_BALANCE", currency: "FCFA", debit: 20, credit: 0 },
      { accountCode: "PARTNER_BALANCE", currency: "FCFA", debit: 0, credit: 20, membership: a.account._id },
    ],
  }), { errorCode: "COMPANY_FROZEN" });
  await assert.rejects(payTransactionService({
    companyId: a.companyId, managerId: a.owner.id, transactionCode: a.before.orders[0][0],
  }), { errorCode: "COMPANY_FROZEN" });
  const invitee = await User.findOne({ email: pending.email });
  await request(app).post("/company-invitations/" + pending.id + "/accept")
    .set("Authorization", "Bearer " + generateAccessToken(invitee)).expect(403);
  assert.equal((await CompanyInvitation.findById(pending.id)).status, "pending");
  const me = await a.partner.call("get", "/auth/me").expect(200);
  assert.deepEqual(me.body.data.memberships.map(m => m.companyId), [b.companyId]);
  await b.send(payment()).expect(201);
  const verified = await a.partner.call("get", "/transactions/intent", a.company)
    .set("Idempotency-Key", a.order.idempotencyKey).expect(200);
  assert.ok(verified.text.includes(a.before.orders[0][0]));
  await a.partner.call("get", "/transactions/intent", a.company).set("Idempotency-Key", b.order.idempotencyKey).expect(404);
  await a.owner.call("get", "/transactions/intent", a.company).set("Idempotency-Key", a.order.idempotencyKey).expect(403);
  await prove(a, "protection", "inactive", ["Six routes 403", "Quatre services bloqués", "Acceptation 403", "B 201", "Intention A 200"]);
  await a.partner.leave(a.account).expect(200);
  await a.partner.call("get", "/transactions/intent", a.company).set("Idempotency-Key", a.order.idempotencyKey).expect(403);
});

test("authority, manager consent, double click, business reason and separation of roles", async () => {
  const f = await setup();
  await freeze(f);
  const m = await mandate(f);
  const stranger = await person();
  const noAccess = (await stranger.get("mine").expect(200)).body.data;
  assert.deepEqual(noAccess, { canReview: false, mandates: [], requests: [], proposals: [] });
  await stranger.get("review").expect(403);
  await stranger.post("submit", command({ mandateId: m.grant })).expect(404);
  await f.owner.post("submit", command({ mandateId: m.grant })).expect(404);
  const payload = command({ mandateId: m.grant });
  const results = await Promise.all([m.applicant.post("submit", payload), m.applicant.post("submit", payload)]);
  assert.deepEqual(results.map(r => r.status), [200, 200]);
  const requestId = results[0].body.data.id;
  assert.equal(requestId, results[1].body.data.id);
  await m.applicant.post("submit", command({ mandateId: m.grant })).expect(409);
  await stranger.post("decide", decision(requestId)).expect(403);
  await lab.authorize(m.applicant.id);
  await m.applicant.post("decide", decision(requestId)).expect(403);
  assert.equal((await m.applicant.get("review")).body.data.requests.find(r => r.id === requestId).canDecide, false);
  await m.reviewer.post("decide", decision(requestId)).expect(409);
  await m.applicant.post("accept", command({ requestId })).expect(404);
  await m.manager.post("accept", command({ requestId })).expect(200);
  await m.reviewer.post("decide", { ...decision(requestId), verified: false }).expect(422);
  await m.reviewer.post("decide", { ...decision(requestId), reason: "" }).expect(422);
  const approved = decision(requestId);
  await m.reviewer.post("decide", approved).expect(200);
  await m.reviewer.post("decide", approved).expect(200);
  await m.reviewer.post("decide", decision(requestId, "reject")).expect(409);
  await m.reviewer.post("decide", { ...approved, decision: "reject" }).expect(409);
  assert.equal((await Company.findById(f.companyId)).manager.toString(), String(m.manager.id));
  assert.equal(await CompanyMembership.countDocuments({ ...f.scope, user: m.applicant.id }), 0);
  assert.equal((await CompanyMembership.findById(f.admin.id)).status, "left");
  assert.equal(await AuditLog.countDocuments({ companyId: f.companyId, "details.action": "decide" }), 1);
  await prove(f, "habilitations", "active", ["Dépôt rejoué 200", "Autoapprobation 403", "Acceptation 200", "Décision unique"]);
});

test("just before deadline a protected mandate may mature after day 61 and supersede old jobs", async () => {
  const f = await setup();
  await freeze(f);
  const m = await mandate(f);
  lab.setTime(end - 1);
  const id = await submit(m);
  lab.setTime(end + day);
  await lab.runDue();
  const view = (await m.applicant.get("mine")).body.data.requests[0];
  assert.equal(view.protected, true);
  assert.equal(Date.parse(view.submittedAt), end - 1);
  await m.manager.post("accept", command({ requestId: id })).expect(200);
  const generation = f.generation;
  const [approved, worker] = await Promise.all([
    m.reviewer.post("decide", decision(id)), processFrozenCompany(f.companyId, generation),
  ]);
  assert.equal(approved.status, 200);
  assert.ok(["protected", "stale"].includes(worker));
  assert.equal(await processFrozenCompany(f.companyId, generation), "stale");
  assert.equal((await Company.findById(f.companyId)).freeze, undefined);
  await prove(f, "approbation-tardive", "active", ["Dépôt à T+60j−1ms", "J+61 protégé", "Approbation 200", worker]);
  const next = await CompanyMembership.findOne({ ...f.scope, user: m.manager.id });
  await m.manager.leave(next, true).expect(200);
  const frozenAgain = await Company.findById(f.companyId);
  assert.notEqual(frozenAgain.freeze.generation, generation);
  assert.equal(frozenAgain.freeze.deadline.getTime(), end + 61 * day);
  lab.setTime(end + 62 * day);
  assert.equal(await processFrozenCompany(f.companyId, generation), "stale");
  assert.ok(await Company.exists({ _id: f.companyId }));
  assert.equal(await processFrozenCompany(f.companyId, frozenAgain.freeze.generation), "retired");
  await prove(f, "nouveau-cycle", "retired", ["Ancien travail inopérant", "Nouvelle échéance indépendante"]);
});

test("deadline without recovery removes only the profile, preserving receipt, ledger, manual return and other tenant", async () => {
  const f = await setup({ records: true });
  const other = await setup({ partner: f.partner, owner: f.owner });
  const prior = await snapshot(other);
  const staff = await person();
  const member = await join(f.company, staff, "employee");
  await staff.leave(member).expect(200);
  await staff.call("post", "/memberships/mine/" + member.id + "/request-return")
    .send(command({ version: 1, role: "employee", acceptScope: true })).expect(200);
  await freeze(f);
  const m = await mandate(f);
  lab.setTime(end - day);
  assert.equal(await processFrozenCompany(f.companyId, f.generation), "stale");
  lab.setTime(end - 1);
  assert.equal(await processFrozenCompany(f.companyId, f.generation), "stale");
  lab.setTime(end);
  await m.applicant.post("submit", command({ mandateId: m.grant })).expect(409);
  const jobs = await Promise.all([processFrozenCompany(f.companyId, f.generation), processFrozenCompany(f.companyId, f.generation)]);
  assert.deepEqual(jobs.sort(), ["retired", "stale"]);
  assert.equal(await CompanyBranding.countDocuments(f.scope), 0);
  assert.equal(await MembershipReturn.countDocuments({ ...f.scope, status: "pending" }), 1);
  const archive = await CompanyFinanceArchive.findById(f.companyId).lean();
  for (const field of ["name", "contact", "address", "code", "manager", "logoUrl", "footerText", "enabledModules"]) {
    assert.ok(!Object.hasOwn(archive, field), field);
  }
  assert.equal(f.before.receipts, 1);
  assert.ok(await User.exists({ _id: f.owner.id }));
  assert.deepEqual(await snapshot(other), prior);
  await f.partner.call("get", "/transactions", f.company).expect(403);
  await f.owner.call("get", "/memberships/mine").expect(200)
    .expect(res => assert.ok(!res.text.includes(f.companyId)));
  lab.stop();
  await mongoose.disconnect();
  await connect(end + day);
  assert.equal(await processFrozenCompany(f.companyId, f.generation), "stale");
  await prove(f, "échéance", "retired", ["Mandat non déposé", "Deux travailleurs", "Dépôt à échéance 409", "Reconnexion à J+61"]);
});

test("rejected before deadline, corrected grant, late decision after restart; no intermediate activation", async () => {
  const f = await setup();
  await freeze(f);
  const m = await mandate(f);
  lab.setTime(end - day);
  const id = await submit(m);
  await m.reviewer.post("decide", decision(id, "reject")).expect(200);
  await m.applicant.post("submit", command({ mandateId: m.grant })).expect(409);
  assert.equal((await Company.findById(f.companyId)).freeze.deadline.getTime(), end);
  const corrected = await mandate(f, m);
  const replacement = await submit(corrected);
  lab.stop();
  await mongoose.disconnect();
  await connect(end + day);
  await lab.runDue();
  assert.equal((await Company.findById(f.companyId)).status, "inactive");
  assert.equal((await m.applicant.get("mine")).body.data.requests.some(r => r.protected), true);
  await m.reviewer.post("decide", decision(replacement, "reject")).expect(200);
  const mine = (await m.applicant.get("mine").expect(200)).body.data;
  assert.ok(mine.requests.every(r => !r.protected && r.companyName === "Profil supprimé"));
  await prove(f, "refus", "retired", ["Refus J+59", "Nouveau mandat", "Protégé à J+61", "Refus définitif"]);
});

test("conflicting mandates must be arbitrated and former members cannot be reinstated by recovery", async () => {
  const f = await setup();
  await freeze(f);
  const former = await mandate(f, { manager: f.owner });
  const another = await mandate(f);
  lab.setTime(end - day);
  const oldId = await submit(former);
  const nextId = await submit(another);
  await f.owner.post("accept", command({ requestId: oldId })).expect(200);
  await another.manager.post("accept", command({ requestId: nextId })).expect(200);
  lab.setTime(end + day);
  await lab.runDue();
  const review = (await another.reviewer.get("review").expect(200)).body.data.requests.filter(r => [oldId, nextId].includes(r.id));
  assert.equal(review.length, 2);
  assert.ok(review.every(r => r.conflict && !r.canApprove && r.protected));
  await another.reviewer.post("decide", decision(nextId)).expect(409);
  await another.reviewer.post("decide", decision(nextId, "reject")).expect(200);
  await former.reviewer.post("decide", decision(oldId)).expect(409);
  assert.equal((await CompanyMembership.findById(f.admin.id)).status, "left");
  assert.equal(await processFrozenCompany(f.companyId, f.generation), "protected");
  await prove(f, "arbitrage", "inactive", ["Conflit 409", "Refus d’un mandat", "Ancien membre 409", "Protection conservée"]);
});

test("opposed decisions race, manager consent cannot elude revocation, isolation by generation", async () => {
  const f = await setup();
  await freeze(f);
  const m = await mandate(f);
  const id = await submit(m);
  await m.manager.post("accept", command({ requestId: id })).expect(200);
  const decisions = await Promise.all([
    m.reviewer.post("decide", decision(id)), m.reviewer.post("decide", decision(id, "reject")),
  ]);
  assert.deepEqual(decisions.map(r => r.status).sort(), [200, 409]);
  const response = decisions.find(r => r.status === 200).body.data.status;
  assert.equal(await AuditLog.countDocuments({ companyId: f.companyId, "details.action": "decide" }), 1);
  await prove(f, "décisions-concurrentes", response === "approved" ? "active" : "inactive", [response]);
  const separate = await setup();
  await freeze(separate);
  const revoked = await mandate(separate);
  const requestId = await submit(revoked);
  await revoked.manager.post("accept", command({ requestId })).expect(200);
  await CompanyMandate.updateOne({ _id: revoked.grant }, { revokedAt: new Date(start) });
  await revoked.reviewer.post("decide", decision(requestId)).expect(409);
  await prove(separate, "mandat-invalide", "inactive", ["Retrait de l’attestation simulé", "Approbation 409"]);
});

test("overlapping writes and company freeze are serialized; a later creation is rejected", async () => {
  const f = await setup();
  const prior = await snapshot(f);
  const order = payment();
  const [write, left] = await Promise.all([f.send(order), f.owner.leave(f.admin, true)]);
  assert.equal(left.status, 200);
  assert.ok([201, 403].includes(write.status));
  f.before = await snapshot(f);
  const effects = write.status === 201 ? 1 : 0;
  assert.equal(f.before.partner, prior.partner - 1000 * effects);
  assert.equal(f.before.entries, prior.entries + 2 * effects);
  assert.equal(f.before.orders.length, prior.orders.length + effects);
  if (effects) {
    const recovered = await f.partner.call("get", "/transactions/intent", f.company)
      .set("Idempotency-Key", order.idempotencyKey).expect(200);
    assert.ok(f.before.orders.some(([ref]) => recovered.text.includes(ref)));
  }
  await f.send(payment()).expect(403);
  await prove(f, "concurrence-financière", "inactive", [
    { beforeRace: prior, simultaneous: write.status, after: 403 },
  ]);
});

test("no retirement activation outside the isolated lab, interrupted sweep is replayable", async () => {
  const f = await setup();
  await freeze(f);
  lab.setTime(end);
  lab.stop();
  assert.equal(await processFrozenCompany(f.companyId, f.generation), "disabled");
  assert.ok(await Company.exists({ _id: f.companyId }));
  await mongoose.disconnect();
  await connect(end + day);
  await lab.runDue();
  assert.equal(await processFrozenCompany(f.companyId, f.generation), "stale");
  await prove(f, "reprise-travailleur", "retired", ["Hors laboratoire bloqué", "Reprise J+61", "Rejeu sans effet"]);
});

for (const competingDecision of [false, true]) {
  test("in-flight filing received one millisecond before deadline beats " +
      (competingDecision ? "final adverse decision and sweep" : "two concurrent workers"), async () => {
    const f = await setup();
    await freeze(f);
    const earlier = await mandate(f);
    const replacement = await mandate(f);
    const previous = competingDecision ? await submit(earlier) : null;

    // Instrument the authenticated service boundary. No network scheduling
    // assumptions: register synchronously at T+60d-1ms, do not await or allow
    // the MongoDB transaction to start before advancing the server clock.
    lab.setTime(end - 1);
    const accepted = runRecovery("submit", replacement.applicant.id, command({ mandateId: replacement.grant }));
    lab.setTime(end);
    const worker = () => processFrozenCompany(f.companyId, f.generation);
    const competing = previous
      ? runRecovery("decide", earlier.reviewer.id, decision(previous, "reject"))
      : worker();
    const [file, result, sweep] = await Promise.all([accepted, competing, worker()]);
    assert.equal(file.status, "pending");
    assert.equal(sweep, "protected");
    assert.equal(previous ? result.status : result, previous ? "rejected" : "protected");
    const saved = await CompanyRecovery.findById(file.id);
    assert.equal(saved.submittedAt.getTime(), end - 1);
    lab.setTime(end + day);
    assert.equal(await worker(), "protected");
    await prove(f, previous ? "dépôt-contre-refus" : "dépôt-contre-travailleurs", "inactive", [
      "Entrée à échéance moins 1 ms", "Décision ou travailleur concurrent à échéance", "J+61 protégé",
    ]);
  });
}

test("an ambient Mongo session without a transaction cannot write the ledger", async () => {
  const f = await setup();
  const session = await mongoose.startSession();
  try {
    const before = await snapshot(f);
    assert.equal(session.inTransaction(), false);
    await assert.rejects(writeJournalEntries({
      companyId: f.companyId, userId: f.owner.id, session, entries: [
        { accountCode: "OPENING_BALANCE", currency: "FCFA", debit: 50, credit: 0 },
        { accountCode: "PARTNER_BALANCE", currency: "FCFA", debit: 0, credit: 50, membership: f.account.id },
      ],
    }), /company transaction is required/);
    f.before = before;
    assert.deepEqual(await snapshot(f), before);
    await freeze(f);
    await prove(f, "transaction-obligatoire", "inactive", ["Session sans transaction rejetée avant tout mouvement"]);
  } finally {
    await session.endSession();
  }
});
