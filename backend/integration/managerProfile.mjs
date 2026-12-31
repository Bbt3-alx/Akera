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
import router from "../manager/routes.js";
import { errorHandler } from "../middlewares/errorHandler.js";
import { xssProtection } from "../middlewares/security.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import User from "../models/User.js";

let replica, server;
const lastLogin = new Date("2026-02-12T10:00:00.000Z");
const defaults = { transfers: true, treasury: true, team: true, checks: true };

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.MAILTRAP_TOKEN = "unused-local-test";
  process.env.EMAIL_DELIVERY_MODE = "console";
  process.env.MONGOMS_RUNTIME_DOWNLOAD = "false";
  const { MongoMemoryReplSet } = await import("mongodb-memory-server");
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: { count: 1, ip: "127.0.0.1", args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri(), { maxPoolSize: 6 });
  const app = express();
  app.use(express.json({ limit: "10kb" }), xssProtection);
  const { default: authRoutes } = await import("../routes/auth.route.js");
  app.use("/api/v1/auth", authRoutes);
  app.use("/api/v1/manager", router);
  app.use(errorHandler);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
  await replica?.stop();
});

async function account(firstName, password = randomUUID()) {
  const user = await User.create({
    firstName,
    lastName: "Test",
    email: randomUUID() + "@example.test",
    password: await bcrypt.hash(password, 4),
    transactionPinHash: randomUUID(),
    lastLogin,
    isVerified: true,
  });
  const token = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET);
  const call = (method, company, suffix = "/profile") =>
    request(server)[method]("/api/v1/manager/" + company + suffix)
      .set("authorization", "Bearer " + token)
      .set("x-company-id", company);
  return {
    user,
    read: (company) => call("get", company),
    logo: (company) => call("get", company, "/company-logo"),
    setLogo: (company, body) => call("patch", company, "/company-logo").send(body),
    change: (company, body) => call("post", company, "/profile/password").send(body),
    update: (company, body) => call("patch", company).send(body),
    workspace: (company) => call("get", company, ""),
  };
}

async function workspace(owner) {
  const company = await Company.create({
    name: "Maison " + randomUUID(),
    code: randomUUID(),
    address: "Test",
    contact: "Test",
    baseCurrency: "FCFA",
    businessType: "transfer",
    transferWorkflows: ["correspondent_collection"],
    enabledModules: ["correspondent_collections"],
    correspondentWorkspace: true,
    manager: owner.user.id,
  });
  await Membership.create({ company: company.id, user: owner.user.id, role: "manager", currency: "FCFA" });
  await Book.create({ company: company.id, data: { ...blankState(), companyId: company.id } });
  return company.id;
}

test("profile edits persist on the owner's account without changing identity, roster or book", async () => {
  const owner = await account("Awa");
  const peer = await account("Binta");
  const company = await workspace(owner);
  await Membership.create({ company, user: peer.user.id, role: "manager", currency: "FCFA" });
  const book = await Book.findOne({ company }).lean();
  const before = (await peer.workspace(company).expect(200)).body;
  const initial = (await owner.read(company).expect(200).expect("Cache-Control", /no-store/)).body;
  assert.deepEqual(initial, {
    companyId: company,
    userId: owner.user.id,
    revision: 0,
    preferredName: "",
    phone: "",
    avatar: "",
    theme: null,
    notifications: defaults,
    lastLogin: lastLogin.toISOString(),
  });

  const values = {
    preferredName: "Awa Kéita",
    avatar: Buffer.alloc(48 * 48 * 3, 100).toString("base64"),
    phone: "+00012345678",
    theme: "system",
    notifications: { ...defaults, treasury: false, team: false },
  };
  const updated = await owner.update(company, {
    ...values,
    revision: 0,
    preferredName: "  Awa   Ke\u0301ita ",
    phone: "+000 12-34 56 78",
  }).expect(200);
  assert.equal(updated.body.revision, 1);
  assert.equal(updated.body.avatar.length, 9216);
  assert.deepEqual(updated.body, { ...initial, ...values, revision: 1 });
  assert.deepEqual((await owner.read(company).expect(200)).body, updated.body);
  assert.deepEqual((await peer.read(company).expect(200)).body, { ...initial, userId: peer.user.id });
  assert.deepEqual((await peer.workspace(company).expect(200)).body, before);
  assert.deepEqual(await Book.findOne({ company }).lean(), book);
  const saved = await User.findById(owner.user.id).select("+transactionPinHash").lean();
  assert.equal(saved.managerProfile, undefined);
  assert.equal(saved.phone, values.phone);
  for (const field of ["firstName", "lastName", "email", "password", "transactionPinHash", "tokenVersion"])
    assert.equal(saved[field], owner.user[field]);

  await owner.update(company, { revision: 1, avatar: "", preferredName: "", phone: "" }).expect(200);
  assert.deepEqual((await owner.read(company).expect(200)).body, {
    ...initial, revision: 2, theme: values.theme, notifications: values.notifications,
  });
});

test("company logo is private to active managers of one workspace and independent of personal photos", async () => {
  const manager = await account("Awa");
  const peer = await account("Binta");
  const a = await workspace(manager);
  const b = await workspace(manager);
  const profile = (await manager.read(a).expect(200)).body;
  const book = await Book.findOne({ company: a }).lean();
  const empty = { companyId: a, userId: manager.user.id, revision: 0, logo: "" };
  const logo = Buffer.alloc(48 * 48 * 3, 255).toString("base64");
  const patch = { revision: 0, logo };
  const saved = { ...empty, revision: 1, logo };
  assert.deepEqual((await manager.logo(a).expect(200).expect("Cache-Control", /no-store/)).body, empty);
  await request(server).get("/api/v1/manager/" + a + "/company-logo").expect(401);
  await manager.logo(a).set("x-company-id", b).expect(403);
  await manager.setLogo(a, patch).set("x-company-id", b).expect(403);
  await manager.setLogo(a, { ...patch, companyId: b }).expect(400);
  assert.deepEqual((await manager.setLogo(a, patch).expect(200)).body, saved);
  assert.deepEqual((await manager.logo(a).expect(200)).body, saved);
  assert.deepEqual((await manager.logo(b).expect(200)).body, { ...empty, companyId: b });
  assert.equal((await Company.findById(a).lean()).workspaceLogo, undefined);
  assert.deepEqual((await manager.read(a).expect(200)).body, profile);
  assert.deepEqual(await Book.findOne({ company: a }).lean(), book);
  for (const membership of [null, { role: "employee" }, { role: "manager", status: "suspended" }]) {
    if (membership) {
      await Membership.updateOne({ company: a, user: peer.user.id }, {
        $set: { currency: "FCFA", status: "active", ...membership },
      }, { upsert: true });
    }
    const denied = await peer.logo(a).expect(403);
    assert.ok(!denied.text.includes(logo));
    await peer.setLogo(a, { revision: 1, logo: "" }).expect(403);
  }
  await Membership.updateOne({ company: a, user: peer.user.id }, { status: "active" });
  assert.deepEqual((await peer.logo(a).expect(200)).body, { ...saved, userId: peer.user.id });
  const cleared = await peer.setLogo(a, { revision: 1, logo: "" }).expect(200);
  assert.deepEqual(cleared.body, { ...empty, userId: peer.user.id, revision: 2 });
  await manager.setLogo(a, patch).expect(409);
  assert.deepEqual((await manager.logo(a).expect(200)).body, { ...empty, revision: 2 });
});

test("company logo refuses concurrent overwrites of the same revision", async () => {
  const manager = await account("Kadi");
  const company = await workspace(manager);
  const writes = await Promise.all(["A", "B"].map((c) =>
    manager.setLogo(company, { revision: 0, logo: c.repeat(9216) }),
  ));
  assert.deepEqual(writes.map((result) => result.status).sort(), [200, 409]);
  assert.deepEqual((await manager.logo(company).expect(200)).body, writes.find((r) => r.status === 200).body);
});

test("two companies share one personal revision and concurrent saves cannot overwrite each other", async () => {
  const owner = await account("Oumou");
  const a = await workspace(owner);
  const b = await workspace(owner);
  const writes = await Promise.all([
    owner.update(a, { revision: 0, preferredName: "Oumou A" }),
    owner.update(b, { revision: 0, preferredName: "Oumou B" }),
  ]);
  assert.deepEqual(writes.map((r) => r.status).sort(), [200, 409]);
  const winner = writes.find((r) => r.status === 200).body;
  assert.equal(winner.revision, 1);
  for (const companyId of [a, b])
    assert.deepEqual((await owner.read(companyId).expect(200)).body, { ...winner, companyId });
  await Membership.updateOne({ user: owner.user.id, company: a }, { $set: { status: "suspended" } });
  await owner.read(a).expect(403);
  await owner.update(a, { revision: 1, theme: "dark" }).expect(403);
  assert.deepEqual((await owner.read(b).expect(200)).body, { ...winner, companyId: b });
});

const credentials = (currentPassword, newPassword = randomUUID()) =>
  ({ currentPassword, newPassword, confirmPassword: newPassword });
const login = (user, password) => request(server).post("/api/v1/auth/login").send({ email: user.email, password });

test("password changes revoke all sessions and reset links, preserving the PIN, profile and other users", async () => {
  const previous = randomUUID();
  const owner = await account("Mariama", previous);
  const peer = await account("Awa");
  const company = await workspace(owner);
  const second = await workspace(owner);
  await Membership.create({ company, user: peer.user.id, role: "manager", currency: "FCFA" });
  const otherSession = (await login(owner.user, previous).expect(200)).body.data.accessToken;
  const token = randomUUID();
  await User.updateOne({ _id: owner.user.id }, { $set: {
    resetPasswordToken: token, resetPasswordExpiresAt: new Date(Date.now() + 60000),
    "managerProfile.preferredName": "Mia",
  } });
  const next = " <été>" + randomUUID() + " ";
  const changed = await owner.change(company, credentials(previous, next))
    .expect(200).expect("Cache-Control", /no-store/).expect("Set-Cookie", /token=;/);
  assert.deepEqual(Object.keys(changed.body), ["message"]);
  assert.equal(changed.text.includes(previous) || changed.text.includes(next), false);
  const saved = await User.findById(owner.user.id).select("+transactionPinHash +managerProfile").lean();
  assert.equal(saved.tokenVersion, owner.user.tokenVersion + 1);
  assert.equal(saved.resetPasswordToken, undefined);
  assert.equal(saved.resetPasswordExpiresAt, undefined);
  assert.equal(saved.transactionPinHash, owner.user.transactionPinHash);
  assert.equal(saved.managerProfile.preferredName, "Mia");
  await owner.read(company).expect(401);
  await owner.read(second).expect(401);
  await request(server).get("/api/v1/auth/me").set("authorization", "Bearer " + otherSession).expect(401);
  await request(server).post("/api/v1/auth/reset-password/" + token).send({ password: randomUUID() }).expect(400);
  await login(owner.user, previous).expect(401);
  const fresh = (await login(owner.user, next).expect(200)).body.data.accessToken;
  await request(server).get("/api/v1/manager/" + second + "/profile").set("authorization", "Bearer " + fresh)
    .set("x-company-id", second).expect(200);
  await peer.read(company).expect(200);
  assert.equal((await User.findById(peer.user.id)).password, peer.user.password);
});

test("reject malformed, reused, unconfirmed and truncated credentials without changing the account", async () => {
  const current = randomUUID();
  const owner = await account("Moussa", current);
  const company = await workspace(owner);
  const attempts = [
    [credentials(current, current), "PASSWORD_REUSED"],
    [{ ...credentials(current, "test<>12345"), confirmPassword: "test&lt;&gt;12345" }, "PASSWORD_MISMATCH"],
    [{ ...credentials(current), userId: owner.user.id }, "VALIDATION_ERROR"],
    [credentials({ $ne: null }), "VALIDATION_ERROR"],
    [{ currentPassword: current, newPassword: randomUUID() }, "VALIDATION_ERROR"],
  ];
  for (const [body, expected] of attempts) {
    assert.equal((await owner.change(company, body).expect(422)).body.errorCode, expected);
  }
  const peer = await account("Bintou", current);
  const other = await workspace(peer);
  for (const invalid of [" <> ", "        ", "😀".repeat(4), "é".repeat(37), "x".repeat(69) + ">"]) {
    assert.equal((await peer.change(other, credentials(current, invalid)).expect(422)).body.errorCode, "VALIDATION_ERROR");
  }
  for (const user of [owner.user, peer.user]) {
    const saved = await User.findById(user.id);
    assert.equal(saved.tokenVersion, user.tokenVersion);
    assert.equal(saved.password, user.password);
  }
});

test("requires a matching company and active manager access to the Correspondants workflow", async () => {
  const current = randomUUID();
  const owner = await account("Mamadou", current);
  const peer = await account("Kadi", current);
  const company = await workspace(owner);
  const other = await workspace(peer);
  const body = credentials(current);
  await request(server).post("/api/v1/manager/" + company + "/profile/password").send(body).expect(401);
  await owner.change(company, body).set("x-company-id", other).expect(403);
  await owner.change(other, body).expect(403);
  await Membership.create({ company, user: peer.user.id, role: "employee", currency: "FCFA" });
  await peer.change(company, body).expect(403);
  await Membership.updateOne({ company, user: peer.user.id }, { role: "manager", status: "suspended" });
  await peer.change(company, body).expect(403);
  await Company.updateOne({ _id: company }, { correspondentWorkspace: false });
  await owner.change(company, body).expect(403);
  assert.equal((await User.findById(owner.user.id)).password, owner.user.password);
  assert.equal((await User.findById(peer.user.id)).password, peer.user.password);
});

test("incorrect current passwords share a per-account limit across companies", async () => {
  const current = randomUUID();
  const owner = await account("Assa", current);
  const a = await workspace(owner);
  const b = await workspace(owner);
  for (const company of [a, b, a, b, a]) {
    const response = await owner.change(company, credentials(randomUUID())).expect(400);
    assert.equal(response.body.errorCode, "CURRENT_PASSWORD_INVALID");
  }
  const blocked = await owner.change(b, credentials(current)).expect(429);
  assert.equal(blocked.body.errorCode, "PASSWORD_RATE_LIMITED");
  await owner.read(a).expect(200);
  await login(owner.user, current).expect(200);
  const peer = await account("Inès", current);
  await peer.change(await workspace(peer), credentials(current, "é".repeat(36))).expect(200);
});

test("only one of two simultaneous password changes across companies can win", async () => {
  const current = randomUUID();
  const owner = await account("Djeneba", current);
  const companies = [await workspace(owner), await workspace(owner)];
  const inputs = [credentials(current), credentials(current)];
  const results = await Promise.all(companies.map((company, i) => owner.change(company, inputs[i])));
  assert.equal(results.filter((result) => result.status === 200).length, 1);
  assert.ok(results.some((result) => [401, 403].includes(result.status)));
  assert.equal((await User.findById(owner.user.id)).tokenVersion, owner.user.tokenVersion + 1);
  for (const [i, result] of results.entries()) {
    await login(owner.user, inputs[i].newPassword).expect(result.status === 200 ? 200 : 401);
  }
});

test("a reset already in progress cannot overwrite a completed password change", async (t) => {
  const current = randomUUID();
  const owner = await account("Fatou", current);
  const company = await workspace(owner);
  const chosen = randomUUID();
  const candidate = randomUUID();
  const issueLink = async () => {
    const token = randomUUID();
    await User.updateOne({ _id: owner.user.id }, { $set: {
      resetPasswordToken: token, resetPasswordExpiresAt: new Date(Date.now() + 60000),
    } });
    return "/api/v1/auth/reset-password/" + token;
  };
  // Interrupt only the final reset write, after the token has been checked.
  const update = User.updateOne.bind(User);
  const duringReset = t.mock.method(User, "updateOne", async (filter, ...args) => {
    if (filter.resetPasswordToken) {
      await owner.change(company, credentials(current, chosen)).expect(200);
    }
    return update(filter, ...args);
  });
  const stale = await request(server).post(await issueLink()).send({ password: candidate }).expect(400);
  assert.equal(stale.body.errorCode, "RESET_TOKEN_INVALID");
  duringReset.mock.restore();
  await login(owner.user, chosen).expect(200);
  await login(owner.user, candidate).expect(401);
  const fresh = await issueLink();
  await request(server).post(fresh).send({ password: candidate }).expect(200);
  await request(server).post(fresh).send({ password: randomUUID() }).expect(400);
  await login(owner.user, candidate).expect(200);
  assert.equal((await User.findById(owner.user.id)).tokenVersion, owner.user.tokenVersion + 2);
});
