import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { after, before, test } from "node:test";
import bcrypt from "bcryptjs";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import request from "supertest";
import { blankState } from "../manager/core.js";
import { Book } from "../manager/models.js";
import { errorHandler } from "../middlewares/errorHandler.js";
import { xssProtection } from "../middlewares/security.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import User from "../models/User.js";

let replica, server;
const deliveries = [];
const address = () => randomUUID() + "@example.test";
const originalLog = console.log;

before(async () => {
  Object.assign(process.env, {
    NODE_ENV: "test",
    JWT_SECRET: randomBytes(32).toString("hex"),
    MAILTRAP_TOKEN: "unused-local-test",
    EMAIL_DELIVERY_MODE: "console",
    MONGOMS_RUNTIME_DOWNLOAD: "false",
    AWS_EC2_METADATA_DISABLED: "true",
  });
  // Intercept the local mail sink before loading either route. Never print codes.
  console.log = (line) => {
    const match = /^\[DEV EMAIL\] Verification code for (\S+): (\d{6})$/.exec(line);
    if (match) deliveries.push({ email: match[1], code: match[2] });
  };
  const { MongoMemoryReplSet } = await import("mongodb-memory-server");
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: { count: 1, ip: "127.0.0.1", args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri(), { maxPoolSize: 6 });
  await User.init();
  const { default: manager } = await import("../manager/routes.js");
  const { default: auth } = await import("../routes/auth.route.js");
  const app = express();
  app.use(express.json({ limit: "10kb" }), xssProtection);
  app.use("/api/v1/auth", auth);
  app.use("/api/v1/manager", manager);
  app.use(errorHandler);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
});

after(async () => {
  console.log = originalLog;
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await replica?.stop();
});

function tokenFor(user) {
  return jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET, { jwtid: randomUUID() });
}

async function account() {
  const password = randomUUID();
  const user = await User.create({
    firstName: "Awa", lastName: "Test", email: address(), isVerified: true,
    password: await bcrypt.hash(password, 4), transactionPinHash: randomUUID(),
    managerProfile: { preferredName: "Kadi", theme: "light", revision: 3 },
    phone: "+00012345678",
  });
  return { user, password, token: tokenFor(user) };
}

async function workspace({ user }) {
  const company = await Company.create({
    name: "Entreprise " + randomUUID(), code: randomUUID(), address: "Test", contact: randomUUID(),
    baseCurrency: "FCFA", businessType: "transfer", transferWorkflows: ["correspondent_collection"],
    enabledModules: ["correspondent_collections"], correspondentWorkspace: true, manager: user.id,
  });
  await Membership.create({ company: company.id, user: user.id, role: "manager", currency: "FCFA" });
  await Book.create({ company: company.id, data: { ...blankState(), companyId: company.id } });
  return company.id;
}

const call = ({ token }, company, path, method = "post") =>
  request(server)[method]("/api/v1/manager/" + company + "/profile" + path)
    .set("authorization", "Bearer " + token)
    .set("x-company-id", company);
const send = (actor, company, newEmail, currentPassword = actor.password) =>
  call(actor, company, "/email/request").send({ newEmail, currentPassword });
const confirm = (actor, company, proof) => call(actor, company, "/email/confirm").send(proof);
const login = (email, password) => request(server).post("/api/v1/auth/login").send({ email, password });
const me = ({ token }) => request(server).get("/api/v1/auth/me").set("authorization", "Bearer " + token);
const unchanged = async ({ user }) => {
  const current = await User.findById(user.id).lean();
  assert.equal(current.email, user.email);
  assert.equal(current.tokenVersion, user.tokenVersion);
  assert.equal(current.isVerified, true);
};

async function issue(actor, company, destination) {
  const before = deliveries.length;
  const start = Date.now();
  const response = await send(actor, company, destination).expect(200).expect("Cache-Control", /no-store/);
  assert.equal(deliveries.length, before + 1);
  const { email, code } = deliveries.at(-1);
  assert.equal(email, destination.trim().toLowerCase());
  const { challengeId, expiresAt } = response.body;
  assert.equal(response.body.delivery, "console");
  assert.deepEqual(Object.keys(response.body).sort(), ["challengeId", "delivery", "expiresAt"]);
  assert.ok(typeof challengeId === "string" && challengeId.length > 10);
  const expiry = new Date(expiresAt).getTime();
  assert.ok(expiry >= start + 599000 && expiry <= Date.now() + 601000);
  assert.ok(!response.text.includes(JSON.stringify(code)) && !response.text.includes(actor.password));
  return { challengeId, verificationCode: code };
}

test("the new address stays pending and private until verified, then only the login address changes", async () => {
  const owner = await account();
  const otherSession = { token: tokenFor(owner.user) };
  const company = await workspace(owner);
  const next = address();
  const token = randomUUID();
  const expiry = new Date(Date.now() + 3600000);
  await User.updateOne({ _id: owner.user.id }, { $set: {
    resetPasswordToken: token, resetPasswordExpiresAt: expiry,
    verificationToken: randomUUID(), verificationTokenExpiresAt: expiry,
  } });
  const book = await Book.findOne({ company }).lean();
  const roster = await Membership.find({ company }).lean();
  const balances = () => Company.findById(company).select("balance usdBalance totalWeightExpedited remainWeight").lean();
  const before = await balances();
  const proof = await issue(owner, company, "  " + next.toUpperCase() + "  ");
  await unchanged(owner);
  const hidden = await User.findById(owner.user.id).lean();
  assert.equal(hidden.emailChange, undefined);
  const pending = (await User.findById(owner.user.id).select("+emailChange").lean()).emailChange;
  assert.ok(pending && !JSON.stringify(pending).includes(JSON.stringify(proof.verificationCode)));
  assert.equal(hidden.resetPasswordToken, token);
  await request(server).post("/api/v1/auth/verify-email").send({ code: proof.verificationCode }).expect(400);
  await confirm(owner, company, { ...proof, newEmail: address() }).expect(422);
  for (const res of [await me(owner).expect(200), await call(owner, company, "", "get").expect(200)]) {
    for (const value of [next, proof.challengeId, JSON.stringify(proof.verificationCode), owner.password])
      assert.ok(!res.text.includes(value));
  }
  await login(next, owner.password).expect(401);
  const oldLogin = (await login(owner.user.email, owner.password).expect(200)).body.data;
  const success = await confirm(owner, company, proof).expect(200).expect("Cache-Control", /no-store/);
  assert.deepEqual(Object.keys(success.body), ["message"]);
  const saved = await User.findById(owner.user.id).select("+transactionPinHash +managerProfile +emailChange").lean();
  assert.equal(saved.email, next);
  assert.equal(saved.isVerified, true);
  assert.equal(saved.tokenVersion, owner.user.tokenVersion + 1);
  assert.ok(saved.password === owner.user.password && saved.transactionPinHash === owner.user.transactionPinHash);
  assert.equal(saved.phone, owner.user.phone);
  assert.equal(saved.managerProfile.preferredName, "Kadi");
  assert.equal(saved.managerProfile.theme, "light");
  assert.equal(saved.managerProfile.revision, 3);
  for (const key of ["emailChange", "verificationToken", "verificationTokenExpiresAt", "resetPasswordToken", "resetPasswordExpiresAt"])
    assert.ok(saved[key] == null, key + " should be removed");
  await me(owner).expect(401);
  await me(otherSession).expect(401);
  await me({ token: oldLogin.accessToken }).expect(401);
  await confirm(owner, company, proof).expect(401);
  await login(owner.user.email, owner.password).expect(401);
  const fresh = (await login(next, owner.password).expect(200)).body.data;
  assert.equal(fresh.user.id, owner.user.id);
  assert.equal(fresh.user.email, next);
  await confirm({ token: fresh.accessToken }, company, proof).expect(400);
  assert.deepEqual(await Membership.find({ company }).lean(), roster);
  assert.deepEqual(await balances(), before);
  assert.deepEqual(await Book.findOne({ company }).lean(), book);
});

test("request checks the password, address and payload before sending any code", async () => {
  const owner = await account();
  const company = await workspace(owner);
  const before = deliveries.length;
  const bad = await send(owner, company, address(), randomUUID()).expect(400);
  assert.equal(bad.body.errorCode, "CURRENT_PASSWORD_INVALID");
  for (const newEmail of [owner.user.email.toUpperCase(), "invalide", "two@at@example.test"]) {
    const res = await send(owner, company, newEmail);
    assert.ok([400, 422].includes(res.status));
  }
  const direct = await call(owner, company, "", "patch").send({ revision: 3, email: address() });
  assert.equal(direct.status, 400);
  assert.equal(deliveries.length, before);
  await unchanged(owner);
});

test("a failed mail handoff leaves no usable challenge and does not change the account", async (t) => {
  const owner = await account();
  const company = await workspace(owner);
  const sink = t.mock.method(console, "log", (line) => {
    if (String(line).startsWith("[DEV EMAIL]")) throw Error("synthetic transport failure");
  });
  const failed = await send(owner, company, address()).expect(503);
  sink.mock.restore();
  assert.equal(failed.body.errorCode, "EMAIL_SEND_ERROR");
  assert.ok(!(await User.findById(owner.user.id).select("+emailChange")).emailChange);
  await unchanged(owner);
  await issue(owner, company, address());
});

test("the request requires verified manager access to the selected Correspondants company", async () => {
  const owner = await account();
  const company = await workspace(owner);
  const other = await account();
  const elsewhere = await workspace(other);
  const before = deliveries.length;
  await request(server).post("/api/v1/manager/" + company + "/profile/email/request").expect(401);
  await send(owner, company, address()).set("x-company-id", elsewhere).expect(403);
  await send(other, company, address()).expect(403);
  await Membership.create({ company, user: other.user.id, role: "employee", currency: "FCFA" });
  await send(other, company, address()).expect(403);
  await User.updateOne({ _id: owner.user.id }, { isVerified: false });
  await send(owner, company, address()).expect(403);
  await User.updateOne({ _id: owner.user.id }, { isVerified: true });
  await Company.updateOne({ _id: company }, { correspondentWorkspace: false });
  await send(owner, company, address()).expect(403);
  assert.equal(deliveries.length, before);
  await unchanged(owner);
});

test("confirmation is isolated by company, user and session and rechecks current rights", async () => {
  const owner = await account();
  const company = await workspace(owner);
  const second = await workspace(owner);
  const peer = await account();
  await Membership.create({ company, user: peer.user.id, role: "manager", currency: "FCFA" });
  const proof = await issue(owner, company, address());
  for (const [actor, scope] of [[owner, second], [peer, company], [{ token: tokenFor(owner.user) }, company]]) {
    const denied = await confirm(actor, scope, proof);
    assert.ok([400, 403].includes(denied.status));
    assert.ok(!denied.text.includes(proof.challengeId));
  }
  await confirm(owner, company, proof).set("x-company-id", second).expect(403);
  await Membership.updateOne({ company, user: owner.user.id }, { status: "suspended" });
  await confirm(owner, company, proof).expect(403);
  await unchanged(owner);
  await unchanged(peer);
});

test("a wrong code never changes the account and five wrong attempts invalidate the challenge", async () => {
  const owner = await account();
  const company = await workspace(owner);
  const proof = await issue(owner, company, address());
  const wrong = proof.verificationCode === "100000" ? "200000" : "100000";
  for (let i = 0; i < 5; i++)
    await confirm(owner, company, { ...proof, verificationCode: wrong }).expect(400);
  await confirm(owner, company, proof).expect(400);
  await unchanged(owner);
});

test("resends respect a shared cooldown, replace previous codes and expire after ten minutes", async (t) => {
  const owner = await account();
  const company = await workspace(owner);
  const second = await workspace(owner);
  const first = await issue(owner, company, address());
  const before = deliveries.length;
  await send(owner, second, address()).expect(429);
  assert.equal(deliveries.length, before);
  const now = Date.now();
  let offset = 61000;
  t.mock.method(Date, "now", () => now + offset);
  const renewed = await issue(owner, company, address());
  await confirm(owner, company, first).expect(400);
  offset += 601000;
  await confirm(owner, company, renewed).expect(400);
  await unchanged(owner);
});

test("a registered address is not disclosed before verification and cannot replace the owner", async () => {
  const owner = await account();
  const company = await workspace(owner);
  const peer = await account();
  const proof = await issue(owner, company, peer.user.email);
  const refusal = await confirm(owner, company, proof).expect(409);
  assert.ok(!refusal.text.includes(peer.user.id) && !refusal.text.includes(peer.user.email));
  await unchanged(owner);
  await unchanged(peer);
});

test("only one confirmation of a given challenge can succeed", async () => {
  const owner = await account();
  const company = await workspace(owner);
  const proof = await issue(owner, company, address());
  const responses = await Promise.all([confirm(owner, company, proof), confirm(owner, company, proof)]);
  assert.equal(responses.filter((r) => r.status === 200).length, 1);
  assert.ok(responses.some((r) => [400, 401, 403, 409].includes(r.status)));
  assert.equal((await User.findById(owner.user.id)).tokenVersion, owner.user.tokenVersion + 1);
});

test("a concurrent password recovery cannot leave a reset link bound to the old address", async () => {
  const owner = await account();
  const company = await workspace(owner);
  const next = address();
  const proof = await issue(owner, company, next);
  const recover = (email) => request(server).post("/api/v1/auth/forgot-password").send({ email }).expect(200);
  await Promise.all([confirm(owner, company, proof).expect(200), recover(owner.user.email)]);
  await recover(owner.user.email);
  const changed = await User.findById(owner.user.id).lean();
  assert.equal(changed.email, next);
  assert.ok(!changed.resetPasswordToken && !changed.resetPasswordExpiresAt);
  await recover(next);
  assert.ok((await User.findById(owner.user.id).lean()).resetPasswordToken);
});

test("two verified requests cannot claim the same new address concurrently", async () => {
  const agents = [await account(), await account()];
  const target = address();
  const companies = await Promise.all(agents.map(workspace));
  const proofs = [];
  for (const [i, actor] of agents.entries()) proofs.push(await issue(actor, companies[i], target));
  const responses = await Promise.all(agents.map((actor, i) => confirm(actor, companies[i], proofs[i])));
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const winner = responses.findIndex((r) => r.status === 200);
  assert.equal((await User.findOne({ email: target })).id, agents[winner].user.id);
  await unchanged(agents[1 - winner]);
});
