import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import User from "../models/User.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import { Book, Command } from "../manager/models.js";
import { blankState } from "../manager/core.js";
import {
  counterWorkspace,
  execute,
  getWorkspace,
  lookupTransferCode,
} from "../manager/commands.js";

test("l’établissement identifie l’auteur réel, le gestionnaire ne voit que le titulaire", async (t) => {
  const db = await MongoMemoryReplSet.create({
    binary: { version: "7.0.26" },
    instanceOpts: [{ launchTimeout: 60000 }],
    replSet: { count: 1 },
  });
  t.after(async () => {
    await mongoose.disconnect();
    await db.stop();
  });
  await mongoose.connect(db.getUri(), { autoIndex: false, autoCreate: false });
  for (const model of Object.values(mongoose.models)) await model.createCollection();
  await Command.createIndexes();
  const [manager, owner, agent] = await Promise.all(
    ["Direction", "Moussa", "Aïssatou"].map((firstName) =>
      User.create({
        firstName,
        lastName: "Fictif",
        email: randomUUID() + "@example.test",
        isVerified: true,
        password: randomUUID(),
      }),
    ),
  );
  const company = await Company.create({
    name: "Bureau fictif",
    address: "Conakry",
    contact: "Test",
    code: randomUUID(),
    manager: manager.id,
    baseCurrency: "FCFA",
    correspondentWorkspace: true,
    transferWorkflows: ["correspondent_collection"],
  });
  await Membership.create({
    company: company.id,
    user: manager.id,
    role: "manager",
    currency: "FCFA",
  });
  const membership = await Membership.create({
    company: company.id,
    user: owner.id,
    role: "partner",
    currency: "GNF",
  });
  const s = blankState();
  const memberId = randomUUID();
  const delegate = {
    id: randomUUID(),
    name: agent.firstName,
    userId: agent.id,
    status: "active",
    permissions: ["transfer"],
  };
  s.companyId = company.id;
  s.settings.rate = 16;
  s.members.push({
    id: memberId,
    role: "correspondent",
    membershipId: membership.id,
    userId: owner.id,
    status: "active",
    gnf: 0,
  });
  s.private.teams = [
    { memberId, ownerId: owner.id, membershipId: membership.id, members: [delegate] },
  ];
  await Book.create({ company: company.id, data: s });

  const commandId = randomUUID();
  const payload = {
    client: "Client fictif",
    beneficiary: "Destinataire fictif",
    amount: 1000,
    clientRate: 16,
    pin: "123456",
  };
  const { result, state } = await execute(
    company.id,
    agent.id,
    {
      action: "collectTransfer",
      payload,
      commandId,
      revision: 0,
      privateRevision: 0,
    },
    true,
    { delegatedMemberId: memberId },
  );
  const corrected = await execute(
    company.id,
    agent.id,
    {
      action: "requestChange",
      payload: {
        transferId: result.id,
        kind: "name",
        beneficiary: "Destinataire corrigé",
        reason: "Coquille",
        pin: "123456",
      },
      commandId: randomUUID(),
      revision: state.revision,
      privateRevision: state.privateRevision,
    },
    true,
    { delegatedMemberId: memberId },
  );
  const counter = await counterWorkspace(company.id, owner.id);
  assert.equal(counter.journal.length, 1);
  assert.equal(counter.journal[0].id, commandId);
  assert.equal(counter.journal[0].actor, delegate.name);
  assert.equal(counter.journal[0].delta, 16000);
  for (const local of [
    counter,
    corrected.state,
    await counterWorkspace(company.id, agent.id, undefined, memberId),
  ]) {
    assert.deepEqual(
      local.transfers[0].history.map((h) => h.actor),
      [delegate.name, delegate.name],
    );
  }
  for (const view of [
    await getWorkspace(company.id, manager.id),
    (await lookupTransferCode(company.id, manager.id, { code: result.code })).state,
  ]) {
    assert.equal(view.audit.length, 2);
    for (const row of view.audit) {
      assert.equal(row.actor, "Moussa Fictif");
      assert.equal(row.userId, owner.id);
    }
    assert.deepEqual(
      view.transfers[0].history.map((h) => h.actor),
      ["Moussa Fictif", "Moussa Fictif"],
    );
    for (const secret of [delegate.name, agent.id, delegate.id, "localEvent"]) {
      assert.ok(!JSON.stringify(view).includes(secret));
    }
  }
});
