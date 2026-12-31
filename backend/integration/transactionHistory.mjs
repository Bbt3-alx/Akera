import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import mongoose, { Types } from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";
import Member from "../models/CompanyMembership.js";
import { listCompanyTransactions, listMyTransactions } from "../services/transaction.service.js";

const id = () => new Types.ObjectId();
const companyId = id(), otherCompany = id(), userId = id(), otherUser = id(), membership = id();
const time = new Date("2026-03-12T11:00:00Z");
const fixture = (index, overrides = {}) => ({
  _id: id(), company: companyId, createdBy: userId, membership,
  transactionCode: "CASE-" + index, status: "completed", beneficiaryName: "Client " + index,
  createdAt: time, idempotencyKey: "fixture-" + index, ...overrides,
});
const rows = Array.from({ length: 500 }, (_, i) => fixture(i));
const read = (query, org = companyId) => listCompanyTransactions({
  companyId: org, query: { history: "start", status: "completed", limit: "10", ...query },
});
let replica;
before(async () => {
  replica = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 90000 }],
    binary: { version: process.env.MONGOMS_VERSION || "7.0.26" },
    replSet: { count: 1, args: ["--wiredTigerCacheSizeGB", "0.25"] },
  });
  await mongoose.connect(replica.getUri());
  await User.collection.insertOne({ _id: userId, firstName: "Awa", lastName: "Test" });
  await Member.collection.insertOne({ _id: membership, company: companyId, user: userId });
  // Read-model fixtures only. The browser suite creates and pays through the real services.
  await Transaction.collection.insertMany([...rows, fixture("elsewhere", { company: otherCompany }),
    fixture("waiting", { status: "pending", createdBy: otherUser, membership: id() })]);
});
after(async () => {
  await mongoose.disconnect();
  await replica?.stop();
});

test("AK-15 orders equal timestamps by descending ID, also for legacy reads", async () => {
  for (const history of ["start", undefined]) {
    const page = await read({ history, page: "50" });
    assert.equal(page.pagination.total, 500);
    assert.deepEqual(page.transactions.map(t => t.transactionCode), rows.slice(0, 10).reverse().map(t => t.transactionCode));
  }
});

test("AK-15 filters literal names and a day before counting and slicing", async () => {
  const query = { beneficiary: "client 499", partner: "AWA Test",
    from: "2026-03-12T00:00:00.000Z", until: "2026-03-13T00:00:00.000Z" };
  const page = await read(query);
  assert.equal(page.pagination.total, 1);
  assert.equal(page.transactions[0].transactionCode, "CASE-499");
  assert.equal((await read({ ...query, partner: "Bob" })).pagination.total, 0);
  assert.equal((await read({ beneficiary: ".*" })).pagination.total, 0);
  assert.equal((await read({ ...query, until: time.toISOString() })).pagination.total, 0);
});

test("AK-15 does not expand company or partner scope", async () => {
  const own = await listMyTransactions({ companyId, userId, query: { history: "start", status: "pending" } });
  assert.equal(own.pagination.total, 0);
  assert.equal((await read({}, otherCompany)).pagination.total, 1);
  await assert.rejects(listMyTransactions({ companyId, userId, query: { history: "start", partner: "Awa" } }),
    { statusCode: 400 });
});

test("AK-15 rejects invalid anchors, page sizes and non-scalar filters", async () => {
  for (const query of [{ history: "broken" }, { status: { $ne: "completed" } },
    { beneficiary: {} }, { limit: "501" }, { page: "-1" }, { from: "today" }]) {
    await assert.rejects(read(query), { statusCode: 400 });
  }
});

test("AK-15 inserts during navigation cannot displace or duplicate previously seen rows", async () => {
  const first = await read({ page: "1" });
  const { history } = first.pagination;
  assert.ok(history && history !== "start");
  await Transaction.collection.insertOne(fixture("new"));
  const pages = [first];
  for (let page = 2; page <= 50; page++) pages.push(await read({ page, history }));
  assert.deepEqual(pages.flatMap(p => p.transactions.map(t => t.transactionCode)),
    [...rows].reverse().map(t => t.transactionCode));
  assert.equal(pages.at(-1).pagination.newer, 1);
  assert.equal(pages.at(-1).pagination.total, 500);
  const fresh = await read({ page: 51 });
  assert.equal(fresh.pagination.total, 501);
  assert.equal(fresh.transactions.length, 1);
  assert.equal((await read({})).transactions[0].transactionCode, "CASE-new");
});

test("AK-15 stops on membership changes in the bounded result set", async () => {
  const { pagination: { history } } = await read({});
  await Transaction.collection.insertOne(fixture("inserted-late", { createdAt: new Date(time.getTime() - 1) }));
  await assert.rejects(read({ history, page: 2 }), { statusCode: 409, errorCode: "HISTORY_CHANGED" });
  const next = await read({});
  await Transaction.collection.updateOne({ _id: rows[0]._id }, { $set: { status: "reversed" } });
  await assert.rejects(read({ history: next.pagination.history, page: 2 }), { statusCode: 409 });
});

test("AK-15 detects two status changes even when the total remains constant", async () => {
  const { pagination } = await read({});
  const waiting = await Transaction.findOne({ status: "pending" }).lean();
  const completed = await Transaction.findOne({ status: "completed", company: companyId }).sort({ createdAt: -1, _id: -1 }).lean();
  await Transaction.updateOne({ _id: completed._id }, { $set: { status: "reversed" } });
  await Transaction.updateOne({ _id: waiting._id }, { $set: { status: "completed" } });
  assert.equal((await read({})).pagination.total, pagination.total);
  await assert.rejects(read({ history: pagination.history, page: 2 }), { statusCode: 409 });
});
