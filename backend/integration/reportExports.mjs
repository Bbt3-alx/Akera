import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import request from "supertest";
import { inflateRawSync, crc32 } from "node:zlib";
import { printable, delimited } from "../manager/reportFiles.js";
import { workbook } from "../manager/reportWorkbook.js";
import { makeReport } from "../manager/reportRoutes.js";
import { blankState } from "../manager/core.js";
import { delegatedSession, recordLocal } from "../manager/delegation.js";
import { Book, Command } from "../manager/models.js";
import { paymentActions } from "../manager/payments.js";
import router from "../manager/routes.js";
import { errorHandler } from "../middlewares/errorHandler.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import User from "../models/User.js";

function parts(bytes) {
  const files = new Map();
  let p = 0;
  while (bytes.readUInt32LE(p) === 0x04034b50) {
    const start = p + 30 + bytes.readUInt16LE(p + 26);
    const end = start + bytes.readUInt32LE(p + 18);
    const raw = inflateRawSync(bytes.subarray(start, end));
    assert.equal(crc32(raw), bytes.readUInt32LE(p + 14));
    assert.equal(raw.length, bytes.readUInt32LE(p + 22));
    files.set(bytes.subarray(p + 30, start).toString(), raw.toString());
    p = end;
  }
  assert.equal(bytes.readUInt32LE(p), 0x02014b50);
  assert.equal(bytes.readUInt32LE(bytes.length - 6), p);
  assert.equal(bytes.readUInt16LE(bytes.length - 12), files.size);
  return files;
}
const sample = {
  title: "Synthèse générale",
  company: "Bureau test",
  period: "Décembre",
  issued: "31/12/2026",
  scope: "Privé",
  summary: true,
  warnings: ["Historique incomplet"],
  sections: [
    { title: "Synthèse", columns: ["Libellé", "Valeur"], rows: [["Dette", null]] },
    {
      title: "Détail / guichet : A & B",
      columns: ["Nom", "GNF"],
      rows: [
        ["=1+1", 123400],
        ["<Test> & 'texte'", 0],
        ['@ligne\n";', 12],
      ],
      totals: [["Montant", 123412]],
    },
    { title: "Autre", columns: ["Date"], rows: [] },
  ],
};
test("Classeur OOXML · cellules numériques, textes littéraux, noms de feuilles et historique incomplet", () => {
  const files = parts(workbook(sample));
  const index = files.get("xl/workbook.xml");
  assert.match(index, /Synthèse/);
  assert.match(index, /Détail.+A &amp; B/);
  assert.equal(index.match(/<sheet /g).length, 3);
  const first = files.get("xl/worksheets/sheet1.xml");
  assert.ok(first.includes("Historique incomplet") && first.includes("Non disponible"));
  const detail = files.get("xl/worksheets/sheet2.xml");
  assert.ok(detail.includes("&lt;Test&gt; &amp;") && detail.includes("<v>123400</v>"));
  assert.ok(detail.includes("=1+1") && !detail.includes("<f>"));
  assert.match(detail, /autoFilter ref="A1:B4"/);
  assert.ok(files.has("[Content_Types].xml") && files.has("xl/_rels/workbook.xml.rels"));
});
test("CSV · séparateurs protégés, aucune ligne ni formule injectée, valeurs inconnues explicites", () => {
  const content = delimited(sample);
  assert.equal(content.charCodeAt(0), 65279);
  assert.ok(content.includes('"\'=1+1";123400') && content.includes('"\'@ligne "";";12'));
  assert.ok(content.includes("Non disponible") && content.includes("Historique incomplet"));
});
test("PDF · logo en pixels, montants et noms longs, plusieurs pages", async () => {
  const bytes = await printable(
    {
      ...sample,
      sections: [
        {
          title: "Synthèse",
          columns: ["Client", "GNF"],
          rows: Array.from({ length: 90 }, () => ["Prénom fictif ".repeat(7), 8_000_000_000]),
        },
      ],
    },
    Buffer.alloc(6912, 127).toString("base64"),
  );
  assert.equal(bytes.subarray(0, 4).toString(), "%PDF");
  assert.ok(bytes.toString("latin1").match(/\/Type \/Page\b/g).length > 2);
  assert.ok(bytes.includes("/Subtype /Image"));
});
test("Une demande incohérente ne peut pas étendre la période ni le périmètre", () => {
  const req = { topic: "summary", audience: "company", revision: 1 };
  for (const change of [
    { from: "2026-02-30", to: "2026-03-01" },
    { from: "2026-01-01" },
    { from: "2026-02-02", to: "2026-01-01" },
    { to: "2999-01-01", from: "2026-01-01" },
    { topic: "__proto__" },
    { term: ["x"] },
    { audience: "private" },
    { revision: 2 },
  ]) {
    assert.throws(() => makeReport({ revision: 1 }, { ...req, ...change }, false));
  }
});
test("HTTP · exports du registre et du titulaire isolés, révisions, droits et suspension relus sans écriture", async (t) => {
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
    manager: peer.id,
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
  await Membership.create({
    company: company.id,
    user: peer.id,
    role: "manager",
    currency: "FCFA",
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
      now: "2026-10-04T08:00:00.000Z",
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

  const managerURL = "/manager/" + company.id;
  const holderURL = managerURL + "/correspondent";
  const api = (user, url, method = "get", scope = company.id) =>
    http[method](url)
      .set("x-company-id", scope)
      .set(
        "Authorization",
        "Bearer " +
          jwt.sign({ sub: user.id, tokenVersion: user.tokenVersion }, process.env.JWT_SECRET),
      );
  const state = (await api(holder, holderURL).expect(200)).body;
  assert.ok(!("ledger" in state) && !("receiptActors" in state));
  const companyRequest = { topic: "summary", audience: "company", revision: s.revision };
  const privateRequest = {
    ...companyRequest,
    audience: "private",
    memberId,
    privateRevision: state.privateRevision,
  };
  const sharedRequest = { ...privateRequest, audience: "shared" };
  const post = (user, url, body, format = "preview", scope) =>
    api(user, url + "/reports/" + format, "post", scope).send(body);
  for (const [user, url, body] of [
    [holder, holderURL, privateRequest],
    [holder, holderURL, sharedRequest],
    [peer, managerURL, companyRequest],
  ]) {
    const result = await post(user, url, body)
      .expect(200)
      .expect("Cache-Control", /no-store/);
    assert.ok(result.body.sections.length >= 3);
    const csv = await post(user, url, body, "csv").expect(200).expect("Content-Type", /csv/);
    if (body.audience !== "private") {
      assert.ok(
        !csv.text.includes("Aïssatou") && !JSON.stringify(result.body).includes("Aïssatou"),
      );
    }
    if (body.audience === "shared")
      assert.ok(!csv.text.includes("Client A") && !csv.text.includes("Bénéficiaire confidentiel"));
    await post(user, url, body, "pdf").expect(200).expect("Content-Type", /pdf/);
    await post(user, url, body, "xlsx")
      .expect(200)
      .expect("Content-Type", /spreadsheetml/)
      .expect("Content-Disposition", /attachment/);
  }
  await post(holder, managerURL, companyRequest).expect(403);
  await post(peer, holderURL, privateRequest).expect(403);
  await post(holder, holderURL, { ...sharedRequest, topic: "profits" }).expect(403);
  await post(holder, holderURL, { ...privateRequest, memberId: randomUUID() }, "xlsx").expect(403);
  await post(
    holder,
    holderURL,
    { ...privateRequest, privateRevision: state.privateRevision + 1 },
    "csv",
  ).expect(409);
  await post(peer, managerURL, { ...companyRequest, revision: s.revision + 1 }, "pdf").expect(409);
  await post(
    peer,
    managerURL,
    companyRequest,
    "csv",
    new mongoose.Types.ObjectId().toString(),
  ).expect(403);
  assert.deepEqual(await Book.findOne({ company: company.id }).lean(), before);
  assert.equal(await Command.countDocuments({ company: company.id }), 0);
  await Membership.updateOne({ _id: membership.id }, { status: "suspended" });
  await post(holder, holderURL, sharedRequest, "xlsx").expect(403);
});
