import assert from "node:assert/strict";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import bcrypt from "bcryptjs";
import express from "express";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import request from "supertest";
import { errorHandler } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import CompanyCashMovement from "../models/CompanyCashMovement.js";
import CompanyMembership from "../models/CompanyMembership.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Receipt from "../models/Receipt.js";
import User from "../models/User.js";
import cashRoutes from "../routes/companyCashRoute.js";
import { generateAccessToken } from "../utils/generateToken.js";

const app = express();
let replica;
const password = randomBytes(24).toString("hex");
const pin = String(randomInt(100000, 1000000));

before(async () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  process.env.MAILTRAP_TOKEN = "unused-local-test";
  delete process.env.AKERA_TEST_SESSION_SECONDS;
  const { default: authRoutes } = await import("../routes/auth.route.js");
  app.use(express.json());
  app.use("/auth", authRoutes);
  app.use("/cash", cashRoutes);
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

async function setup() {
  const user = await User.create({
    firstName: "Awa", lastName: "Test", email: randomUUID() + "@example.test",
    isVerified: true, password: await bcrypt.hash(password, 4),
    transactionPinHash: await bcrypt.hash(pin, 4),
  });
  const company = await Company.create({
    name: "Alpha Test", address: "Site test", contact: "Fictif", code: randomUUID(),
    manager: user._id, baseCurrency: "FCFA",
  });
  const membership = await CompanyMembership.create({
    company: company._id, user: user._id, role: "manager", status: "active",
    currency: "FCFA", balance: 500,
  });
  async function login() {
    const response = await request(app).post("/auth/login").send({ email: user.email, password }).expect(200);
    return response.body.data.accessToken;
  }
  const call = (token, method, path) => request(app)[method](path)
    .set("Authorization", "Bearer " + token)
    .set("x-company-id", company.id);
  const key = randomUUID();
  const deposit = (token, transactionPin = pin) => call(token, "post", "/cash/deposits").send({
    transactionPin, amount: 100, currency: "FCFA", method: "cash", idempotencyKey: key, reference: "QA-DEPOT",
  });
  const logout = token => call(token, "post", "/auth/logout");
  const read = token => call(token, "get", "/cash");
  const me = token => call(token, "get", "/auth/me");
  async function state() {
    const filter = { company: company._id };
    return {
      cash: (await Company.findById(company._id)).balance,
      partner: (await CompanyMembership.findById(membership._id)).balance,
      movements: await CompanyCashMovement.countDocuments(filter),
      references: await CompanyCashMovement.distinct("reference", filter),
      ledger: (await LedgerEntry.find(filter).sort("_id")).map(line =>
        [line.accountCode, line.currency, line.debit, line.credit]),
      receipts: await Receipt.countDocuments(filter),
    };
  }
  return { user, membership, login, deposit, logout, read, me, state };
}

async function denied(req, status, code) {
  const { body } = await req.expect(status);
  assert.equal(body.errorCode, code);
  assert.equal(body.data, undefined);
}

test("AK-11 logout rejects later reads and postings with the same session and no accounting change", async t => {
  const { login, read, me, deposit, logout, state } = await setup();
  const token = await login();
  await read(token).expect(200);
  const initial = await state();
  await logout(token).expect(200);
  const [profile, cash, posting] = await Promise.all([me(token), read(token), deposit(token)]);
  const afterLogout = await state();
  t.diagnostic(JSON.stringify({ phase: "logout", responses: [profile.status, cash.status, posting.status], initial, afterLogout }));
  assert.deepEqual([profile.status, cash.status, posting.status], [401, 401, 401]);
  for (const { body } of [profile, cash, posting]) {
    assert.equal(body.errorCode, "TOKEN_REVOKED");
    assert.equal(body.data, undefined);
  }
  assert.deepEqual(afterLogout, initial);
  await denied(logout(token), 401, "TOKEN_REVOKED");
});

test("AK-11 simultaneous logins are independent and global tokenVersion revocation is preserved", async () => {
  const { user, login, read, logout, deposit, state } = await setup();
  const [first, second] = await Promise.all([login(), login()]);
  assert.ok(jwt.decode(first).jti && jwt.decode(first).jti !== jwt.decode(second).jti);
  await logout(first).expect(200);
  await denied(read(first), 401, "TOKEN_REVOKED");
  await read(second).expect(200);
  await deposit(second).expect(201);
  assert.equal((await state()).cash, 100);
  assert.equal((await User.findById(user.id)).tokenVersion, user.tokenVersion);
  await User.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });
  await denied(read(second), 401, "TOKEN_REVOKED");
});

test("AK-11 a pre-upgrade session can be revoked, persisting only its digest and expiry", async () => {
  const { user, login, read, logout } = await setup();
  const legacy = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion },
    process.env.JWT_SECRET, { expiresIn: "15m" });
  const next = await login();
  await read(legacy).expect(200);
  await logout(legacy).expect(200);
  await denied(read(legacy), 401, "TOKEN_REVOKED");
  await read(next).expect(200);
  const model = mongoose.model("RevokedSession");
  const record = await model.findById(createHash("sha256").update(legacy).digest("hex")).lean();
  assert.ok(record);
  assert.equal(record.expiresAt.getTime(), jwt.decode(legacy).exp * 1000);
  assert.deepEqual(Object.keys(record).sort(), ["_id", "expiresAt"]);
  assert.ok((await model.collection.indexes()).some(index =>
    index.key.expiresAt === 1 && index.expireAfterSeconds === 0));
});

test("AK-11 logout requires its own bearer and protected responses cannot be cached", async () => {
  const { login, read, me, logout } = await setup();
  await denied(request(app).post("/auth/logout"), 401, "AUTH_HEADER_INVALID");
  await denied(logout("invalid"), 401, "TOKEN_INVALID");
  const token = await login();
  await me(token).expect(200).expect("Cache-Control", /no-store/);
  await read(token).expect(200).expect("Cache-Control", /no-store/);
  await logout(token).expect(200).expect("Cache-Control", /no-store/);
  await denied(read(token), 401, "TOKEN_REVOKED");
});

test("AK-11 unavailable revocation storage cannot admit a request or acknowledge logout", async t => {
  const { login, logout, read, deposit, state } = await setup();
  const token = await login();
  const initial = await state();
  const storage = mongoose.model("RevokedSession");
  const unavailable = () => { throw Error("test outage"); };
  const write = t.mock.method(storage, "updateOne", unavailable);
  await denied(logout(token), 503, "SESSION_UNAVAILABLE");
  write.mock.restore();
  await read(token).expect(200);
  const lookup = t.mock.method(storage, "exists", unavailable);
  await denied(read(token), 503, "SESSION_UNAVAILABLE");
  await denied(deposit(token), 503, "SESSION_UNAVAILABLE");
  assert.deepEqual(await state(), initial);
  lookup.mock.restore();
  await logout(token).expect(200);
  await denied(read(token), 401, "TOKEN_REVOKED");
});

test("AK-12 real short session expires before posting and a fresh login restores authorised access", async () => {
  const { login, read, deposit, state } = await setup();
  process.env.AKERA_TEST_SESSION_SECONDS = "3";
  const short = await login().finally(() => { delete process.env.AKERA_TEST_SESSION_SECONDS; });
  const { exp, iat } = jwt.decode(short);
  assert.equal(exp - iat, 3);
  await read(short).expect(200);
  const initial = await state();
  await wait(Math.max(0, exp * 1000 - Date.now()) + 50);
  await Promise.all([
    denied(read(short), 401, "TOKEN_EXPIRED"),
    denied(deposit(short), 401, "TOKEN_EXPIRED"),
  ]);
  assert.deepEqual(await state(), initial);
  const current = await login();
  await read(current).expect(200);
  await denied(read(short), 401, "TOKEN_EXPIRED");
  await read(current).expect(200);
});

test("AK-12 the short duration option is ignored outside test mode and cannot extend validity", async () => {
  const { user } = await setup();
  const lifetime = () => {
    const { exp, iat } = jwt.decode(generateAccessToken(user));
    return exp - iat;
  };
  try {
    process.env.AKERA_TEST_SESSION_SECONDS = "901";
    assert.equal(lifetime(), 900);
    process.env.AKERA_TEST_SESSION_SECONDS = "2";
    process.env.NODE_ENV = "production";
    assert.equal(lifetime(), 900);
  } finally {
    delete process.env.AKERA_TEST_SESSION_SECONDS;
    process.env.NODE_ENV = "test";
  }
});

test("AK-12 a PIN failure and a 403 stay local, one corrected deposit produces only two ledger lines", async t => {
  const { login, membership, deposit, read, me, state } = await setup();
  const token = await login();
  const initial = await state();
  const wrong = String((Number(pin) + 1) % 1000000).padStart(6, "0");
  await denied(deposit(token, wrong), 401, "INVALID_TRANSACTION_PIN");
  await read(token).expect(200);
  assert.deepEqual(await state(), initial);
  await deposit(token).expect(201);
  const recorded = await state();
  t.diagnostic(JSON.stringify({ phase: "pin", responses: [401, 201], initial, recorded }));
  assert.equal(recorded.cash, 100);
  assert.equal(recorded.movements, 1);
  assert.equal(recorded.ledger.length, 2);
  assert.deepEqual(recorded.ledger.map(([, currency, debit, credit]) => [currency, debit, credit]),
    [["FCFA", 100, 0], ["FCFA", 0, 100]]);
  await CompanyMembership.updateOne({ _id: membership.id }, { $set: { status: "suspended" } });
  await denied(read(token), 403, "COMPANY_ACCESS_DENIED");
  await denied(deposit(token), 403, "COMPANY_ACCESS_DENIED");
  await me(token).expect(200);
  assert.deepEqual(await state(), recorded);
});

test("AK-12 a validly signed past expiry has a specific code distinct from a malformed bearer", async () => {
  const { user, read } = await setup();
  const expired = jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion },
    process.env.JWT_SECRET, { expiresIn: -1 });
  await denied(read(expired), 401, "TOKEN_EXPIRED");
  await denied(read("invalid"), 401, "TOKEN_INVALID");
});
