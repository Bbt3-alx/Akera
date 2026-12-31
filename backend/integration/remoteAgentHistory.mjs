import assert from "node:assert/strict";
import { test } from "node:test";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import "../models/CompanyMembership.js";
import Company from "../models/Company.js";
import "../models/User.js";
import RemoteAgentGroup from "../models/RemoteAgentGroup.js";
import { listRemoteAgentOperations } from "../services/remoteAgentOperation.service.js";
import { serializeRemoteAgentOperations } from "../serializers/remoteAgentOperation.serializer.js";
import {
  createRemoteAgentDeposit,
  createRemoteAgentPayout,
  payRemoteAgentPayout,
} from "../services/remoteAgentPayout.service.js";

test("history reads authorized group balances at the time of each cash movement", async (t) => {
  const replica = await MongoMemoryReplSet.create({
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: process.platform === "win32" ? [] : ["--nounixsocket"] },
  });
  t.after(async () => {
    await mongoose.disconnect();
    await replica.stop();
  });
  await mongoose.connect(replica.getUri());
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));

  const id = () => new mongoose.Types.ObjectId();
  const companyId = id();
  const agent = { companyId, membershipId: id(), userId: id(), role: "employee" };
  const manager = { companyId, membershipId: id(), userId: id(), role: "manager" };
  await Company.create({
    _id: companyId, manager: manager.userId, baseCurrency: "FCFA",
    name: "Demo", contact: "Test", address: "Test", code: "DEMO",
  });
  const group = await RemoteAgentGroup.create({
    company: companyId, name: "Bamako", balance: 0,
    members: [{
      membership: agent.membershipId,
      permissions: ["remote_payout:deposit", "remote_payout:pay", "remote_payout:view"],
    }],
  });
  await createRemoteAgentDeposit({
    ...agent, groupId: group.id,
    payload: { currency: "FCFA", amount: 50000000, method: "cash", idempotencyKey: "history-deposit" },
  });
  const { payout, beneficiaryCode } = await createRemoteAgentPayout({
    ...manager,
    payload: {
      assignedAgentGroupId: group.id, currency: "FCFA", amount: 20000000,
      beneficiaryName: "Demo", idempotencyKey: "history-order",
    },
  });
  const payment = {
    ...agent, payoutCode: payout.payoutCode,
    payload: { beneficiaryCode, paymentIdempotencyKey: "history-payment" },
  };
  await payRemoteAgentPayout(payment);
  await payRemoteAgentPayout(payment);

  async function history(viewer, query = {}) {
    const { operations } = await listRemoteAgentOperations({ ...viewer, query });
    return serializeRemoteAgentOperations(operations);
  }
  for (const viewer of [agent, manager]) {
    const rows = await history(viewer, { search: "bamako" });
    assert.equal(rows.length, 3);
    const balance = (type) => {
      const event = rows.find((row) => row.type === type);
      return [event.previousBalance, event.currentBalance];
    };
    assert.deepEqual(balance("remote_agent_deposit"), [0, 50000000]);
    assert.deepEqual(balance("remote_payout_paid"), [50000000, 30000000]);
    assert.deepEqual(balance("remote_payout_created"), [undefined, undefined]);
    assert.equal((await history(viewer, { search: payout.payoutCode })).length, 2);
    assert.equal((await history(viewer, { search: "demo", type: "remote_payout_paid" })).length, 1);
  }
  await RemoteAgentGroup.updateOne({ _id: group._id }, { $pull: { "members.0.permissions": "remote_payout:view" } });
  assert.deepEqual(await history(agent), []);
  assert.equal((await RemoteAgentGroup.findById(group.id)).balance, 30000000);
});
