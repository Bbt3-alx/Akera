import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test, before, after } from "node:test";
import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import User from "../models/User.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import { Book, Command } from "../manager/models.js";
import { blankState } from "../manager/core.js";
import { errorHandler } from "../middlewares/errorHandler.js";
import router from "../manager/routes.js";

let db, server, http;
before(async () => {
  process.env.JWT_SECRET = randomUUID();
  db = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: { count: 1 },
  });
  await mongoose.connect(db.getUri(), { autoIndex: false, autoCreate: false });
  for (const model of Object.values(mongoose.models)) await model.createCollection();
  await Command.createIndexes();
  const app = express();
  app.use(express.json());
  app.use("/manager", router);
  app.use(errorHandler);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  http = request(server);
});
after(async () => {
  server?.close();
  await mongoose.disconnect();
  await db?.stop();
});

const id = "order-01";
const million = 1_000_000;
async function setup() {
  const users = await Promise.all(
    ["Moussa", "Aïssatou", "Ibrahima"].map(async (firstName, index) => {
      const user = await User.create({
        firstName,
        lastName: "Fictif",
        email: randomUUID() + "@example.test",
        isVerified: true,
        password: randomUUID(),
      });
      const pin = "62840" + index;
      await User.updateOne({ _id: user.id }, { transactionPinHash: await bcrypt.hash(pin, 4) });
      return { name: firstName, id: user.id, version: user.tokenVersion, pin };
    }),
  );
  const [owner, a, b] = users;
  const company = await Company.create({
    name: "Bureau fictif",
    address: "Conakry",
    contact: "Test",
    code: randomUUID(),
    manager: new mongoose.Types.ObjectId(),
    baseCurrency: "FCFA",
    correspondentWorkspace: true,
    transferWorkflows: ["correspondent_collection"],
  });
  const membership = await Membership.create({
    company: company.id,
    user: owner.id,
    role: "partner",
    currency: "GNF",
  });
  const s = blankState();
  const memberId = randomUUID();
  s.companyId = company.id;
  s.settings.rate = 16.4;
  s.members.push({
    id: memberId,
    userId: owner.id,
    name: owner.name,
    membershipId: membership.id,
    role: "correspondent",
    status: "active",
    gnf: 38 * million,
  });
  s.private.teams = [
    {
      memberId,
      ownerId: owner.id,
      membershipId: membership.id,
      members: [a, b].map((user) => ({
        id: randomUUID(),
        name: user.name,
        userId: user.id,
        status: "active",
        permissions: ["order"],
      })),
    },
  ];
  s.orders.push({
    id,
    ref: "RT-01",
    recipient: "Destinataire fictif",
    correspondentId: memberId,
    amount: 30 * million,
    sent: 0,
    deliveries: [],
    cancelled: false,
    at: new Date().toISOString(),
  });
  await Book.create({ company: company.id, data: s });
  function device(user, generic = false) {
    const token = jwt.sign(
      { sub: user.id, tokenVersion: user.version, jti: randomUUID() },
      process.env.JWT_SECRET,
    );
    const path =
      user === owner
        ? company.id + (generic ? "" : "/correspondent")
        : "collaborator/" + company.id + "/" + memberId;
    const api = (method, suffix = "") =>
      http[method]("/manager/" + path + suffix)
        .set("Authorization", "Bearer " + token)
        .set("x-company-id", company.id);
    const read = async () => (await api("get").expect(200)).body;
    const send = (state, action, payload, key = randomUUID()) =>
      api("post", "/commands").send({
        action,
        payload,
        commandId: key,
        revision: state.revision,
        privateRevision: state.privateRevision,
      });
    const post = async (action, payload, status = 200) =>
      (await send(await read(), action, payload).expect(status)).body;
    const recover = async (commandId) =>
      (await api("post", "/recover").send({ commandId }).expect(200)).body;
    return { read, send, post, recover, pin: user.pin, name: user.name, user };
  }
  return {
    a: device(a),
    b: device(b),
    holder: device(owner),
    partner: device(owner, true),
    device,
  };
}

test("Une prise en charge nécessite un PIN configuré avant toute remise physique", async () => {
  const { a, b } = await setup();
  await User.updateOne({ _id: a.user.id }, { $unset: { transactionPinHash: 1 } });
  await a.post("orderClaim", { id, token: randomUUID() }, 403);
  assert.equal((await b.read()).orders[0].claim, undefined);
});

test("Prises simultanées et confirmations concurrentes, session distincte et accès partenaire hors guichet", async () => {
  const { a, b, holder, partner, device } = await setup();
  const callers = await Promise.all(
    [a, b].map(async (caller) => ({
      caller,
      state: await caller.read(),
      token: randomUUID(),
    })),
  );
  const claims = await Promise.all(
    callers.map(({ caller, state, token }) => caller.send(state, "orderClaim", { id, token })),
  );
  assert.deepEqual(claims.map((r) => r.status).sort(), [200, 409]);
  const index = claims.findIndex((r) => r.status === 200);
  const { caller, token } = callers[index];
  const peer = callers[1 - index].caller;
  const claimId = claims[index].body.result.claimId;
  const delivery = { id, amount: 10 * million, claimId, token, attested: true, pin: caller.pin };
  const current = await holder.read();
  assert.equal(current.orders[0].claim.actor, caller.name);
  assert.equal(current.held, 38 * million);
  assert.equal(current.locked, 30 * million);
  await partner.send(current, "orderDeliver", { id, amount: 1, pin: holder.pin }).expect(409);
  await partner.send(current, "orderClaim", { id, token: randomUUID() }).expect(409);
  await peer.post("orderDeliver", { ...delivery, pin: peer.pin }, 403);
  await device(caller.user).post("orderDeliver", delivery, 403);
  await caller.post("orderDeliver", { ...delivery, pin: holder.pin }, 401);
  const state = await caller.read();
  const keys = [randomUUID(), randomUUID()];
  const replies = await Promise.all(
    keys.map((key) => caller.send(state, "orderDeliver", delivery, key)),
  );
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const appliedKey = keys[replies.findIndex((r) => r.status === 200)];
  const recovered = await caller.recover(appliedKey);
  assert.equal(recovered.applied, true);
  assert.equal(recovered.state.orders[0].deliveries.length, 1);
  await caller.send(state, "orderDeliver", delivery, appliedKey).expect(200);
  const online = await peer.read();
  assert.equal(online.orders[0].sent, 10 * million);
  assert.equal(online.orders[0].deliveries.length, 0);
  assert.equal(online.activity.length, 0);
  const nextToken = randomUUID();
  const next = await peer.post("orderClaim", { id, token: nextToken });
  await peer.post("orderDeliver", {
    id,
    amount: 20 * million,
    attested: true,
    pin: peer.pin,
    claimId: next.result.claimId,
    token: nextToken,
  });
  const result = await holder.read();
  assert.equal(result.held, 8 * million);
  assert.equal(result.locked, 0);
  assert.deepEqual(
    result.orders[0].deliveries.map((d) => d.actor),
    [caller.name, peer.name],
  );
  assert.equal((await caller.read()).activity.length, 1);
  assert.equal((await peer.read()).activity.length, 1);
});

test("Coupure avant validation : commande tardive scellée et décision du seul titulaire", async () => {
  const { a, b, holder } = await setup();
  const token = randomUUID();
  const { result, state } = await a.post("orderClaim", { id, token });
  const claimId = result.claimId;
  const key = randomUUID();
  assert.equal((await a.recover(key)).applied, false);
  await a
    .send(state, "orderDeliver", { id, token, claimId, pin: a.pin, amount: 1, attested: true }, key)
    .expect(409);
  await a.post("orderReview", { id, token, claimId });
  assert.equal((await holder.read()).orders[0].claim.status, "review");
  await b.post("orderClaim", { id, token: randomUUID() }, 409);
  const payload = {
    id,
    claimId,
    reason: "Remise constatée",
    amount: 10 * million,
    pin: holder.pin,
  };
  await a.post("orderResolve", { ...payload, pin: a.pin }, 403);
  await holder.post("orderResolve", { ...payload, reason: "" }, 400);
  await holder.post("orderResolve", { ...payload, pin: a.pin }, 401);
  const { state: final } = await holder.post("orderResolve", payload);
  await holder.post("orderResolve", payload, 409);
  assert.equal(final.held, 28 * million);
  assert.equal(final.locked, 20 * million);
  assert.equal(final.orders[0].verifications[0].actor, "Aïssatou");
  assert.equal(final.orders[0].verifications[0].verifiedBy, "Moussa Fictif");
  assert.equal((await a.read()).orders[0].deliveries[0].mine, true);
});
