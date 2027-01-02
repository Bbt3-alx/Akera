import assert from "node:assert/strict";
import { once } from "node:events";
import { before, after, test } from "node:test";
import { randomUUID } from "node:crypto";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import express from "express";
import jwt from "jsonwebtoken";
import request from "supertest";
import User from "../models/User.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import MembershipReturn from "../models/MembershipReturn.js";
import router from "../manager/routes.js";
import { errorHandler } from "../middlewares/errorHandler.js";
import { Book } from "../manager/models.js";
import { blankState } from "../manager/core.js";
import {
  acceptLocalInvitation,
  localPermissions,
  retireLocalTeam,
  teamActions,
  teamView,
} from "../manager/localTeam.js";

let replica;
before(async () => {
  process.env.JWT_SECRET = randomUUID();
  process.env.MAILTRAP_TOKEN = "test";
  process.env.EMAIL_DELIVERY_MODE = "console";
  replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  await mongoose.connect(replica.getUri(), { autoCreate: false, autoIndex: false, maxPoolSize: 4 });
  for (const model of Object.values(mongoose.models)) await model.createCollection();
});
after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

function user(verified = true) {
  return User.create({
    firstName: "Test",
    lastName: "Akera",
    email: randomUUID() + "@example.test",
    isVerified: verified,
    password: randomUUID(),
  });
}

const permissions = ["transfer", "repay"];
async function fixture() {
  const owner = await user();
  const company = await Company.create({
    name: "Établissement",
    address: "Conakry",
    contact: "Test",
    code: randomUUID(),
    manager: new mongoose.Types.ObjectId(),
    baseCurrency: "FCFA",
    correspondentWorkspace: true,
    transferWorkflows: ["correspondent_collection"],
  });
  const membership = await Membership.create({
    user: owner.id,
    company: company.id,
    role: "partner",
    currency: "GNF",
  });
  const holder = {
    id: randomUUID(),
    name: "Moussa",
    email: owner.email,
    userId: owner.id,
    membershipId: membership.id,
    role: "correspondent",
    status: "active",
    gnf: 0,
  };
  const s = { ...blankState(), companyId: company.id, members: [holder] };
  const ctx = {
    userId: owner.id,
    memberId: holder.id,
    role: holder.role,
    now: new Date().toISOString(),
  };
  const members = () => teamView(s, holder.id).members;
  const invite = async (target, options = {}) => {
    const { id } = await teamActions.inviteCollaborator(
      s,
      {
        name: "Fatou",
        email: target.email.toUpperCase(),
        permissions,
        ...options,
      },
      ctx,
    );
    return members().find((m) => m.id === id);
  };
  const edit = (member, operation, changes = {}) =>
    teamActions.editCollaborator(s, { id: member.id, operation, ...changes }, ctx);
  const save = () => Book.updateOne({ company: company.id }, { $set: { data: s } }, { upsert: true });
  const load = async () => Object.assign(s, (await Book.findOne({ company: company.id }).lean()).data);
  return { company, membership, holder, owner, s, ctx, members, invite, edit, save, load };
}

test("les six droits sont explicites et privés, même pour deux correspondants de la même entreprise", async () => {
  const { holder, s, ctx, members, invite } = await fixture();
  const target = await user();
  for (const permissions of [null, [], ["withdrawProfit"], ["manager"], ["advance", "pay"]]) {
    await assert.rejects(invite(target, { permissions }), { statusCode: 400 });
  }
  await assert.rejects(invite(holder), { statusCode: 400 });
  const all = ["transfer", "rate", "advance", "repay", "order", "reports"];
  const entry = await invite(target, { permissions: all });
  assert.deepEqual(entry.permissions, all);
  await assert.rejects(invite(target), { statusCode: 409 });
  assert.deepEqual(localPermissions(s, holder.id, target.id), []);
  const other = { ...holder, id: randomUUID(), userId: randomUUID(), membershipId: randomUUID() };
  s.members.push(other);
  assert.deepEqual(teamView(s, other.id).members, []);
  const edit = (values) =>
    teamActions.editCollaborator(s, { id: entry.id, operation: "revoke" }, { ...ctx, ...values });
  await assert.rejects(edit({ memberId: other.id, userId: other.userId }), { statusCode: 404 });
  await assert.rejects(edit({ userId: other.userId }), { statusCode: 403 });
  await assert.rejects(edit({ role: "manager" }), { statusCode: 403 });
  assert.equal(members()[0].status, "invited");
});

test("acceptation unique par le compte actif vérifié, sans adhésion ni écriture publique", async () => {
  const { s, holder, membership, invite, members, save, load } = await fixture();
  const target = await user(false);
  const wrong = await user();
  const entry = await invite(target);
  const { invitationCode } = entry;
  const accept = (id) => acceptLocalInvitation(id, { invitationCode, permissions: ["advance"] });
  const publicState = (state) => ({ ...state, private: null });
  const before = structuredClone(publicState(s));
  await save();
  await assert.rejects(accept(wrong.id), { statusCode: 403 });
  await assert.rejects(accept(target.id), { statusCode: 403 });
  await User.updateOne({ _id: target.id }, { isVerified: true, isActive: false });
  await assert.rejects(accept(target.id), { statusCode: 403 });
  await User.updateOne({ _id: target.id }, { isActive: true });
  await Membership.updateOne({ _id: membership.id }, { status: "suspended" });
  await assert.rejects(accept(target.id), { statusCode: 403 });
  await Membership.updateOne({ _id: membership.id }, { status: "active" });
  const results = await Promise.allSettled([accept(target.id), accept(target.id)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.statusCode, 403);
  assert.deepEqual(results.find((r) => r.status === "fulfilled").value.permissions, permissions);
  await load();
  assert.equal(s.private.versions[holder.id], 1);
  assert.deepEqual(publicState(s), before);
  assert.equal(await Membership.countDocuments({ company: s.companyId }), 1);
  assert.equal(members()[0].status, "active");
  assert.ok(!JSON.stringify(s).includes(invitationCode));
  assert.deepEqual(localPermissions(s, holder.id, target.id), permissions);
  assert.deepEqual(localPermissions(s, holder.id, wrong.id), []);
});

test("expiration, renouvellement et révocation invalident les codes précédents", async () => {
  const { ctx, s, members, invite, edit, save } = await fixture();
  const target = await user();
  const accept = (invitationCode) => acceptLocalInvitation(target.id, { invitationCode });
  const initial = await invite(target);
  ctx.now = new Date(Date.now() - 8 * 86400000).toISOString();
  await edit(initial, "resend");
  assert.equal(members()[0].status, "expired");
  assert.equal(members()[0].invitationCode, undefined);
  await save();
  await assert.rejects(accept(initial.invitationCode), { statusCode: 403 });
  const expired = s.private.teams[0].members[0].invitationCode;
  await assert.rejects(accept(expired), { statusCode: 403 });
  ctx.now = new Date().toISOString();
  await edit(initial, "resend");
  const fresh = members()[0].invitationCode;
  assert.ok(fresh && fresh !== initial.invitationCode);
  await edit(initial, "revoke");
  assert.equal(members()[0].status, "revoked");
  assert.equal(members()[0].invitationCode, undefined);
  await save();
  await assert.rejects(accept(fresh), { statusCode: 403 });
  await assert.rejects(edit(initial, "activate", { reason: "Test" }), { statusCode: 409 });
});

test("retrait immédiat, suspension individuelle, suspension du titulaire et retour après départ", async () => {
  const { s, holder, invite, edit, save, load, members } = await fixture();
  const first = await user(),
    second = await user(),
    third = await user();
  const a = await invite(first),
    b = await invite(second),
    c = await invite(third);
  await save();
  await acceptLocalInvitation(first.id, a);
  await acceptLocalInvitation(second.id, b);
  await load();
  const access = (actor) => localPermissions(s, holder.id, actor.id);
  const atEntry = access(first);
  assert.ok(atEntry.includes("transfer"));
  await edit(a, "update", { permissions: ["repay"] });
  assert.deepEqual(access(first), ["repay"]);
  await assert.rejects(edit(a, "revoke"), { statusCode: 409 });
  await edit(b, "suspend", { reason: "Absence" });
  s.members[0].status = "suspended";
  assert.deepEqual(access(first), []);
  assert.deepEqual(access(second), []);
  assert.deepEqual(members(), []);
  await assert.rejects(edit(b, "activate", { reason: "Retour" }), { statusCode: 403 });
  s.members[0].status = "active";
  assert.deepEqual(access(first), ["repay"]);
  assert.deepEqual(access(second), []);
  assert.deepEqual(access(third), []);
  await edit(b, "activate", { reason: "Retour" });
  assert.deepEqual(access(second), permissions);
  s.members[0].membershipId = randomUUID();
  assert.deepEqual(access(first), []);
  s.members[0].membershipId = holder.membershipId;
  retireLocalTeam(s, holder.id);
  assert.deepEqual(access(first), []);
  assert.deepEqual(members(), []);
  await save();
  await assert.rejects(acceptLocalInvitation(third.id, c), { statusCode: 403 });
});

test("HTTP · invitation privée, acceptation, suspension du titulaire et retour après départ", async (t) => {
  const app = express();
  app.use(express.json());
  const { default: auth } = await import("../routes/auth.route.js");
  app.use("/auth", auth);
  app.use("/manager", router);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const http = request(server);
  const { company, owner, membership, holder, save, load, s } = await fixture();
  const manager = await user(),
    target = await user(),
    other = await user();
  const pin = "012345";
  const c = company.id;
  await User.updateMany(
    { _id: { $in: [owner.id, manager.id] } },
    { transactionPinHash: await bcrypt.hash(pin, 4) },
  );
  await Company.updateOne({ _id: c }, { manager: manager.id });
  await Membership.create({ user: manager.id, company: c, role: "manager", currency: "FCFA" });
  await save();
  const password = randomUUID();
  await User.updateOne({ _id: target.id }, { password: await bcrypt.hash(password, 4) });
  const session = await http.post("/auth/login").send({ email: target.email, password }).expect(200);
  const { accessToken, memberships } = session.body.data;
  assert.deepEqual(memberships, []);
  function api(actor, method, path) {
    const token = actor === target
      ? accessToken
      : jwt.sign({ sub: actor.id, tokenVersion: actor.tokenVersion }, process.env.JWT_SECRET);
    const req = http[method]("/manager/" + path).set("Authorization", "Bearer " + token);
    return path.startsWith(c) ? req.set("x-company-id", c) : req;
  }
  const counter = c + "/correspondent";
  const post = (revision, action, payload) =>
    api(owner, "post", counter + "/commands").send({
      commandId: randomUUID(),
      revision: 0,
      privateRevision: revision,
      action,
      payload: { pin, ...payload },
    });
  const change = (revision, operation) =>
    api(manager, "post", c + "/commands")
      .send({
        commandId: randomUUID(),
        revision,
        action: "member",
        payload: { pin, operation, id: holder.id, reason: "Test" },
      })
      .expect(200);
  const data = { name: "Fatou", email: target.email, permissions };
  await post(0, "inviteCollaborator", { ...data, pin: "123456" }).expect(401);
  const result = await post(0, "inviteCollaborator", data).expect(200);
  const entry = result.body.state.team.members[0];
  const accept = (actor, code) =>
    api(actor, "post", "correspondent/accept").send({ invitationCode: code });
  assert.deepEqual(result.body.result, { id: entry.id });
  assert.equal(result.body.state.revision, 0);
  assert.equal(result.body.state.privateRevision, 1);
  await http
    .post("/manager/correspondent/accept")
    .send({ invitationCode: entry.invitationCode })
    .expect(401);
  await accept(other, entry.invitationCode).expect(403);
  const accepted = await accept(target, entry.invitationCode).expect(200);
  assert.deepEqual(accepted.body.permissions, permissions);
  const profile = await http.get("/auth/me").set("Authorization", "Bearer " + accessToken).expect(200);
  assert.deepEqual(profile.body.data.memberships, []);
  await accept(target, entry.invitationCode).expect(403);
  await api(target, "get", counter).expect(403);
  const edit = { id: entry.id, operation: "update", permissions: ["repay"] };
  await post(1, "editCollaborator", edit).expect(409);
  await post(2, "editCollaborator", edit).expect(200);
  const pending = await post(3, "inviteCollaborator", { ...data, email: other.email }).expect(200);
  const code = pending.body.state.team.members.find((m) => m.status === "invited").invitationCode;
  const publicBook = await api(manager, "get", c).expect(200);
  assert.equal(publicBook.body.private, undefined);
  for (const value of [target.email, other.email, entry.id, code])
    assert.ok(!publicBook.text.includes(value));
  await change(0, "suspend");
  await api(owner, "get", counter).expect(403);
  await api(target, "get", counter).expect(403);
  await accept(other, code).expect(403);
  await load();
  assert.deepEqual(localPermissions(s, holder.id, target.id), []);
  await change(1, "activate");
  await api(target, "get", counter).expect(403);
  await load();
  assert.deepEqual(localPermissions(s, holder.id, target.id), ["repay"]);
  assert.deepEqual(localPermissions(s, holder.id, other.id), []);
  const departure = randomUUID();
  await Membership.updateOne({ _id: membership.id }, { status: "left", departure });
  await MembershipReturn.create({
    membership: membership.id,
    company: c,
    user: owner.id,
    departure,
    role: "partner",
    status: "pending",
    createdAt: new Date(),
  });
  await accept(other, code).expect(403);
  await change(2, "return");
  await load();
  assert.deepEqual(localPermissions(s, holder.id, target.id), []);
  assert.deepEqual((await api(owner, "get", counter).expect(200)).body.team.members, []);
  await accept(other, code).expect(403);
});

test("HTTP · aperçu, sélection et compte personnel sans adhésion à l’entreprise", async (t) => {
  const app = express();
  app.use(express.json());
  app.use("/manager", router);
  app.use(errorHandler);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const http = request(server);
  const { company, owner, membership, holder, invite, edit, save, load, ctx, s } = await fixture();
  const target = await user(), other = await user(), second = await user();
  const secondMembership = await Membership.create({
    user: second.id, company: company.id, role: "partner", currency: "GNF",
  });
  const otherHolder = {
    ...holder, id: randomUUID(), name: "Oumar", email: second.email,
    membershipId: secondMembership.id, userId: second.id,
  };
  s.members.push(otherHolder);
  const entry = await invite(target);
  await teamActions.inviteCollaborator(s, { name: "Fatou", email: target.email, permissions: ["rate"] },
    { ...ctx, memberId: otherHolder.id, userId: second.id });
  const invitation = { invitationCode: entry.invitationCode };
  const currentPassword = randomUUID();
  await User.updateOne({ _id: target.id }, { password: await bcrypt.hash(currentPassword, 4) });
  await save();
  function api(method, path, actor = target) {
    const token = jwt.sign({ sub: actor.id, tokenVersion: actor.tokenVersion }, process.env.JWT_SECRET);
    return http[method]("/manager/collaborator/" + path).set("Authorization", "Bearer " + token);
  }
  const base = company.id + "/" + holder.id;
  assert.deepEqual((await api("get", "spaces").expect(200)).body, []);
  await api("get", base + "/profile").expect(403);
  const denied = await api("post", "preview", other).send(invitation).expect(403);
  assert.ok(!denied.text.includes(holder.name));
  const first = (await api("post", "preview").send(invitation).expect(200)).body;
  assert.deepEqual(first, {
    companyId: company.id, companyName: company.name, memberId: holder.id, ownerName: holder.name,
    collaboratorId: entry.id, permissions,
  });
  assert.deepEqual((await api("get", "spaces").expect(200)).body, []);
  await api("post", "accept").send(invitation).expect(409);
  await edit(entry, "update", { permissions: ["order"] });
  await save();
  await api("post", "accept").send({ ...invitation, preview: first }).expect(409);
  const preview = (await api("post", "preview").send(invitation).expect(200)).body;
  await api("post", "accept").send({ ...invitation, preview }).expect(200);
  await api("post", "preview").send(invitation).expect(403);
  assert.deepEqual((await api("get", "spaces").expect(200)).body, [preview]);
  await api("get", company.id + "/" + otherHolder.id + "/profile").expect(403);
  await acceptLocalInvitation(target.id, teamView(s, otherHolder.id).members[0]);
  const spaces = (await api("get", "spaces").expect(200)).body;
  assert.equal(spaces.length, 2);
  assert.deepEqual(spaces.map(x => x.ownerName).sort(), ["Moussa", "Oumar"]);
  assert.equal(await Membership.countDocuments({ user: target.id }), 0);
  assert.deepEqual((await api("get", "spaces", other).expect(200)).body, []);
  await api("get", base + "/pin", other).expect(403);
  assert.equal((await api("get", base + "/pin").expect(200)).body.configured, false);
  await api("post", base + "/pin").send({ currentPassword, transactionPin: "124567" }).expect(200);
  await api("patch", base + "/pin").send({
    currentPassword, currentTransactionPin: "124567", newTransactionPin: "613705",
  }).expect(200);
  assert.equal((await api("get", base + "/pin").expect(200)).body.configured, true);
  assert.equal((await User.findById(owner.id).select("+transactionPinHash")).transactionPinHash, undefined);
  const profile = (await api("get", base + "/profile").expect(200)).body;
  assert.equal(profile.userId, target.id);
  assert.equal((await api("patch", base + "/profile").send({ revision: profile.revision, theme: "dark" }).expect(200)).body.theme, "dark");
  await load();
  await edit(entry, "suspend", { reason: "Pause" });
  await save();
  await api("get", base + "/profile").expect(403);
  await api("get", base + "/pin").expect(403);
  await edit(entry, "activate", { reason: "Retour" });
  await save();
  await Membership.updateOne({ _id: membership.id }, { status: "suspended" });
  assert.deepEqual((await api("get", "spaces").expect(200)).body.map(x => x.ownerName), ["Oumar"]);
  await api("get", base + "/profile").expect(403);
  await Membership.updateOne({ _id: membership.id }, { status: "active" });
  assert.equal((await api("get", "spaces").expect(200)).body.length, 2);
  const newPassword = randomUUID();
  await api("post", base + "/profile/password").send({
    currentPassword, newPassword, confirmPassword: newPassword,
  }).expect(200);
  await api("get", base + "/profile").expect(401);
});
