import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import AccountOperation from "../models/AccountOperation.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyMembership from "../models/CompanyMembership.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Transaction from "../models/Transaction.js";
import { confirmWithdrawalRequest, createWithdrawalRequest } from "../services/accountOperation.service.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import { getAccountBalance, writeJournalEntries } from "../services/ledger.service.js";
import { createTransactionService } from "../services/transaction.service.js";

const id = () => new mongoose.Types.ObjectId();
let replica;
before(async () => {
  replica = await MongoMemoryReplSet.create({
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

async function fixture({ reserved = 0, cash = 1500 } = {}) {
  const company = await Company.create({
    name: "Test", address: "Test", contact: "Test", code: String(id()),
    manager: id(), baseCurrency: "FCFA",
  });
  const companyId = company._id;
  const manager = await CompanyMembership.create({
    company: companyId, user: company.manager, role: "manager", currency: "FCFA",
  });
  const partner = await CompanyMembership.create({
    company: companyId, user: id(), role: "partner", currency: "FCFA",
    balance: 5000, reservedBalance: reserved,
  });
  await CompanyExchangeRate.create({
    company: companyId, rate: 85000, from: "FCFA", to: "GNF", setBy: manager.user,
  });
  await createCompanyCashDeposit({
    companyId, userId: manager.user,
    payload: { amount: cash, currency: "FCFA", method: "cash", idempotencyKey: "initial" },
  });
  await writeJournalEntries({
    companyId, userId: manager.user, entries: [
      { accountCode: "OPENING_BALANCE", currency: "FCFA", debit: 5000, credit: 0 },
      { accountCode: "PARTNER_BALANCE", membership: partner._id, currency: "FCFA", debit: 0, credit: 5000 },
    ],
  });

  const partnerContext = { companyId, membershipId: partner._id, userId: partner.user };
  const transfer = (key = "tx") => createTransactionService({
    ...partnerContext, payload: {
      inputAmount: 1000, inputCurrency: "FCFA", beneficiaryName: "Test recipient", idempotencyKey: key,
    },
  });
  async function withdrawal() {
    const operation = await createWithdrawalRequest({
      companyId, membershipId: manager._id, userId: manager.user, role: "manager",
      payload: {
        amount: 1000, currency: "FCFA", targetMembershipId: partner.id,
        collectorName: "Test", idempotencyKey: "withdrawal",
      },
    });
    const confirm = () => confirmWithdrawalRequest({
      ...partnerContext, operationCode: operation.operationCode,
    });
    return { operation, confirm };
  }
  async function balances(expectedPartner, expectedCash) {
    const saved = await CompanyMembership.findById(partner._id);
    assert.equal(saved.balance, expectedPartner);
    assert.equal(saved.reservedBalance ?? 0, reserved);
    assert.equal((await Company.findById(companyId)).balance, expectedCash);
    const scope = { companyId, currency: "FCFA" };
    assert.equal(await getAccountBalance({
      ...scope, accountCode: "PARTNER_BALANCE", membershipId: partner._id,
    }), -expectedPartner);
    assert.equal(await getAccountBalance({ ...scope, accountCode: "COMPANY_CASH" }), expectedCash);
    const entries = await LedgerEntry.find({ company: companyId }).lean();
    assert.equal(entries.reduce((net, row) => net + row.debit - row.credit, 0), 0);
  }
  return { companyId, manager, partner, transfer, withdrawal, balances };
}

test("two transfers cannot spend the same available funds or touch a reservation", async () => {
  const f = await fixture({ reserved: 4000 });
  const results = await Promise.allSettled([f.transfer("a"), f.transfer("b")]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.errorCode, "INSUFFICIENT_BALANCE");
  await f.balances(4000, 1500);
  assert.equal(await Transaction.countDocuments({ company: f.companyId }), 1);
  assert.equal(await LedgerEntry.countDocuments({ company: f.companyId, transaction: { $exists: true } }), 2);
});

test("a withdrawal blocked by a reservation remains pending with no journal entry", async () => {
  const f = await fixture({ reserved: 4001 });
  const { operation, confirm } = await f.withdrawal();
  await assert.rejects(confirm(), { errorCode: "INSUFFICIENT_BALANCE" });
  const saved = await AccountOperation.findById(operation._id);
  assert.equal(saved.status, "pending_confirmation");
  assert.equal(saved.confirmedAt, undefined);
  assert.equal(await LedgerEntry.countDocuments({ accountOperation: operation._id }), 0);
  await f.balances(5000, 1500);
});

test("parallel confirmations debit once for a legacy membership without reservedBalance", async () => {
  const f = await fixture();
  await CompanyMembership.updateOne({ _id: f.partner._id }, { $unset: { reservedBalance: 1 } });
  const { operation, confirm } = await f.withdrawal();
  const results = await Promise.all(Array.from({ length: 6 }, confirm));
  assert.ok(results.every((row) => row.status === "completed" && row.id === operation.id));
  assert.equal(await LedgerEntry.countDocuments({ accountOperation: operation._id }), 2);
  await f.balances(4000, 1500);
});
