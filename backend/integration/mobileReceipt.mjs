import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import { inflateSync } from "node:zlib";
import express from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import request from "supertest";
import { blankState } from "../manager/core.js";
import { mobileReceipt } from "../manager/mobileReceipt.js";
import { Book, Command } from "../manager/models.js";
import router from "../manager/routes.js";
import { errorHandler } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import User from "../models/User.js";

const sample = {
  id: randomUUID(),
  ref: "MM-FICTIF-01",
  source: "request",
  companyName: "Comptoir fictif",
  provider: "orange",
  kind: "deposit",
  amount: 120_000,
  phone: "+22300000000",
  status: "confirmed",
  at: "2027-01-02T14:25:00.000Z",
  confirmedAt: "2027-01-03T16:17:18.000Z",
  operatorRef: "OP-TEST-001",
};
const render = (row) => mobileReceipt({ mobileMoney: { operations: [row] } }, sample.id);

// PDFKit writes these Helvetica text runs as hexadecimal WinAnsi strings.
function content(pdf) {
  const [stream] = pdf.toString("latin1").matchAll(/\nstream\n([\s\S]+?)\nendstream/g);
  const page = inflateSync(Buffer.from(stream[1], "latin1")).toString();
  return [...page.matchAll(/<([\da-f]+)>/gi)]
    .map(([, hex]) => Buffer.from(hex, "hex").toString("latin1"))
    .join("");
}

test("justificatif Mobile Money daté de la confirmation, sans données privées ni auteur", async () => {
  for (const [provider, kind, label] of [
    ["orange", "deposit", "Reçu de dépôt · Orange Money"],
    ["wave", "withdrawal", "Reçu de retrait · Wave"],
  ]) {
    const row = { ...sample, kind, provider };
    const pdf = await render(row);
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
    assert.equal(pdf.toString("latin1").match(/\/Type \/Page\b/g).length, 1);
    const text = content(pdf);
    for (const value of [
      label,
      sample.companyName,
      sample.ref,
      sample.phone,
      sample.operatorRef,
      "120 000 FCFA",
      "03/01/2027",
      "16:17:18 UTC",
      "confirmation enregistrée",
    ])
      assert.ok(text.includes(value), value);
    const extra = await render({
      ...row,
      actor: "Interne",
      clientRate: 16.8,
      notes: "Privé",
      margin: 52000,
      idInternal: "test",
    });
    assert.deepEqual(extra, pdf);
  }
});

test("aucun justificatif pour une opération absente, en attente, refusée ou incomplète", async () => {
  await assert.rejects(mobileReceipt({}, sample.id), { statusCode: 404 });
  for (const status of ["pending", "rejected", undefined])
    await assert.rejects(render({ ...sample, status }), { statusCode: 404 });
  for (const change of [
    { confirmedAt: "" },
    { operatorRef: " " },
    { amount: 0 },
    { kind: "other" },
    { provider: "other" },
  ])
    await assert.rejects(render({ ...sample, ...change }), { statusCode: 409 });
});

test("HTTP · demande, confirmation unique et accès au justificatif selon la délégation active", async (t) => {
  process.env.JWT_SECRET = randomUUID();
  const db = await MongoMemoryReplSet.create({
    binary: { version: "7.0.26" },
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: { count: 1, ip: "127.0.0.1" },
  });
  t.after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });
  await mongoose.connect(db.getUri(), { autoIndex: false, autoCreate: false });
  for (const model of Object.values(mongoose.models)) await model.createCollection();
  await Command.createIndexes();
  const [manager, holder, operator] = await Promise.all(
    ["Manager", "Titulaire", "Collaborateur"].map((firstName) =>
      User.create({
        firstName,
        lastName: "Fictif",
        email: randomUUID() + "@example.test",
        password: randomUUID(),
        isVerified: true,
      }),
    ),
  );
  const pin = String(randomInt(100000, 1000000));
  await User.updateMany(
    { _id: { $in: [operator.id, manager.id, holder.id] } },
    { transactionPinHash: await bcrypt.hash(pin, 4) },
  );
  const company = await Company.create({
    name: "Nom actuel",
    contact: "Test",
    address: "Test",
    code: randomUUID(),
    manager: manager.id,
    baseCurrency: "FCFA",
    correspondentWorkspace: true,
    transferWorkflows: ["correspondent_collection"],
  });
  const [account] = await Membership.create([
    { company: company.id, user: holder.id, role: "partner", currency: "GNF" },
    { company: company.id, user: manager.id, role: "manager", currency: "FCFA" },
  ]);
  const s = blankState();
  const memberId = randomUUID(),
    authorId = randomUUID();
  s.companyId = company.id;
  s.settings = { rate: 16.4, roundFCFA: 100, roundGNF: 100, threshold: 50_000_000 };
  s.cash.main = s.openingCash.main = 1_000_000;
  s.private.clientRates = { [memberId]: 16.5 };
  s.members.push({
    id: memberId,
    membershipId: account.id,
    userId: holder.id,
    role: "correspondent",
    name: holder.firstName,
    status: "active",
    gnf: 0,
  });
  s.private.teams = [
    {
      memberId,
      membershipId: account.id,
      ownerId: holder.id,
      members: [
        {
          id: authorId,
          userId: operator.id,
          name: operator.firstName,
          status: "active",
          permissions: ["transfer", "reports"],
        },
      ],
    },
  ];
  const peer = { ...sample, correspondentId: memberId, correspondentName: holder.firstName };
  const desk = {
    ...sample,
    id: randomUUID(),
    ref: "MM-02",
    source: "counter",
    operatorRef: "OP-02",
  };
  const foreign = {
    ...peer,
    id: randomUUID(),
    ref: "MM-05",
    operatorRef: "OP-05",
    correspondentId: randomUUID(),
  };
  s.mobileMoney = { operations: [desk, peer, foreign] };
  await Book.create({ company: company.id, data: s });
  const server = express()
    .use(express.json())
    .use("/manager", router)
    .use(errorHandler)
    .listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const http = request(server);
  const companyURL = "/manager/" + company.id;
  const holderURL = companyURL + "/correspondent";
  const localURL = "/manager/collaborator/" + company.id + "/" + memberId;
  const api = (user, url, method = "get") =>
    http[method](url)
      .set("x-company-id", company.id)
      .set(
        "Authorization",
        "Bearer " +
          jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET),
      );
  const read = async (user, url) => (await api(user, url).expect(200)).body;
  const command = async (user, url, action, payload, status = 200) => {
    const { revision, privateRevision } = await read(user, url);
    const response = await api(user, url + "/commands", "post")
      .send({
        action,
        revision,
        privateRevision,
        commandId: randomUUID(),
        payload: { ...payload, pin },
      })
      .expect(status);
    return response.body;
  };
  const offer = await read(operator, localURL);
  assert.equal(offer.clientRate, 16.5);
  assert.equal(typeof offer.offerVersion, "string");
  const requestBody = {
    commandId: randomUUID(),
    action: "requestMobile",
    revision: offer.revision,
    privateRevision: offer.privateRevision,
    payload: {
      provider: "wave",
      amount: 123_000,
      phone: "+22300000001",
      pin,
      client: "Client fictif",
      clientRate: offer.clientRate,
      offerVersion: offer.offerVersion,
      currency: "FCFA",
    },
  };
  for (const stale of [{ offerVersion: "expired" }, { clientRate: 17 }])
    await command(operator, localURL, "requestMobile", { ...requestBody.payload, ...stale }, 409);
  const local = await api(operator, localURL + "/commands", "post")
    .send(requestBody)
    .expect(200);
  const { id } = local.body.result;
  assert.equal(Boolean(local.body.result.code), false);
  assert.equal(local.body.state.mobileMoney.operations.length, 1);
  assert.equal(local.body.state.mobileMoney.operations[0].status, "pending");
  const collected = await read(holder, holderURL);
  const transfer = collected.transfers[0];
  assert.equal(collected.transfers.length, 1);
  const deposit = local.body.state.mobileMoney.operations[0];
  assert.equal(deposit.transferId, transfer.id);
  assert.equal(deposit.transferRef, transfer.ref);
  assert.equal(transfer.total, 123_000);
  assert.equal(transfer.canReveal, false);
  assert.equal(collected.held, 2_017_200);
  assert.equal(collected.finance.physical, 2_029_500);
  assert.equal(collected.finance.privateCash, 12_300);
  const waiting = await read(manager, companyURL);
  assert.equal(waiting.cash.main, s.cash.main);
  assert.equal(Boolean(waiting.transfers[0].code), false);
  assert.equal(Boolean(local.body.state.transfers[0].canReveal), false);
  assert.equal(
    Boolean((await Book.findOne({ company: company.id }).lean()).data.transfers[0].code),
    false,
  );
  await command(holder, holderURL, "revealCode", { transferId: transfer.id }, 409);
  const get = (user, url, key = id) => api(user, url + "/mobile-money/" + key + "/proof");
  const viewers = [
    [manager, companyURL],
    [holder, holderURL],
    [operator, localURL],
  ];
  for (const [user, path] of viewers) await get(user, path).expect(404);

  const confirm = {
    commandId: randomUUID(),
    action: "confirmMobile",
    revision: local.body.state.revision,
    payload: { id, operatorRef: "WAVE-TEST-012", pin },
  };
  const submit = (body) => api(manager, companyURL + "/commands", "post").send(body);
  const attempts = [confirm, { ...confirm, commandId: randomUUID() }];
  const responses = await Promise.all(attempts.map(submit));
  assert.deepEqual(responses.map((r) => r.status).sort(), [200, 409]);
  const winner = responses.findIndex((r) => r.status === 200);
  const latest = responses[winner].body.state;
  assert.equal(latest.cash.main, 877_000);
  assert.equal(latest.transfers[0].paid, transfer.total);
  assert.equal(latest.transfers[0].status, "paid");
  assert.equal((await read(holder, holderURL)).held, collected.held);
  await submit(attempts[winner]).expect(200);
  await submit({ ...confirm, commandId: randomUUID(), revision: latest.revision }).expect(409);
  const before = await Book.findOne({ company: company.id }).lean();
  assert.equal(before.data.audit.filter((e) => e.action === "confirmMobile").length, 1);
  assert.equal(before.data.cash.main, 877_000);
  assert.deepEqual(
    before.data.movements.map((m) => m.amount),
    [-123_000],
  );
  assert.equal(before.data.payments.filter((p) => p.transferId === transfer.id).length, 1);
  const expected = await mobileReceipt(latest, id);
  const text = content(expected);
  for (const value of [
    "Wave",
    "123 000 FCFA",
    requestBody.payload.phone,
    confirm.payload.operatorRef,
  ])
    assert.ok(text.includes(value), value);
  for (const [user, path] of viewers) {
    const response = await get(user, path)
      .expect(200)
      .expect("Cache-Control", "private, no-store")
      .expect("Content-Disposition", /^inline/)
      .expect("Content-Type", /application\/pdf/);
    assert.deepEqual(response.body, expected);
  }
  await get(manager, companyURL, desk.id).expect(200);
  await get(holder, companyURL).expect(403);
  await get(manager, holderURL).expect(403);
  await get(holder, holderURL, desk.id).expect(404);
  await get(holder, holderURL, foreign.id).expect(404);
  const historical = await get(holder, holderURL, peer.id).expect(200);
  assert.deepEqual(historical.body, await render(peer));
  await get(operator, localURL, desk.id).expect(404);
  await get(operator, localURL, peer.id).expect(404);
  await get(operator, localURL.replace(memberId, randomUUID())).expect(403);
  assert.deepEqual(await Book.findOne({ company: company.id }).lean(), before);
  assert.equal(await Command.countDocuments({ company: company.id }), 2);
  await t.test("refus du dépôt, réservation GNF puis restitution unique au client", async () => {
    const requested = await command(holder, holderURL, "requestMobile", {
      provider: "orange",
      phone: "+22300000002",
      amount: 100_000,
      currency: "FCFA",
      client: "Autre client fictif",
      clientRate: 16.5,
      expectedRate: 16.4,
    });
    const denied = requested.result.id;
    const transferId = requested.state.mobileMoney.operations.find(
      (r) => r.id === denied,
    ).transferId;
    const declined = await command(manager, companyURL, "rejectMobile", {
      id: denied,
      reason: "Numéro indisponible",
    });
    assert.equal(declined.state.cash.main, latest.cash.main);
    const held = await read(holder, holderURL);
    assert.equal(held.mobileMoney.operations.find((row) => row.id === denied).status, "rejected");
    assert.equal(held.held, collected.held + 1_640_000);
    assert.equal(held.refund, 1_640_000);
    assert.equal(held.finance.physical, collected.finance.physical + 1_650_000);
    assert.equal(held.finance.privateTerms[transferId].refund, 1_650_000);
    await get(holder, holderURL, denied).expect(404);
    await command(
      manager,
      companyURL,
      "confirmMobile",
      { id: denied, operatorRef: "TEST-REFUS" },
      409,
    );
    const returned = await command(holder, holderURL, "refundTransfer", { transferId });
    assert.equal(returned.state.held, collected.held);
    assert.equal(returned.state.refund, 0);
    assert.equal(returned.state.finance.physical, collected.finance.physical);
    await command(holder, holderURL, "refundTransfer", { transferId }, 409);
  });

  await t.test("guichet externe, dépôt en espèces, retrait et refus de découvert", async () => {
    const post = (kind, amount, operatorRef, expected) =>
      command(
        manager,
        companyURL,
        "postMobile",
        { kind, provider: "orange", phone: "+22300000003", amount, operatorRef },
        expected,
      );
    const initial = await read(manager, companyURL);
    const deposit = await post("deposit", 200_000, "ORANGE-DEPOT");
    assert.equal(deposit.state.cash.main, initial.cash.main + 200_000);
    const withdrawal = await post("withdrawal", 50_000, "ORANGE-RETRAIT");
    assert.equal(withdrawal.state.cash.main, initial.cash.main + 150_000);
    await post("withdrawal", withdrawal.state.cash.main + 1, "ORANGE-DECOUVERT", 409);
    const after = await read(manager, companyURL);
    assert.equal(after.cash.main, withdrawal.state.cash.main);
    assert.deepEqual(
      after.movements.slice(initial.movements.length).map((m) => m.amount),
      [200_000, -50_000],
    );
    assert.equal(after.mobileMoney.operations.length, initial.mobileMoney.operations.length + 2);
    assert.equal(after.transfers.length, initial.transfers.length);
    assert.equal((await read(holder, holderURL)).held, collected.held);
    const proof = await get(manager, companyURL, withdrawal.result.id).expect(200);
    assert.ok(content(proof.body).includes("Reçu de retrait"));
    await get(holder, holderURL, deposit.result.id).expect(404);
  });
  await Book.updateOne(
    { company: company.id },
    { $set: { "data.private.teams.0.members.0.permissions": ["reports"] } },
  );
  await command(operator, localURL, "requestMobile", requestBody.payload, 403);
  await get(operator, localURL).expect(404);
  await Membership.updateOne({ _id: account.id }, { status: "suspended" });
  await get(holder, holderURL).expect(403);
  await get(operator, localURL).expect(403);
});
