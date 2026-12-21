import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import bcrypt from "bcrypt";
import express from "express";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import { formatActivityLog } from "../middlewares/activityLogger.js";
import AuditLog from "../models/AuditLog.js";
import Company from "../models/Company.js";
import CompanyMembership from "../models/CompanyMembership.js";
import CompanyInvitation from "../models/CompanyInvitation.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import MembershipReturn from "../models/MembershipReturn.js";
import Transaction from "../models/Transaction.js";
import LedgerEntry from "../models/LedgerEntry.js";
import RemoteAgentGroup from "../models/RemoteAgentGroup.js";
import RemoteAgentPayout from "../models/RemoteAgentPayout.js";
import Receipt from "../models/Receipt.js";
import User from "../models/User.js";
import { generateAccessToken } from "../utils/generateToken.js";
import { createRemoteAgentPayout } from "../services/remoteAgentPayout.service.js";

const app = express();
const invite = "/company-invitations";
const mine = "/memberships/mine";
const profile = "/memberships/company";
const pin = String(randomInt(100_000, 1_000_000));
let replica, pinHash;

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.EMAIL_DELIVERY_MODE = "console";
  process.env.MAILTRAP_TOKEN = "unused-local-test";
  delete process.env.AKERA_TEST_SESSION_SECONDS;
  pinHash = await bcrypt.hash(pin, 4);
  app.use(express.json());
  for (const [route, module] of [
    ["/memberships", "membershipRoute"],
    [invite, "companyInvitationRoute"],
    ["/auth", "auth.route"],
    ["/transactions", "transactionRoute"],
    ["/audit-logs", "auditTimelineRoute"],
    ["/remote-agent-payouts", "remoteAgentPayoutRoute"],
  ]) {
    app.use(route, (await import("../routes/" + module + ".js")).default);
  }
  app.use(errorHandler);
  replica = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 90_000 }],
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
});
after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

async function person() {
  const user = await User.create({
    firstName: "Mina", lastName: "Test", email: randomUUID() + "@example.test",
    isVerified: true, password: randomBytes(24).toString("hex"), transactionPinHash: pinHash,
  });
  const auth = "Bearer " + generateAccessToken(user);
  function call(company, path, method = "get") {
    const req = request(app)[method](path).set("Authorization", auth);
    return company ? req.set("x-company-id", company.id) : req;
  }
  return { user, call };
}

async function member(company, role, actor, fields = {}) {
  return CompanyMembership.create({ ...fields, company: company._id, user: actor.user._id, role, currency: "FCFA" });
}

async function tenant() {
  const manager = await person();
  const company = await Company.create({
    name: "Entreprise " + randomUUID(), address: "Test", contact: randomUUID(), code: randomUUID(),
    manager: manager.user._id, baseCurrency: "FCFA", businessType: "mixed",
  });
  const admin = await member(company, "manager", manager);
  return { manager, company, admin };
}

const command = (version, other) => ({ commandId: randomUUID(), version, ...other });
const review = { acceptScope: true, reason: "Accès revu" };
const consent = { acceptScope: true, role: "employee" };
const team = (a, m, action, payload) =>
  a.manager.call(a.company, "/memberships/" + m.id + "/" + action, "post").send(payload);
const own = (actor, m, action, payload) =>
  actor.call(null, mine + "/" + m.id + "/" + action, "post").send(payload);
const data = async req => (await req.expect(200).expect("Cache-Control", /no-store/)).body.data;
const directory = a => data(a.manager.call(a.company, "/memberships"));
const audit = (company, action) => AuditLog.find({ companyId: company._id, ...(action && { action }) })
  .sort({ Timestamp: 1, _id: 1 }).lean();

async function finance(company) {
  const scope = { company: company._id };
  return {
    members: await CompanyMembership.find(scope).sort({ _id: 1 }).select("balance currency").lean(),
    groups: await RemoteAgentGroup.find(scope).sort({ _id: 1 }).select("balance currency").lean(),
    postings: await LedgerEntry.find(scope).sort({ _id: 1 }).lean(),
    receipts: await Receipt.find(scope).sort({ _id: 1 }).lean(),
    payments: await RemoteAgentPayout.find(scope).sort({ _id: 1 }).lean(),
    orders: await Transaction.find(scope).sort({ _id: 1 }).lean(),
    company: await Company.findById(company.id).select("balance usdBalance").lean(),
  };
}

async function evidence(t, a, m, beforeState, initial) {
  const final = await finance(a.company);
  assert.deepEqual(final, initial);
  const current = await CompanyMembership.findById(m.id);
  const logs = (await audit(a.company)).filter(log => String(log.targetId) === m.id);
  assert.ok(logs.length);
  for (const log of logs) {
    assert.equal(log.details.result, "applied");
    assert.ok(log.Timestamp && log.userId && log.details.reason && log.details.commandId);
    assert.equal(log.changes.after.version, log.changes.before.version + 1);
  }
  const summarize = snapshot => ({
    balance: snapshot.members.find(row => String(row._id) === m.id).balance,
    group: snapshot.groups.map(row => row.balance),
    postings: snapshot.postings.length,
    receipts: snapshot.receipts.length,
    payments: snapshot.payments.map(row => row.status),
    orders: snapshot.orders.map(row => row.status),
  });
  t.diagnostic("MEMBER_EVIDENCE " + JSON.stringify({
    scenario: t.name, beforeState, afterState: current.status,
    before: summarize(initial), after: summarize(final),
    audit: logs.map(log => [log.action, log.changes.before.version, log.changes.after.version]),
  }));
}

test("directory restricts manager access, isolates homonyms and omits balances", async () => {
  const a = await tenant(), b = await tenant();
  const p = await person(), e = await person();
  const first = await member(a.company, "partner", p);
  const second = await member(a.company, "employee", e);
  const foreign = await member(b.company, "partner", p);
  await member(a.company, "employee", await person(), { status: "invited" });
  await request(app).get(mine).expect(401);
  await p.call(a.company, "/memberships").expect(403);
  await e.call(a.company, profile).expect(403);
  await p.call(a.company, "/audit-logs").expect(403);
  await p.call(a.company, "/memberships/" + second.id + "/suspend", "post").send(command(0, review)).expect(403);
  const list = await directory(a);
  assert.equal(list.companyId, a.company.id);
  assert.equal(list.members.length, 3);
  assert.equal(new Set(list.members.map(m => m.reference)).size, 3);
  assert.ok(list.members.some(m => m.id === first.id));
  assert.doesNotMatch(JSON.stringify(list), /"(balance|currency|email|password|user)":/);
  const ownList = await data(p.call(null, mine + "?userId=" + e.user.id));
  assert.deepEqual(new Set(ownList.map(x => x.id)), new Set([first.id, foreign.id]));
  assert.doesNotMatch(JSON.stringify(ownList), /"(permissions|balance|groups|address|email)":/);
  await team(a, foreign, "suspend", command(0, review)).expect(404);
  await own(p, second, "leave", command(0)).expect(404);
  assert.equal((await audit(a.company)).length, 0);
});

test("manager suspension, self suspension and invalid reasons have no effect", async () => {
  const a = await tenant();
  const other = await member(a.company, "manager", await person());
  const m = await member(a.company, "employee", await person());
  const initial = await finance(a.company);
  for (const target of [a.admin, other]) {
    await team(a, target, "suspend", command(0, review)).expect(403);
    await team(a, target, "reactivate", command(0, review)).expect(403);
  }
  for (const reason of ["", "   ", "PIN 000000", "dossier@example.test", "a".repeat(301)]) {
    await team(a, m, "suspend", command(0, { reason })).expect(422);
  }
  await team(a, m, "suspend", { version: 0, reason: "Retrait" }).expect(400);
  assert.equal((await audit(a.company)).length, 0);
  assert.deepEqual(await finance(a.company), initial);
});

test("suspension and reactivation serialize a double click and preserve debt", async t => {
  const a = await tenant(), b = await tenant();
  const p = await person();
  const m = await member(a.company, "partner", p, { balance: -1500, permissions: ["sensitive"] });
  await member(b.company, "partner", p);
  const initial = await finance(a.company);
  const payload = command(0, { reason: "Contrôle interne" });
  const [first, second] = await Promise.all([1, 2].map(() =>
    data(team(a, m, "suspend", payload))));
  assert.deepEqual(first, second);
  assert.equal(first.status, "suspended");
  await team(a, m, "suspend", { ...payload, reason: "Autre motif" }).expect(409);
  await team(a, m, "suspend", command(0, review)).expect(409);
  assert.deepEqual((await data(p.call(null, "/auth/me"))).memberships.map(x => x.companyId), [b.company.id]);
  await p.call(a.company, "/transactions").expect(403);
  await p.call(b.company, "/transactions").expect(200);
  assert.deepEqual(await finance(a.company), initial);
  await team(a, m, "reactivate", command(1, { reason: "Revue" })).expect(422);
  await team(a, m, "reactivate", command(1, { acceptScope: true })).expect(422);
  await team(a, m, "reactivate", command(1, review)).expect(200);
  await team(a, m, "suspend", payload).expect(409);
  assert.deepEqual((await CompanyMembership.findById(m.id)).permissions.toObject(), []);
  const rows = await audit(a.company);
  assert.deepEqual(rows.map(x => x.action), ["MEMBERSHIP_SUSPEND", "MEMBERSHIP_REACTIVATE"]);
  assert.equal(rows[0].details.reason, payload.reason);
  assert.equal(String(rows[0].userId), a.manager.user.id);
  const journal = await data(a.manager.call(a.company, "/audit-logs"));
  assert.equal(journal.logs[0].actionLabel, "Adhésion réactivée");
  assert.ok(!JSON.stringify(journal).includes(rows[0].details.signature));
  await evidence(t, a, m, "active", initial);
});

test("former partner retains the accepted invitation, order, balance and journal", async t => {
  const a = await tenant(), p = await person();
  const send = { email: p.user.email, role: "partner", currency: "FCFA", startingBalance: 120000, commandId: randomUUID() };
  const post = payload => a.manager.call(a.company, invite, "post").send(payload);
  const first = (await post(send).expect(201)).body.data;
  assert.equal(first.deliveryStatus, "not_sent");
  assert.equal((await post(send).expect(201)).body.data.id, first.id);
  await post({ ...send, startingBalance: 900 }).expect(409);
  assert.equal((await data(a.manager.call(a.company, invite)))[0].commandId, send.commandId);
  const accepted = await data(p.call(null, invite + "/" + first.id + "/accept", "post"));
  const m = await CompanyMembership.findById(accepted.membership.id);
  await CompanyExchangeRate.create({
    company: a.company.id, rate: 82000, from: "FCFA", to: "GNF", setBy: a.manager.user.id,
  });
  const payment = {
    approval: { rate: 82000, partnerCurrency: "FCFA", partnerAmount: 1000 },
    inputAmount: 1000, inputCurrency: "FCFA", beneficiaryName: "Test", idempotencyKey: randomUUID(),
  };
  await p.call(a.company, "/transactions", "post").send(payment).expect(201);
  const initial = await finance(a.company);
  assert.equal(initial.orders[0].status, "pending");
  assert.equal(initial.postings.length, 4);
  assert.equal((await CompanyMembership.findById(m.id)).balance, 119000);
  await team(a, m, "suspend", command(0, review)).expect(200);
  assert.deepEqual(await finance(a.company), initial);
  await own(p, m, "leave", command(1)).expect(200);
  const [old] = await data(a.manager.call(a.company, invite));
  assert.equal(old.status, "accepted");
  assert.equal(old.member.status, "left");
  assert.equal(old.startingBalance, undefined);
  await post(send).expect(409);
  await post({ ...send, commandId: randomUUID() }).expect(409);
  await p.call(null, invite + "/" + first.id + "/accept", "post").expect(404);
  await team(a, m, "reactivate", command(2, review)).expect(409);
  await p.call(a.company, "/transactions", "post").send(payment).expect(403);
  assert.deepEqual((await data(p.call(null, "/auth/me"))).memberships, []);
  assert.deepEqual(await finance(a.company), initial);
  const approved = { role: "partner", acceptScope: true };
  await own(p, m, "request-return", command(2, approved)).expect(200);
  const [personal] = await data(p.call(null, mine));
  assert.equal(personal.returnRequest.status, "pending");
  const requestId = personal.returnRequest.id;
  await team(a, m, "approve-return", command(3, { ...approved, requestId })).expect(200);
  assert.equal(await CompanyMembership.countDocuments({ company: a.company.id, user: p.user.id }), 1);
  assert.equal((await data(a.manager.call(a.company, invite)))[0].member.reference, old.member.reference);
  await evidence(t, a, m, "active", initial);
});

test("an old pending invitation cannot reopen a departed employee membership", async t => {
  const a = await tenant(), p = await person();
  const m = await member(a.company, "employee", p);
  const stale = await CompanyInvitation.create({
    company: a.company.id, invitedBy: a.manager.user.id, email: p.user.email, role: "employee",
    currency: "FCFA", expiresAt: new Date(Date.now() + 60_000),
  });
  const initial = await finance(a.company);
  await own(p, m, "leave", command(0)).expect(200);
  await p.call(null, invite + "/" + stale.id + "/accept", "post").expect(409);
  assert.equal(await CompanyMembership.countDocuments({ company: a.company.id, user: p.user.id }), 1);
  await evidence(t, a, m, "active", initial);
});

test("cancellation, refusal and concurrent return decisions bind consent to one departure", async t => {
  const a = await tenant(), employee = await person();
  const m = await member(a.company, "employee", employee, { permissions: ["sensitive"] });
  const original = await finance(a.company);
  const act = (action, payload) => own(employee, m, action, payload);
  const current = async () => (await directory(a)).members.find(row => row.id === m.id);
  await act("leave", command(0)).expect(200);
  await act("request-return", command(1, { ...consent, role: "manager" })).expect(409);
  await act("request-return", command(1, { role: "employee" })).expect(422);

  const concurrent = await Promise.all([1, 2].map(() => act("request-return", command(1, consent))));
  assert.deepEqual(concurrent.map(r => r.status).sort(), [200, 409]);
  const first = (await current()).returnRequest;
  await act("cancel-return", command(2, { requestId: first.id })).expect(200);
  assert.equal((await current()).returnRequest.status, "cancelled");
  await act("request-return", command(3, consent)).expect(200);

  const second = (await current()).returnRequest;
  assert.notEqual(second.id, first.id);
  await team(a, m, "approve-return", command(4, { requestId: first.id, ...consent })).expect(409);
  await team(a, m, "refuse-return", command(4, { requestId: second.id })).expect(422);
  await team(a, m, "refuse-return", command(4, { requestId: second.id, reason: "Revue nécessaire" })).expect(200);
  assert.equal((await current()).status, "left");
  assert.equal((await current()).returnRequest.status, "refused");
  await act("request-return", command(5, consent)).expect(200);
  const { id: requestId } = (await current()).returnRequest;
  await team(a, m, "approve-return", command(6, { requestId, role: "partner", acceptScope: true })).expect(409);
  await team(a, m, "approve-return", command(6, { requestId, role: "employee" })).expect(422);
  await employee.call(a.company, "/transactions").expect(403);
  const replies = await Promise.all([
    team(a, m, "approve-return", command(6, { requestId, ...consent })),
    team(a, m, "refuse-return", command(6, { requestId, ...review })),
  ]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
  const approved = replies[0].status === 200;
  assert.equal((await current()).status, approved ? "active" : "left");
  assert.equal(await MembershipReturn.countDocuments({ membership: m.id, status: "pending" }), 0);
  assert.equal((await audit(a.company)).length, 7);
  assert.deepEqual((await current()).permissions, []);
  await evidence(t, a, m, "active", original);
});

test("the registered founder can leave with a co-manager, but returns only as an employee", async t => {
  const a = await tenant(), successor = await person();
  await member(a.company, "manager", successor);
  const manager = { ...a, manager: successor };
  const initial = await finance(a.company);
  assert.equal((await data(a.manager.call(null, mine)))[0].lastManager, false);
  await own(a.manager, a.admin, "leave", command(0)).expect(200);
  const afterDeparture = await Company.findById(a.company.id);
  assert.equal(afterDeparture.status, "active");
  assert.equal(String(afterDeparture.manager), a.manager.user.id);
  await a.manager.call(a.company, profile).expect(403);
  await successor.call(a.company, profile).expect(200);
  await own(a.manager, a.admin, "request-return", command(1, { ...consent, role: "manager" })).expect(409);
  await own(a.manager, a.admin, "request-return", command(1, consent)).expect(200);
  const requestId = (await data(a.manager.call(null, mine)))[0].returnRequest.id;
  await team(manager, a.admin, "approve-return", command(2, { ...consent, requestId })).expect(200);
  assert.equal((await CompanyMembership.findById(a.admin.id)).role, "employee");
  await a.manager.call(a.company, "/memberships").expect(403);
  await evidence(t, a, a.admin, "active", initial);
});

test("concurrent manager departures require fresh confirmation of the last exit and freeze once", async t => {
  const a = await tenant(), other = await person(), p = await person();
  const second = await member(a.company, "manager", other);
  const employee = await member(a.company, "employee", p);
  const former = await person();
  const left = await member(a.company, "employee", former);
  await own(former, left, "leave", command(0)).expect(200);
  await own(former, left, "request-return", command(1, consent)).expect(200);
  const requestId = (await data(former.call(null, mine)))[0].returnRequest.id;
  const initial = await finance(a.company);
  const managers = [[a.manager, a.admin], [other, second]];
  const replies = await Promise.all(managers.map(([actor, m]) => own(actor, m, "leave", command(0))));
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
  const [actor, target] = managers[replies.findIndex(r => r.status === 409)];
  const [current] = await data(actor.call(null, mine));
  assert.ok(current.lastManager && current.deadline);
  assert.equal((await Company.findById(a.company.id)).status, "active");
  const final = command(0, { confirmFreeze: true });
  const result = await data(own(actor, target, "leave", final));
  assert.deepEqual(await data(own(actor, target, "leave", final)), result);
  const frozen = await Company.findById(a.company.id);
  assert.equal(frozen.status, "inactive");
  assert.equal(frozen.freeze.deadline - frozen.freeze.frozenAt, 60 * 86400000);
  assert.equal(frozen.freeze.generation, result.frozen.generation);
  assert.equal(await CompanyMembership.countDocuments({ company: a.company.id, role: "manager", status: "active" }), 0);
  assert.equal((await audit(a.company, "MEMBERSHIP_LEAVE")).length, 3);
  await own(former, left, "cancel-return", command(2, { requestId })).expect(200);
  assert.equal((await MembershipReturn.findById(requestId)).status, "cancelled");
  assert.equal((await CompanyMembership.findById(left.id)).status, "left");
  await own(former, left, "request-return", command(3, consent)).expect(403);
  assert.equal((await Company.findById(a.company.id)).freeze.generation, frozen.freeze.generation);
  assert.deepEqual((await data(p.call(null, "/auth/me"))).memberships, []);
  await p.call(a.company, "/transactions").expect(403);
  assert.equal((await data(p.call(null, mine)))[0].company.status, "inactive");
  await own(p, employee, "leave", command(0)).expect(200);
  await evidence(t, a, target, "active", initial);
});

test("last payer removal requires a warning, leaves the pending payment intact and allows explicit replacement", async t => {
  const a = await tenant(), first = await person(), reserve = await person();
  const payer = await member(a.company, "employee", first);
  const replacement = await member(a.company, "employee", reserve);
  const permissions = ["remote_payout:pay", "remote_payout:view"];
  const group = await RemoteAgentGroup.create({
    company: a.company.id, name: "Centre", balance: 50000, members: [
      { membership: payer._id, role: "supervisor", permissions },
      { membership: replacement._id, permissions: ["remote_payout:view"] },
    ],
  });
  await createRemoteAgentPayout({
    companyId: a.company._id, membershipId: a.admin._id, userId: a.manager.user._id, role: "manager",
    payload: {
      amount: 20000, currency: "FCFA", beneficiaryName: "Test",
      assignedAgentGroupId: group.id, idempotencyKey: randomUUID(),
    },
  });
  const initial = await finance(a.company);
  const patch = (m, payload) => a.manager.call(
    a.company, "/remote-agent-payouts/groups/" + group.id + "/members/" + m.id, "patch",
  ).send({ ...payload, transactionPin: pin });
  await patch(payer, { status: "inactive" }).expect(400);
  const row = (await directory(a)).members.find(m => m.id === payer.id);
  assert.deepEqual(row.lastPayerGroups, ["Centre"]);
  assert.deepEqual((await data(first.call(null, mine)))[0].lastPayerGroups, ["Centre"]);
  await team(a, payer, "suspend", command(0, review)).expect(409);
  await team(a, payer, "suspend", command(0, { ...review, lastPayerGroups: ["Centre"] })).expect(200);
  assert.deepEqual((await directory(a)).groupsWithoutPayer, ["Centre"]);
  const [log] = await audit(a.company, "MEMBERSHIP_SUSPEND");
  assert.deepEqual(log.details.lastPayerGroups, ["Centre"]);
  await patch(payer, { status: "active", permissions }).expect(400);
  await team(a, payer, "reactivate", command(1, review)).expect(200);
  assert.deepEqual((await directory(a)).groupsWithoutPayer, ["Centre"]);
  const removed = (await RemoteAgentGroup.findById(group.id)).members[0];
  assert.equal(removed.status, "inactive");
  assert.deepEqual(removed.permissions.toObject(), []);
  await patch(replacement, { permissions }).expect(200);
  assert.deepEqual((await directory(a)).groupsWithoutPayer, []);
  await own(reserve, replacement, "leave", command(0)).expect(409);
  await own(reserve, replacement, "leave", command(0, { lastPayerGroups: ["Centre"] })).expect(200);
  assert.deepEqual((await directory(a)).groupsWithoutPayer, ["Centre"]);
  assert.equal(initial.payments[0].status, "pending");
  await evidence(t, a, payer, "active", initial);
});

test("simultaneous edits reject duplicate profile fields and ignore attempts to alter financial attributes", async () => {
  const a = await tenant(), b = await tenant();
  const first = await data(a.manager.call(a.company, profile));
  assert.doesNotMatch(JSON.stringify(first), /balance|enabledModules|manager/);
  const edit = (org, fields) => org.manager.call(org.company, profile, "patch").send(fields);
  const duplicate = await edit(a, command(0, { ...first, name: b.company.name, contact: b.company.contact })).expect(409);
  assert.deepEqual(duplicate.body.details.fields, ["name", "contact"]);
  const common = randomUUID();
  const values = [a, b].map(org => command(0, {
    name: common, address: org.company.address, contact: org.company.contact,
    balance: 50000, status: "inactive", baseCurrency: "GNF",
  }));
  const replies = await Promise.all([edit(a, values[0]), edit(b, values[1])]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
  const i = replies.findIndex(r => r.status === 200);
  const winner = [a, b][i];
  await edit(winner, values[i]).expect(200);
  await edit(winner, { ...values[i], commandId: randomUUID() }).expect(409);
  assert.equal((await audit(winner.company, "COMPANY_PROFILE_UPDATE")).length, 1);
  const saved = await Company.findById(winner.company.id);
  assert.equal(saved.balance, 0);
  assert.equal(saved.status, "active");
  assert.equal(saved.baseCurrency, "FCFA");
  assert.equal(saved.name, common);
});

test("a suspended account cannot use an old active form or regain its additional rights", async t => {
  const a = await tenant(), p = await person();
  const m = await member(a.company, "employee", p, { permissions: ["privileged"] });
  const initial = await finance(a.company);
  const stale = command(0, { reason: "Retrait" });
  await team(a, m, "suspend", stale).expect(200);
  const replay = await data(team(a, m, "suspend", stale));
  assert.equal(replay.version, 1);
  await own(p, m, "leave", command(0)).expect(409);
  const [self] = await data(p.call(null, mine));
  assert.equal(self.status, "suspended");
  assert.equal(self.company.id, a.company.id);
  await own(p, m, "leave", command(self.version)).expect(200);
  await team(a, m, "reactivate", command(2, review)).expect(409);
  const [left] = await data(p.call(null, mine));
  assert.equal(left.status, "left");
  await own(p, m, "request-return", command(2, consent)).expect(200);
  const [pending] = await data(p.call(null, mine));
  await team(a, m, "approve-return", command(3, { ...consent, requestId: pending.returnRequest.id })).expect(200);
  const [returned] = (await directory(a)).members.filter(row => row.id === m.id);
  assert.deepEqual(returned.permissions, []);
  assert.equal(returned.reference, self.reference);
  assert.equal((await audit(a.company, "MEMBERSHIP_SUSPEND")).length, 1);
  await evidence(t, a, m, "active", initial);
});

test("a different company cannot decide a return or inspect a personal request", async () => {
  const a = await tenant(), b = await tenant(), p = await person();
  const m = await member(a.company, "partner", p);
  const rights = { acceptScope: true, role: "partner" };
  await own(p, m, "leave", command(0)).expect(200);
  await own(p, m, "request-return", command(1, rights)).expect(200);
  const [row] = await data(p.call(null, mine));
  const requestId = row.returnRequest.id;
  const attempt = command(2, { ...rights, requestId });
  await team(b, m, "approve-return", attempt).expect(404);
  await own(b.manager, m, "cancel-return", attempt).expect(404);
  const profile = await data(b.manager.call(null, mine + "?requestId=" + requestId));
  assert.ok(!JSON.stringify(profile).includes(requestId));
  assert.equal((await MembershipReturn.findById(requestId)).status, "pending");
  assert.equal((await CompanyMembership.findById(m.id)).status, "left");
  assert.equal((await audit(b.company)).length, 0);
});

test("HTTP logs omit reasons, handles, mandate details and invitation secrets", () => {
  for (const path of ["memberships", "company-recoveries", "company-invitations/resolve/private"]) {
    const tokens = { method: () => "POST", url: () => "/api/v1/" + path, status: () => 200, "response-time": () => 5 };
    const line = formatActivityLog(tokens, { body: { reason: "private", contact: "private" } }, {});
    assert.ok(!line.includes("private"));
  }
});
