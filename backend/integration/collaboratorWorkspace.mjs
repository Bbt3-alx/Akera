import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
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
import { authorizeLocal, delegatedSession, delegatedView } from "../manager/delegation.js";

const rights = ["transfer", "rate", "advance", "repay", "order", "reports"];
const pin = "253807";
const client = { name: "Mamadou Fictif", phone: "+224 000 000 001" };
const cash = {
  client: client.name,
  beneficiary: "Bénéficiaire fictif",
  amount: 1000000,
  clientRate: 16.5,
};
const ownerId = randomUUID();
function fixture(owner, a, b) {
  const s = blankState();
  s.settings = { rate: 16.4, roundFCFA: 100, roundGNF: 100, threshold: 50000000 };
  const m = {
    id: ownerId,
    userId: owner,
    name: "Moussa",
    role: "correspondent",
    status: "active",
    gnf: 0,
    membershipId: randomUUID(),
  };
  s.members.push(m);
  s.private.clientRates = { [ownerId]: 16.5 };
  s.private.teams = [
    {
      memberId: ownerId,
      ownerId: owner,
      membershipId: m.membershipId,
      members: [a, b].map((userId, i) => ({
        id: randomUUID(),
        userId,
        name: i ? "Ibrahima" : "Aïssatou",
        status: "active",
        permissions: rights,
      })),
    },
  ];
  return s;
}
test("les 64 profils de permissions sont vérifiés indépendamment côté serveur", () => {
  const s = fixture("m", "a", "b");
  for (let mask = 0; mask < 64; mask++) {
    const allowed = rights.filter((_, i) => mask & (1 << i));
    s.private.teams[0].members[0].permissions = allowed;
    if (!mask) {
      assert.throws(() => delegatedSession(s, ownerId, "a"), { statusCode: 403 });
      continue;
    }
    const v = delegatedSession(s, ownerId, "a");
    const check = (action, p, pass) => {
      const fn = () => authorizeLocal(s, v, action, p);
      if (pass) assert.doesNotThrow(fn);
      else assert.throws(fn, { statusCode: 403 }, action + " " + mask);
    };
    for (const advance of [true, false]) {
      const can = allowed.includes(advance ? "advance" : "transfer");
      check("collectTransfer", { ...cash, advance }, can);
      check(
        "collectTransfer",
        { ...cash, advance, clientRate: 16.45 },
        can && allowed.includes("rate"),
      );
    }
    check("saveClient", client, allowed.includes("advance"));
    check("orderClaim", {}, allowed.includes("order"));
    for (const key of [
      "orderResolve",
      "setClientRate",
      "coverAdvance",
      "reconcileTransfer",
      "refundTransfer",
      "withdrawProfit",
      "inviteCollaborator",
      "editCollaborator",
      "payTransfer",
      "adopt",
      "orderCreate",
    ])
      check(key, {}, false);
    const state = delegatedView(s, v);
    for (const key of ["team", "private", "finance", "journal", "held", "available", "members"])
      assert.equal(state[key], undefined);
    assert.equal(state.settings?.rate, undefined);
  }
});

let db, server, http;
before(async () => {
  process.env.JWT_SECRET = randomUUID();
  db = await MongoMemoryReplSet.create({
    binary: { version: "7.0.26" },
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

async function setup() {
  const users = await Promise.all(
    ["Moussa", "Aïssatou", "Ibrahima"].map((firstName) =>
      User.create({
        firstName,
        lastName: "Fictif",
        email: randomUUID() + "@example.test",
        isVerified: true,
        password: randomUUID(),
      }),
    ),
  );
  await User.updateMany(
    { _id: { $in: users.map((u) => u.id) } },
    { transactionPinHash: await bcrypt.hash(pin, 4) },
  );
  const [m, a, b] = users;
  const c = await Company.create({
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
    company: c.id,
    user: m.id,
    role: "partner",
    currency: "GNF",
  });
  const s = fixture(m.id, a.id, b.id);
  s.companyId = c.id;
  s.members[0].membershipId = s.private.teams[0].membershipId = membership.id;
  await Book.create({ company: c.id, data: s });
  const api = (user, method = "get", suffix = "", target = ownerId) => {
    const token = jwt.sign(
      { sub: user.id, tokenVersion: user.tokenVersion },
      process.env.JWT_SECRET,
    );
    const base = user === m ? c.id + "/correspondent" : "collaborator/" + c.id + "/" + target;
    return http[method]("/manager/" + base + suffix)
      .set("Authorization", "Bearer " + token)
      .set("x-company-id", c.id);
  };
  const read = async (user) => (await api(user).expect(200)).body;
  const send = (user, state, action, payload = {}, commandId = randomUUID()) =>
    api(user, "post", "/commands").send({
      action,
      payload: { pin, ...payload },
      commandId,
      revision: state.revision,
      privateRevision: state.privateRevision,
    });
  const post = async (user, action, payload, expected = 200) =>
    (await send(user, await read(user), action, payload).expect(expected)).body;
  const edit = async (user, permissions) =>
    post(m, "editCollaborator", {
      operation: "update",
      permissions,
      id: s.private.teams[0].members[user === a ? 0 : 1].id,
    });
  return { c, m, a, b, api, post, send, read, edit, membership };
}
test("collecte, code initial et PDF personnels, concurrence, suspension et coupure", async () => {
  const { m, a, b, api, read, post, send, edit, membership } = await setup();
  await api(a, "get", "", randomUUID()).expect(403);
  await post(a, "collectTransfer", { ...cash, pin: "222222" }, 401);
  await post(a, "collectTransfer", { ...cash, clientRate: 16.3 }, 400);
  await post(
    a,
    "collectTransfer",
    { ...cash, clientRate: 16.3, acceptLoss: true, coverage: 100000 },
    403,
  );
  const old = await read(a),
    key = randomUUID();
  const pair = await Promise.all([
    send(a, old, "collectTransfer", cash, key),
    send(a, old, "collectTransfer", cash, key),
  ]);
  assert.deepEqual(
    pair.map((r) => r.status),
    [200, 200],
  );
  const good = pair.find((r) => r.body.result.code).body;
  const { code, id, receiptId } = good.result;
  assert.ok(code && id && receiptId);
  assert.equal(pair.filter((r) => r.body.result.code).length, 1);
  assert.equal(good.state.transfers[0].gross, 16500000);
  const recover = async (user, commandId) =>
    (await api(user, "post", "/recover").send({ commandId }).expect(200)).body;
  assert.equal((await recover(a, key)).applied, true);
  assert.equal((await recover(b, key)).applied, false);
  const sealed = randomUUID();
  assert.equal((await recover(a, sealed)).applied, false);
  await send(a, old, "collectTransfer", cash, sealed).expect(409);
  const owner = await read(m);
  assert.equal(owner.transfers.length, 1);
  assert.equal(owner.finance.physical, 16500000);
  const peer = await read(b);
  assert.equal(peer.activity.length, 1);
  assert.equal(peer.transfers.length, 0);
  for (const state of [peer, good.state]) {
    const json = JSON.stringify(state);
    for (const secret of [code, "16400000", "16.4", "companyShare", "available", "earned"])
      assert.equal(json.includes(secret), false);
  }
  const initial = await api(a, "get", "/receipts/" + receiptId)
    .expect(200)
    .expect("Content-Type", /pdf/);
  await api(b, "get", "/receipts/" + receiptId).expect(404);
  await post(b, "revealCode", { transferId: id }, 403);
  await post(a, "revealCode", { transferId: id, pin: "123123" }, 401);
  assert.ok((await post(a, "revealCode", { transferId: id })).result.code === code);
  await post(a, "requestChange", { transferId: id, kind: "cancel", reason: "test" }, 403);
  await post(a, "requestChange", {
    transferId: id,
    kind: "name",
    beneficiary: "Bénéficiaire corrigé",
    reason: "Coquille",
  });
  const corrected = await read(a);
  assert.equal(corrected.transfers.find((t) => t.id === id).beneficiary, "Bénéficiaire corrigé");
  const historical = await api(a, "get", "/receipts/" + receiptId).expect(200);
  assert.ok(Buffer.isBuffer(initial.body) && initial.body.length > 0);
  assert.deepEqual(historical.body, initial.body);
  await edit(a, ["reports"]);
  await post(a, "revealCode", { transferId: id }, 403);
  await post(a, "collectTransfer", cash, 403);
  await Membership.updateOne({ _id: membership.id }, { status: "suspended" });
  await api(b).expect(403);
  await Membership.updateOne({ _id: membership.id }, { status: "active" });
  await api(b).expect(200);
});
test("avance indépendante, attribution de l’impayé, couverture et paiement tardif sans double crédit", async () => {
  const { a, b, m, read, post, edit, send } = await setup();
  await edit(a, ["advance"]);
  const clientId = (await post(a, "saveClient", client)).result.id;
  const { id: transferId } = (
    await post(a, "collectTransfer", { ...cash, advance: true, clientId })
  ).result;
  await post(b, "reportDefault", { transferId }, 403);
  await post(a, "reportDefault", { transferId });
  await post(a, "coverAdvance", { transferId, amount: 16400000 }, 403);
  await post(m, "coverAdvance", { transferId, amount: 16400000 });
  await edit(b, ["repay"]);
  const state = await read(b);
  assert.equal(state.activity.length, 0);
  assert.equal(state.debts[0].debt, 16500000);
  assert.equal(state.transfers.length, 0);
  const payload = { transferId, amount: 16500000 };
  const results = await Promise.all([
    send(b, state, "repayAdvance", payload),
    send(b, state, "repayAdvance", payload),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const settled = await read(a);
  assert.equal(settled.transfers[0].debt, 0);
  assert.equal(settled.transfers[0].reported, false);
  const collector = await read(b);
  assert.equal(collector.activity[0].kind, "repayment");
  assert.equal(collector.receipts.length, 1);
  assert.equal(collector.receipts[0].balance, 0);
  assert.equal((await read(m)).transfers[0].held, 16400000);
});

test("offre, choix du taux et couverture réservée au titulaire, au comptant et à crédit", async () => {
  const { m, a, b, post, read, send, edit } = await setup();
  const initial = await read(a);
  const clientId = (await post(a, "saveClient", client)).result.id;
  const draft = await read(a);
  assert.equal(initial.offerVersion, draft.offerVersion);
  await post(m, "setClientRate", { rate: 16.5 });
  const published = await read(a);
  assert.notEqual(published.offerVersion, draft.offerVersion);
  await send(a, draft, "collectTransfer", cash).expect(409);
  for (const advance of [false, true]) {
    const payload = { ...cash, advance, ...(advance ? { clientId } : {}) };
    const before = await read(a);
    for (let attempt = 0; attempt < 2; attempt++) {
      const blocked = await post(a, "collectTransfer", { ...payload, clientRate: 16.3 }, 400);
      assert.match(blocked.message, /intervention/);
      assert.doesNotMatch(JSON.stringify(blocked), /16[.,]4|100000|marge|perte|entreprise/i);
    }
    assert.deepEqual(await read(a), before);
    for (const [rate, expectedGross] of [
      [16.4, 16400000],
      [16.45, 16450000],
    ]) {
      const response = await post(a, "collectTransfer", { ...payload, clientRate: rate });
      const transfer = response.state.transfers.find((t) => t.id === response.result.id);
      assert.equal(transfer.rate, rate);
      assert.equal(transfer.gross, expectedGross);
      assert.equal(transfer.debt, advance ? transfer.gross : 0);
      assert.equal(response.state.clientRate, 16.5);
      assert.equal((await read(b)).clientRate, 16.5);
    }
  }
  await edit(b, ["transfer"]);
  await post(b, "collectTransfer", { ...cash, clientRate: 16.45 }, 403);
  await post(b, "collectTransfer", { ...cash, advance: true, clientId }, 403);
  await edit(b, ["rate"]);
  await post(b, "collectTransfer", cash, 403);
  await post(b, "setClientRate", { rate: 16.45 }, 403);
  assert.equal((await read(m)).transfers.length, 4);
  const resumed = await post(m, "collectTransfer", {
    ...cash,
    expectedRate: 16.4,
    clientRate: 16.3,
    coverage: 100000,
    acceptLoss: true,
  });
  assert.equal(resumed.state.transfers.length, 5);
  const operator = await read(a);
  assert.equal(operator.transfers.length, 4);
  const entry = operator.activity.find((row) => row.ref === resumed.result.ref);
  assert.equal(entry.actor, [m.firstName, m.lastName].join(" "));
  assert.equal(entry.mine, false);
});

test("remboursement de deux auteurs, homonyme écarté et retrait de Rapports", async () => {
  const { a, b, m, post, read, edit, api } = await setup();
  await edit(a, ["advance"]);
  const clientId = (await post(a, "saveClient", client)).result.id;
  const homonym = (await post(a, "saveClient", { ...client, phone: "+224 000 000 002" })).result.id;
  const debt = { ...cash, clientId, advance: true, currency: "GNF", amount: 11500000 };
  const first = (await post(a, "collectTransfer", debt)).result;
  const other = (await post(m, "collectTransfer", { ...debt, expectedRate: 16.4, amount: 8400000 }))
    .result;
  const unrelated = (
    await post(a, "collectTransfer", { ...debt, clientId: homonym, amount: 5000000 })
  ).result;
  await edit(b, ["reports"]);
  await post(b, "repayAdvance", { transferId: first.id, amount: 100 }, 403);
  assert.equal((await read(b)).activity.length, 3);
  await edit(b, ["repay"]);
  assert.deepEqual((await read(b)).activity, []);
  await post(
    b,
    "repayAdvance",
    { transferId: first.id, amount: 100, allocations: [{ transferId: unrelated.id, amount: 100 }] },
    400,
  );
  const response = await post(b, "repayAdvance", { transferId: first.id, amount: 12000000 });
  const receipt = response.state.receipts[0];
  assert.deepEqual(
    receipt.allocations.map((x) => [x.transferId, x.amount]),
    [
      [first.id, 11500000],
      [other.id, 500000],
    ],
  );
  assert.equal(receipt.balance, 7900000);
  assert.equal(receipt.beneficiary, "");
  assert.equal(response.state.clients.find((row) => row.id === homonym).debt, 5000000);
  assert.equal(response.state.transfers.length, 0);
  assert.equal(response.state.activity[0].actor, "Ibrahima");
  await api(b, "get", "/receipts/" + receipt.id)
    .expect(200)
    .expect("Content-Type", /pdf/);
  await api(a, "get", "/receipts/" + receipt.id).expect(404);
  await edit(a, rights);
  const report = await read(a);
  assert.equal(report.activity.filter((row) => row.mine).length, 2);
  assert.equal(report.activity.length, 4);
  assert.equal(new Set(report.activity.map((row) => row.actorKey)).size, 3);
  await edit(a, ["advance"]);
  const own = await read(a);
  assert.equal(own.activity.length, 2);
  assert.equal(own.transfers.find((t) => t.id === first.id).debt, 0);
});

test("avance de cinq millions et remboursement de deux millions par un autre compte", async () => {
  const { a, b, m, post, read, edit } = await setup();
  await edit(a, ["advance"]);
  await edit(b, ["repay"]);
  const clientId = (await post(a, "saveClient", client)).result.id;
  const { id: transferId } = (
    await post(a, "collectTransfer", {
      ...cash,
      clientId,
      advance: true,
      currency: "GNF",
      amount: 5000000,
    })
  ).result;
  const before = (await read(m)).finance.physical;
  const { state } = await post(b, "repayAdvance", { transferId, amount: 2000000 });
  assert.equal(state.receipts[0].balance, 3000000);
  assert.equal((await read(a)).transfers[0].debt, 3000000);
  assert.equal((await read(m)).finance.physical - before, 2000000);
});

test("une ancienne avance reste bloquée jusqu’au rattachement par Moussa", async () => {
  const { a, b, c, m, post, read, edit } = await setup();
  const clientId = (await post(a, "saveClient", client)).result.id;
  const p = { ...cash, clientId, advance: true, expectedRate: 16.4 };
  const old = (await post(m, "collectTransfer", p)).result;
  const recent = (await post(m, "collectTransfer", p)).result;
  // Simulate a legacy row that has known terms but no verified client link.
  await Book.updateOne(
    { company: c.id },
    { $unset: { ["data.private.terms." + old.id + ".clientId"]: 1 } },
  );
  await edit(b, ["repay"]);
  const state = await read(b);
  assert.equal(state.clients[0].unresolved, true);
  await post(b, "repayAdvance", { transferId: recent.id, amount: 2000000 }, 409);
  const link = {
    transferId: old.id,
    reference: old.ref,
    clientId,
    clientRate: 16.5,
    gross: 16500000,
    repaid: 0,
  };
  await post(a, "reconcileTransfer", link, 403);
  await post(m, "reconcileTransfer", link);
  assert.equal((await read(b)).clients[0].unresolved, false);
  const paid = (await post(b, "repayAdvance", { transferId: recent.id, amount: 2000000 })).state;
  assert.equal(paid.receipts[0].allocations[0].transferId, old.id);
  assert.equal(paid.receipts[0].balance, 31000000);
});
