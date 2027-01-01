import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import express from "express";
import request from "supertest";
import router from "../manager/routes.js";
import { errorHandler } from "../middlewares/errorHandler.js";
import { Book } from "../manager/models.js";
import User from "../models/User.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import Invitation from "../models/CompanyInvitation.js";
import { verifyReceipt } from "../manager/paymentsReceipt.js";
import cash from "../routes/companyCashRoute.js";

const app = express();
app.use(express.json());
app.use("/api/v1/manager", router);
app.use("/api/v1/company/cash", cash);
app.use(errorHandler);
const pin = "012345";
let replica, hash, acceptCompanyInvitation, server;

before(async () => {
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.MAILTRAP_TOKEN = "test";
  process.env.EMAIL_DELIVERY_MODE = "console";
  ({ acceptCompanyInvitation } = await import("../services/companyInvitation.service.js"));
  hash = await bcrypt.hash(pin, 4);
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri(), { autoCreate: false, autoIndex: false, maxPoolSize: 4 });
  for (const model of Object.values(mongoose.models)) {
    await model.createCollection();
    await model.createIndexes();
  }
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
});
after(async () => {
  server?.close();
  await mongoose.disconnect();
  await replica?.stop();
});

async function actor() {
  const email = randomUUID() + "@example.test";
  const user = await User.create({
    firstName: "Test",
    lastName: "Akera",
    email,
    isVerified: true,
    password: randomUUID(),
    transactionPinHash: hash,
  });
  const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  function call(method, path, company) {
    const q = request(server)
      [method]("/api/v1/manager/" + path)
      .set("Authorization", "Bearer " + token);
    return company ? q.set("x-company-id", company) : q;
  }
  function command(company, revision, action, payload = {}, commandId = randomUUID()) {
    return call("post", company + "/commands", company).send({
      revision,
      action,
      commandId,
      payload: { pin, ...payload },
    });
  }
  return { email, user, call, command, token };
}
function ok(res) {
  assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 300));
  return res.body;
}
async function begin(manager, extra = {}) {
  const key = randomUUID(),
    data = {
      name: "MDA " + key,
      contact: key,
      address: "Bamako",
      baseCurrency: "FCFA",
      mode: "new",
      members: [],
      settings: { rate: 16.4, threshold: 5000000, roundGNF: 100, roundFCFA: 100 },
      ...extra,
    };
  const draft = "drafts/" + key;
  const input = { revision: 0, step: 8, data };
  const saved = ok(await manager.call("put", draft).send(input));
  const open = (transactionPin = pin) =>
    manager.call("post", draft + "/open").send({ revision: saved.revision, transactionPin });
  return { key, draft, open, input };
}

test("one owner, one opening, company and cash isolated, session and PIN required", async () => {
  const a = await actor(),
    b = await actor();
  const { draft, open, input } = await begin(a);
  await b.call("get", draft).expect(404);
  await a.call("put", draft).send(input).expect(409);
  await open("000000").expect(401);
  assert.equal(await Company.countDocuments({ manager: a.user._id }), 0);
  const { companyId: c } = ok(await open());
  assert.equal(ok(await open()).companyId, c);
  assert.equal(await Company.countDocuments({ manager: a.user._id }), 1);
  await b.call("get", c, c).expect(403);
  const s = ok(await a.call("get", c, c));
  assert.equal(s.cash.main, 0);
  assert.equal(s.private, undefined);
  assert.equal(s.revision, 0);
  await a
    .call("post", c + "/commands", c)
    .send({ action: "cashDeposit", revision: 0, commandId: randomUUID(), payload: { amount: 5000 } })
    .expect(401);
  await request(server)
    .post("/api/v1/company/cash/deposits")
    .set("Authorization", "Bearer " + a.token)
    .set("x-company-id", c)
    .send({ transactionPin: pin, amount: 500 })
    .expect(409);
  const key = randomUUID(),
    p = { amount: 1000000, cost: 16, method: "cash", reference: "TEST" };
  const dep = ok(await a.command(c, 0, "cashDeposit", p, key));
  assert.equal(dep.state.cash.main, 1000000);
  assert.equal(ok(await a.command(c, 0, "cashDeposit", p, key)).state.cash.main, 1000000);
  await a.command(c, 1, "cashDeposit", { ...p, amount: 1 }, key).expect(409);
  await a.command(c, 0, "cashDeposit", { ...p, reference: "NEW" }).expect(409);
});

test("opening, acceptance, identity, partial payment, concurrent final payments and immutable PDFs", async () => {
  const a = await actor(),
    b = await actor(),
    memberId = randomUUID();
  const member = { id: memberId, role: "correspondent", name: "Moussa", email: b.email, gnf: 20000000 };
  const input = {
    mode: "resume",
    cash: 5000000,
    cost: 16.3,
    members: [member],
    transfers: [
      {
        externalRef: "MD-45872",
        correspondentId: memberId,
        beneficiary: "Aminata",
        client: "Ibrahim",
        at: "2025-05-01",
        total: 5000000,
        paid: 2000000,
        rate: 16.4,
      },
    ],
  };
  const bad = await begin(a, { ...input, transfers: [...input.transfers, ...input.transfers] });
  await bad.open().expect(400);
  assert.equal(await Company.countDocuments({ manager: a.user._id }), 0);
  const { companyId: c } = ok(await (await begin(a, input)).open());
  const read = async () => ok(await a.call("get", c, c));
  const initial = await read();
  assert.equal(initial.reserves.held, 20000000);
  const invitation = await Invitation.findOne({ company: c, email: b.email });
  const accept = () =>
    acceptCompanyInvitation({ invitationId: invitation._id, userEmail: b.email, userId: b.user.id });
  await accept();
  await assert.rejects(accept);
  const active = await read();
  assert.equal(active.members.find((m) => m.id === memberId).userId, b.user.id);
  assert.equal(active.reserves.held, 20000000);
  assert.equal(active.cash.main, 5000000);
  const transfer = active.transfers[0];
  const transferId = transfer.id;
  assert.equal(transfer.status, "verify");
  await a.command(c, 0, "payTransfer", { transferId, amount: 5000, code: "MD-45872" }).expect(409);
  await b.command(c, 0, "cashDeposit", {}).expect(403);
  const proof = { reference: "Preuve A", amount: 2000000 };
  await a.command(c, 0, "verifyTransfer", { transferId, proofs: [proof, proof] }).expect(400);
  const verified = ok(
    await a.command(c, 0, "verifyTransfer", {
      transferId,
      proofs: [proof, { ...proof, reference: "Preuve B" }],
    }),
  );
  const code = verified.state.transfers[0].code;
  assert.match(code, /^TX-/);
  const pay = { transferId, code, amount: 1000000, identityChecked: true, agreement: true };
  await a.command(c, 1, "payTransfer", pay).expect(400);
  Object.assign(pay, { documentType: "CNI", documentNumber: "TEST-PIECE" });
  await a.command(c, 1, "payTransfer", { ...pay, code: "MD-45872" }).expect(409);
  const first = ok(await a.command(c, 1, "payTransfer", pay));
  const receipt = first.state.receipts[0];
  assert.equal(receipt.cumulative, 3000000);
  const pdf = () => a.call("get", c + "/receipts/" + receipt.ref, c);
  const qr = await mongoose.model("ManagerReceipt").findOne({ ref: receipt.ref }).select("+token");
  const bytes = (await pdf().expect(200)).body;
  assert.match(bytes.toString("latin1", 0, 4), /^%PDF/);
  const responses = await Promise.all(
    [1, 2].map(() => a.command(c, 2, "payTransfer", { ...pay, amount: 2000000 })),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const done = await read();
  assert.equal(done.cash.main, 2000000);
  assert.equal(done.transfers[0].status, "paid");
  assert.equal(done.receipts.length, 2);
  assert.equal(done.receipts[0].remaining, 0);
  assert.deepEqual((await pdf().expect(200)).body, bytes);
  assert.equal(await verifyReceipt(qr.token), true);
  await b.call("get", c + "/receipts/" + receipt.ref, c).expect(403);
  assert.deepEqual(ok(await a.command(c, 3, "reconcile")).state.checks[0].issues, []);
  const collection = ok(
    await b.command(c, 4, "collectTransfer", {
      beneficiary: "Awa",
      client: "Moussa",
      clientRate: 16.5,
      amount: 1000000,
    }),
  );
  assert.equal(collection.state.transfers, undefined);
  const after = await read();
  assert.equal(after.transfers.find((t) => t.id === collection.result.id).code, undefined);
  await a
    .call("post", c + "/lookup", c)
    .send({ code: collection.result.code })
    .expect(200);
  await b
    .call("post", c + "/lookup", c)
    .send({ code: collection.result.code })
    .expect(403);
  assert.equal(after.reserves.held, 36400000);
  assert.equal(JSON.stringify(after).includes("clientRate"), false);
  assert.equal(after.private, undefined);
  assert.equal((await Book.findOne({ company: c })).data.revision, 5);
});

test("invitation renewal, individual cash, discrepancy resolution and buyer access are restricted", async () => {
  const owner = await actor(),
    employee = await actor(),
    buyer = await actor();
  const employeeId = randomUUID();
  const draft = await begin(owner, {
    mode: "resume",
    cash: 1000000,
    cost: 16.3,
    members: [
      { id: employeeId, name: "Fatou", role: "employee", email: employee.email, permissions: ["pay"] },
    ],
  });
  const { companyId: c } = ok(await draft.open());
  const pending = await Invitation.findOne({ company: c, email: employee.email, status: "pending" });
  const accept = (inv) =>
    acceptCompanyInvitation({
      invitationId: inv._id,
      userEmail: employee.email,
      userId: employee.user.id,
    });
  ok(await owner.command(c, 0, "member", { operation: "resend", id: employeeId }));
  await assert.rejects(accept(pending));
  await accept(await Invitation.findOne({ company: c, email: employee.email, status: "pending" }));
  await employee.command(c, 1, "exchangeCreate", { gnf: 100, fcfa: 10 }).expect(403);
  const {
    result: { id },
    state,
  } = ok(await owner.command(c, 1, "cashSend", { amount: 500000, employeeId }));
  assert.equal(state.cash.main, 500000);
  assert.equal(state.cash[employeeId], 0);
  await owner.command(c, 2, "cashReceive", { id, counted: 500000 }).expect(403);
  ok(await employee.command(c, 2, "cashReceive", { id, counted: 450000 }));
  const step = ok(
    await owner.command(c, 3, "cashResolve", { id, operation: "complete", reason: "Complément remis" }),
  );
  assert.equal(step.state.transits[0].status, "blocked");
  await owner.command(c, 4, "cashResolve", { id, operation: "complete" }).expect(403);
  ok(await employee.command(c, 4, "cashResolve", { id, operation: "complete", accept: true }));
  const { state: after } = ok(await owner.command(c, 5, "buyerSave", { name: "Bakary" }));
  assert.equal(after.cash[employeeId], 500000);
  const buyerId = after.buyers[0].id;
  const invite = ok(await owner.command(c, 6, "buyerAccess", { id: buyerId, email: buyer.email }));
  const invitationCode = invite.state.members.find((m) => m.role === "buyer").invitationCode;
  await employee
    .call("post", c + "/statement")
    .send({ invitationCode })
    .expect(403);
  const statement = ok(await buyer.call("post", c + "/statement").send({ invitationCode }));
  assert.equal(statement.buyer, "Bakary");
  assert.equal(statement.members, undefined);
  await buyer.call("get", c, c).expect(403);
  ok(await owner.command(c, 8, "buyerAccess", { id: buyerId, revoke: true }));
  await buyer
    .call("post", c + "/statement")
    .send({ invitationCode })
    .expect(403);
  ok(
    await owner.command(c, 9, "member", { operation: "suspend", id: employeeId, reason: "Interruption" }),
  );
  await employee.call("get", c, c).expect(403);
});

test("a legacy invitation is converted once and former managers cannot keep their authority", async () => {
  const a = await actor(),
    b = await actor();
  const company = await Company.create({
    name: "Legacy",
    contact: "0000",
    address: "Bamako",
    code: "TEST-OLD",
    manager: a.user.id,
    baseCurrency: "FCFA",
  });
  const c = company.id;
  const membership = await Membership.create({
    company: c,
    user: a.user.id,
    role: "manager",
    currency: "FCFA",
  });
  const invitation = await Invitation.create({
    company: c,
    email: b.email,
    invitedBy: a.user.id,
    role: "partner",
    currency: "GNF",
    startingBalance: 20000000,
    expiresAt: new Date(Date.now() + 3600000),
  });
  const initial = ok(await a.call("get", c, c));
  assert.equal(initial.legacy, true);
  const opened = ok(
    await a.command(c, initial.revision, "adopt", {
      rate: 16.4,
      roundFCFA: 100,
      roundGNF: 100,
      threshold: 0,
      cost: 16.3,
    }),
  );
  assert.equal(opened.state.reserves.held, 20000000);
  await acceptCompanyInvitation({ invitationId: invitation._id, userEmail: b.email, userId: b.user.id });
  assert.equal(ok(await a.call("get", c, c)).reserves.held, 20000000);
  await Membership.updateOne({ _id: membership._id }, { role: "employee" });
  await a.command(c, 1, "settings", { rate: 17, roundGNF: 1, roundFCFA: 1, threshold: 0 }).expect(403);
  assert.equal(ok(await a.call("get", c, c)).members, undefined);
});

test("counter scope, lost responses, current PIN, partial payments, private journal and snapshots", async () => {
  const a = await actor(), b = await actor(), other = await actor();
  const members = [b, other].map((u, i) => ({
    id: randomUUID(), role: "correspondent", name: i ? "Ali" : "Moussa", email: u.email, gnf: 0,
  }));
  const { companyId: c } = ok(await (await begin(a, { mode: "resume", cash: 5000000, cost: 16, members })).open());
  for (const u of [b, other]) {
    const invitation = await Invitation.findOne({ company: c, email: u.email });
    await acceptCompanyInvitation({ invitationId: invitation.id, userEmail: u.email, userId: u.user.id });
  }
  const path = c + "/correspondent";
  const read = async (u = b) => ok(await u.call("get", path, c));
  const doc = (id, u = b) => u.call("get", path + "/receipts/" + id, c);
  const recover = async commandId => ok(await b.call("post", path + "/recover", c).send({ commandId }));
  const send = (s, action, p, commandId = randomUUID(), u = b) => u.call("post", path + "/commands", c).send({
    action, commandId, revision: s.revision, privateRevision: s.privateRevision, payload: { pin, ...p },
  });
  await a.call("get", path, c).expect(403);
  await b.call("get", c + "/profile", c).expect(403);
  const profile = ok(await b.call("get", path + "/profile", c));
  assert.equal(profile.userId, b.user.id);
  const prefs = ok(await b.call("patch", path + "/profile", c).send({ revision: profile.revision, preferredName: "Moussa" }));
  assert.equal(prefs.preferredName, "Moussa");
  const s = await read();
  assert.equal(s.memberId, members[0].id);
  await send(s, "cashDeposit", {}).expect(403);
  const p = { amount: 1000000, beneficiary: "Awa", client: "Fatou Diallo", clientRate: 16.5, expectedRate: 16.4 };
  const abandoned = randomUUID();
  assert.equal((await recover(abandoned)).applied, false);
  await send(s, "collectTransfer", p, abandoned).expect(409);
  await send(s, "collectTransfer", { ...p, advance: true }).expect(400);
  const key = randomUUID();
  const initial = ok(await send(s, "collectTransfer", p, key));
  const { code, id: transferId, receiptId } = initial.result;
  assert.match(code, /^TX-/);
  const lost = await recover(key);
  assert.equal(lost.applied, true);
  assert.equal(lost.id, transferId);
  assert.ok(!JSON.stringify(lost).includes(code));
  const replay = ok(await send(s, "collectTransfer", p, key));
  assert.equal(replay.result.code, undefined);
  assert.equal(replay.state.transfers.length, 1);
  assert.equal(replay.state.finance.receipts.length, 1);
  assert.equal(replay.state.finance.physical, 16500000);
  assert.equal(replay.state.held, 16400000);
  assert.equal(replay.state.finance.pending, 100000);
  const received = (await doc(receiptId).expect(200)).body;
  await doc(receiptId, other).expect(404);
  await send(await read(other), "revealCode", { transferId }, randomUUID(), other).expect(409);
  assert.equal((await read(other)).transfers.length, 0);
  await send(lost.state, "revealCode", { transferId, pin: "000000" }).expect(401);
  const revealed = ok(await send(lost.state, "revealCode", { transferId }));
  assert.equal(revealed.result.code, code);
  assert.equal(revealed.state.revision, lost.state.revision);
  assert.equal(revealed.state.privateRevision, lost.state.privateRevision + 1);
  const pay = { transferId, code, amount: 400000, identityChecked: true, agreement: true };
  const paid = ok(await a.command(c, lost.state.revision, "payTransfer", pay)).state;
  assert.ok(!JSON.stringify(paid).includes("revealCode"));
  assert.equal(paid.private, undefined);
  assert.equal((await read()).payments[0].remaining, 600000);
  await send(revealed.state, "collectTransfer", p).expect(409);
  const cancel = { transferId, kind: "cancel", reason: "Demande client" };
  const suspended = ok(await send(await read(), "requestChange", cancel)).state;
  await send(suspended, "revealCode", { transferId }).expect(409);
  ok(await a.command(c, suspended.revision, "decideChange", { ...cancel, approve: false }));
  assert.equal(ok(await send(await read(), "revealCode", { transferId })).result.code, code);
  const next = ok(await send(await read(), "requestChange", cancel)).state;
  ok(await a.command(c, next.revision, "decideChange", { ...cancel, approve: true }));
  const cancelled = await read();
  await send(cancelled, "revealCode", { transferId }).expect(409);
  assert.equal(cancelled.refunds[0].covered, true);
  const refund = ok(await send(cancelled, "refundTransfer", { transferId }));
  assert.equal(refund.state.finance.receipts[0].amount, 9900000);
  const client = ok(await send(refund.state, "saveClient", { name: p.client, phone: "+224620000000" }));
  const advance = ok(await send(client.state, "collectTransfer", { ...p, clientId: client.result.id, advance: true }));
  const repaid = ok(await send(advance.state, "repayAdvance", { transferId: advance.result.id, amount: 12000000 }));
  assert.equal(repaid.state.finance.debt, 4500000);
  assert.deepEqual((await doc(receiptId).expect(200)).body, received);
  for (const r of repaid.state.finance.receipts) {
    const bytes = (await doc(r.id).expect(200)).body;
    assert.equal(bytes.toString("ascii", 0, 4), "%PDF");
    assert.deepEqual((await doc(r.id).expect(200)).body, bytes);
  }
  assert.equal(new Set(repaid.state.finance.receipts.map(r => r.kind)).size, 4);
  const newKey = randomUUID();
  const original = ok(await send(repaid.state, "collectTransfer", p, newKey));
  const replacement = { transferId: original.result.id, kind: "replace", beneficiary: "Adama", reason: "Client" };
  const request = ok(await send(original.state, "requestChange", replacement)).state;
  const changed = ok(await a.command(c, request.revision, "decideChange", { ...replacement, approve: true })).state;
  const renewed = changed.transfers.find(t => t.id === original.result.id);
  assert.notEqual(renewed.code, original.result.code);
  assert.match(renewed.code, /^TX-/);
  await send(await read(), "revealCode", { transferId: renewed.id }).expect(409);
  const past = ok(await send(repaid.state, "collectTransfer", p, newKey));
  assert.ok(!JSON.stringify(past).includes(original.result.code));
  assert.ok(!JSON.stringify(past).includes(renewed.code));
  const last = ok(await send(past.state, "collectTransfer", p));
  const paidInFull = { transferId: last.result.id, code: last.result.code, amount: p.amount, identityChecked: true };
  ok(await a.command(c, last.state.revision, "payTransfer", paidInFull));
  await send(await read(), "revealCode", { transferId: last.result.id }).expect(409);
  assert.ok(!JSON.stringify(await read()).includes(last.result.code));
  await Membership.updateOne({ company: c, user: b.user.id }, { $set: { status: "suspended" } });
  await b.call("get", path, c).expect(403);
  await doc(receiptId).expect(403);
});

test("two companies, stale republication, counter-only orders and concurrent partial handovers", async () => {
  const a = await actor(), b = await actor(), other = await actor();
  const members = [b, other].map((u, i) => ({
    id: randomUUID(), role: "correspondent", name: i ? "Ali" : "Moussa",
    email: u.email, gnf: i ? 0 : 38000000,
  }));
  const { companyId: c } = ok(await (await begin(a, {
    mode: "resume", cash: 6000000, cost: 16, members,
    buyers: [{ id: "buyer001", name: "Bakary" }],
    exchanges: [{ id: "change01", ref: "CH1", at: "2025-01-01", buyerId: "buyer001", gnf: 32000000, fcfa: 2000000 }],
    orders: [{ id: "order001", ref: "RT-1053", at: "2025-01-02", exchangeId: "change01",
      correspondentId: members[0].id, recipient: "Bakary Traoré", amount: 30000000 }],
  })).open());
  const { companyId: second } = ok(await (await begin(a, { members: [{...members[0], gnf: 0}] })).open());
  for (const [company, u] of [[c, b], [c, other], [second, b]]) {
    const invite = await Invitation.findOne({ company, email: u.email });
    await acceptCompanyInvitation({ invitationId: invite.id, userEmail: u.email, userId: u.user.id });
  }
  const read = async (company, u = b) => ok(await u.call("get", company + "/correspondent", company));
  const initial = await read(c);
  const remote = await read(second);
  assert.equal(remote.held, 0);
  assert.equal(remote.orders.length, 0);
  assert.equal(initial.locked, 30000000);
  await b.call("get", c + "/correspondent", second).expect(403);
  const send = (s, action, payload, u = b) => u.call("post", c + "/correspondent/commands", c)
    .send({ commandId: randomUUID(), action, revision: s.revision, privateRevision: s.privateRevision, payload: { pin, ...payload } });
  const manager = ok(await a.call("get", c, c));
  ok(await a.command(c, initial.revision, "settings", manager.settings));
  await send(initial, "collectTransfer", {
    client: "Awa", beneficiary: "Ali", amount: 200000, expectedRate: 16.4, clientRate: 16.5,
  }).expect(409);
  const state = await read(c);
  assert.equal(state.settings.rate, initial.settings.rate);
  assert.equal(state.transfers.length, 0);
  const p = { id: "order001", amount: 10000000 };
  await send(await read(c, other), "orderDeliver", p, other).expect(403);
  await send(state, "orderDeliver", { ...p, amount: 30000001 }).expect(409);
  await send(state, "orderCancel", p).expect(403);
  const replies = await Promise.all([1,2].map(() => send(state, "orderDeliver", p)));
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 409]);
  const after = await read(c);
  assert.equal(after.orders[0].sent, 10000000);
  assert.equal(after.orders[0].deliveries.length, 1);
  assert.equal(after.locked, 20000000);
  assert.equal(after.held, 28000000);
  assert.equal(after.available, 8000000);
  assert.equal(after.finance.privateCash, 0);
  // Deux confirmations distinctes du même solde, depuis la même révision.
  const remaining = { id: p.id, amount: after.locked };
  const final = await Promise.all([1, 2].map(() => send(after, "orderDeliver", remaining)));
  assert.deepEqual(final.map((r) => r.status).sort(), [200, 409]);
  const closed = await read(c);
  assert.equal(closed.orders[0].sent, 30000000);
  assert.equal(closed.orders[0].deliveries.length, 2);
  assert.equal(closed.locked, 0);
  assert.equal(closed.held, 8000000);
  assert.equal(closed.available, after.available);
  assert.equal(closed.finance.physical, after.finance.physical - remaining.amount);
  assert.equal((await read(second)).held, 0);
});
