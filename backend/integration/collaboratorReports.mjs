import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import request from "supertest";
import { activityReport, reportCsv, reportPdf } from "../manager/collaboratorReports.js";
import { blankState } from "../manager/core.js";
import { delegatedSession, recordLocal } from "../manager/delegation.js";
import { Book, Command } from "../manager/models.js";
import { paymentActions } from "../manager/payments.js";
import router from "../manager/routes.js";
import { errorHandler } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import User from "../models/User.js";

const filter = { scope: "team", revision: 4, privateRevision: 1 };
const first = "a".repeat(24);
const second = "aaaa" + "b".repeat(20);
const row = {
  at: "2026-11-01T23:59:59.999Z",
  kind: "cash",
  name: "Client A",
  ref: "TR-01",
  actor: "Awa Diallo",
  actorKey: first,
  amount: 16450000,
  status: "pending",
  mine: true,
  transferId: "internal",
  receipt: "private",
  id: "raw",
  note: "omitted",
};
const sample = {
  revision: 4,
  privateRevision: 1,
  permissions: ["transfer", "reports"],
  ownerName: "Kalil Test",
  companyName: "Bureau test",
  name: "Awa Diallo",
  activity: [
    row,
    {
      ...row,
      actorKey: second,
      name: "Client B",
      ref: "TR-02",
      at: "2026-11-02T00:00:00.000Z",
      mine: false,
      amount: 2000000,
    },
  ],
};

test("les filtres bornent les jours UTC et distinguent les homonymes sans publier leurs clés", () => {
  const own = activityReport(sample, { ...filter, scope: "personal" });
  assert.equal(own.rows.length, 1);
  assert.equal(own.rows[0].actor, "Awa Diallo");
  assert.deepEqual(own.totals, { transfers: 1, collected: 16450000, delivered: 0, refunded: 0 });
  const team = activityReport(sample, {
    ...filter,
    from: "2026-11-02",
    to: "2026-11-02",
    term: "  a pAyEr  ",
    status: "pending",
    kind: "cash",
    author: second,
  });
  assert.equal(team.rows.length, 1);
  assert.equal(team.rows[0].actor, "Awa Diallo · AAAAB");
  assert.equal(team.rows[0].name, "Client B");
  assert.equal(team.totals.collected, 2000000);
  assert.doesNotMatch(JSON.stringify(team), /actorKey|internal|private|raw|omitted|Client A/);
  assert.equal(
    activityReport(sample, { ...filter, author: first }).rows[0].actor,
    "Awa Diallo · AAAAA",
  );
  for (const f of [
    { term: "inconnu" },
    { status: "paid" },
    { kind: "advance" },
    { to: "2026-10-31" },
  ])
    assert.deepEqual(activityReport(sample, { ...filter, ...f }).rows, []);
});

test("un montant avancé ne gonfle pas les encaissements et les événements restent sans montant", () => {
  const activity = ["cash", "advance", "repayment", "refund", "default", "order", "name"].map(
    (kind, i) => ({ ...row, kind, amount: 1000 * (i + 1) }),
  );
  const result = activityReport({ ...sample, activity }, filter);
  assert.deepEqual(result.totals, {
    transfers: 2,
    collected: 4000,
    delivered: 6000,
    refunded: 4000,
  });
  assert.deepEqual(
    result.rows.map((r) => r.amount),
    [1000, 2000, 3000, 4000, null, 6000, null],
  );
});

test("les filtres invalides, les révisions périmées et la perte du droit échouent sans élargir la sélection", () => {
  for (const invalid of [
    { kind: "constructor" },
    { status: "pending " },
    { term: {} },
    { scope: "all" },
    { from: "2026-02-29" },
    { to: "2026-00-20" },
    { from: "2026-11-03", to: "2026-11-01" },
    { author: ["wrong"] },
    { author: first, scope: "personal" },
  ])
    assert.throws(() => activityReport(sample, { ...filter, ...invalid }), { statusCode: 400 });
  for (const invalid of [{ revision: 3 }, { privateRevision: 2 }, { privateRevision: undefined }])
    assert.throws(() => activityReport(sample, { ...filter, ...invalid }), { statusCode: 409 });
  assert.throws(() => activityReport({ ...sample, permissions: ["transfer"] }, filter), {
    statusCode: 403,
  });
});

test("le CSV UTF-8 neutralise les formules et garde une ligne par opération", () => {
  for (const prefix of ["=", "+", "-", "@", "\t =", "\u200B+", "＝"]) {
    const name = prefix + 'TEST;"double"\r\nligne';
    const csv = reportCsv(
      activityReport({ ...sample, activity: [{ ...row, name, actor: "@Nom" }] }, filter),
    );
    assert.ok(csv.startsWith('\uFEFF"Date (UTC)"'));
    const lines = csv.split("\r\n");
    assert.equal(lines.length, 3);
    assert.match(lines[1], /;"'[^"]*TEST;""double"" ligne";"'@Nom";/);
    assert.match(lines[1], /;16450000$/);
    assert.doesNotMatch(csv, /internal|private|raw|omitted/);
  }
});

test("PDF paginé pour les noms longs et les montants importants, page unique si la sélection est vide", async () => {
  const activity = Array.from({ length: 48 }, (_, i) => ({
    ...row,
    name: "Nom long ".repeat(18),
    actor: "Collaboratrice ".repeat(10),
    amount: 100000000000 + i,
  }));
  const pages = async (activity) => {
    const bytes = await reportPdf(activityReport({ ...sample, activity }, filter));
    assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
    return bytes.toString("latin1").match(/\/Type \/Page\b/g).length;
  };
  assert.ok((await pages(activity)) > 1);
  assert.equal(await pages([]), 1);
});

test("HTTP · chaque export relit l’établissement et les droits, sans écriture ni fuite vers le journal personnel", async (t) => {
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
  const [holder, operator, peer] = await Promise.all(
    ["Kalil", "Aïssatou", "Ibrahima"].map((firstName) =>
      User.create({
        firstName,
        lastName: "Fictif",
        email: randomUUID() + "@example.test",
        password: randomUUID(),
        isVerified: true,
      }),
    ),
  );
  const company = await Company.create({
    name: "Bureau fictif",
    contact: "Test",
    address: "Conakry",
    code: randomUUID(),
    manager: new mongoose.Types.ObjectId(),
    baseCurrency: "FCFA",
    correspondentWorkspace: true,
    transferWorkflows: ["correspondent_collection"],
  });
  const membership = await Membership.create({
    company: company.id,
    user: holder.id,
    role: "partner",
    currency: "GNF",
  });
  const s = blankState();
  const memberId = randomUUID();
  s.companyId = company.id;
  s.settings.rate = 16.4;
  s.members.push({
    id: memberId,
    membershipId: membership.id,
    userId: holder.id,
    role: "correspondent",
    name: holder.firstName,
    status: "active",
    gnf: 0,
  });
  s.private.teams = [
    {
      memberId,
      membershipId: membership.id,
      ownerId: holder.id,
      members: [operator, peer].map((user) => ({
        id: randomUUID(),
        userId: user.id,
        name: user.firstName,
        status: "active",
        permissions: ["transfer", "reports"],
      })),
    },
  ];
  for (const [user, client] of [
    [operator, "Client A"],
    [peer, "Client B"],
  ]) {
    const v = delegatedSession(s, memberId, user.id);
    const ctx = {
      memberId,
      actorName: user.firstName,
      role: "correspondent",
      now: row.at,
      pinVerified: true,
      correspondentWorkspace: true,
      delegated: true,
    };
    const input = {
      amount: 1000000,
      clientRate: 16.5,
      beneficiary: "Bénéficiaire confidentiel",
      client,
    };
    const result = paymentActions.collectTransfer(s, input, ctx);
    recordLocal(s, v, "collectTransfer", input, result, ctx);
  }
  await Book.create({ company: company.id, data: s });
  const before = await Book.findOne({ company: company.id }).lean();
  const app = express();
  app.use(express.json());
  app.use("/manager", router);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const http = request(server);
  const auth = jwt.sign(
    { sub: operator.id, tokenVersion: operator.tokenVersion },
    process.env.JWT_SECRET,
  );
  const base = "/manager/collaborator/" + company.id + "/";
  const post = (format, body, id = memberId) =>
    http
      .post(base + id + "/reports/" + format)
      .set("Authorization", "Bearer " + auth)
      .send(body);
  const team = { scope: "team", revision: s.revision, privateRevision: 0 };
  const personal = { ...team, scope: "personal" };
  const preview = await post("preview", team)
    .expect(200)
    .expect("Cache-Control", /no-store/);
  assert.equal(preview.body.totals.collected, 33000000);
  assert.equal(preview.body.rows.length, 2);
  const csv = await post("csv", { ...personal, rows: preview.body.rows })
    .expect(200)
    .expect("Content-Type", /text\/csv/)
    .expect("Content-Disposition", /attachment/);
  assert.match(csv.text, /Client A/);
  assert.doesNotMatch(csv.text, /Client B|Bénéficiaire|16400000/);
  for (const transfer of s.transfers) assert.ok(!csv.text.includes(transfer.code));
  const pdf = await post("pdf", team)
    .expect(200)
    .expect("Content-Type", /application\/pdf/)
    .expect("Content-Disposition", /inline/);
  assert.equal(pdf.body.subarray(0, 4).toString(), "%PDF");
  await post("csv", team, randomUUID()).expect(403);
  await post("preview", { ...team, revision: team.revision + 1 }).expect(409);
  assert.deepEqual(await Book.findOne({ company: company.id }).lean(), before);
  assert.equal(await Command.countDocuments(), 0);
  await Book.updateOne(
    { company: company.id },
    { $set: { "data.private.teams.0.members.0.permissions": ["transfer"] } },
  );
  for (const format of ["csv", "pdf", "preview"]) await post(format, team).expect(403);
  await post("csv", personal).expect(200);
  await Membership.updateOne({ _id: membership.id }, { status: "suspended" });
  await post("pdf", personal).expect(403);
});
