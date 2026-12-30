import assert from "node:assert/strict";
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
let replica, hash, acceptCompanyInvitation;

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
});
after(async () => {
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
    const q = request(app)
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
  await request(app)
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
