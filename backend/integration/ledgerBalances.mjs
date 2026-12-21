import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { after, before, test } from "node:test";
import { promisify } from "node:util";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import mongoose from "mongoose";
import AccountOperation from "../models/AccountOperation.js";
import Company from "../models/Company.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import CompanyInvitation from "../models/CompanyInvitation.js";
import CompanyMembership from "../models/CompanyMembership.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Transaction from "../models/Transaction.js";
import { createCompanyCashDeposit } from "../services/companyCash.service.js";
import { getAccountBalance, writeJournalEntries } from "../services/ledger.service.js";
import { cancelPendingTransactionService, createTransactionService } from "../services/transaction.service.js";

const id = () => new mongoose.Types.ObjectId();
const userId = id();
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

const partnerAccount = { accountCode: "PARTNER_BALANCE", currency: "FCFA" };
const cashAccount = { accountCode: "COMPANY_CASH", currency: "FCFA" };

async function deposit(companyId, membership, amount, currency = "FCFA", session) {
  await writeJournalEntries({
    companyId, userId, session,
    entries: [
      { accountCode: "CASH_HELD_BY_CORRESPONDENT", currency, debit: amount, credit: 0 },
      { accountCode: "PARTNER_BALANCE", membership, currency, debit: 0, credit: amount },
    ],
  });
}

test("debit minus credit is isolated by company, account, currency and optional partner", async () => {
  const companyId = (await companyFixture())._id;
  const membershipId = id();
  await deposit(companyId, membershipId, 700);
  await deposit(companyId, id(), 100);
  await deposit(companyId, id(), 2000, "GNF");
  await deposit((await companyFixture())._id, id(), 400);
  await writeJournalEntries({
    companyId, userId,
    entries: [
      { ...partnerAccount, membership: membershipId, debit: 150, credit: 0 },
      { accountCode: "CLEARING", currency: "FCFA", debit: 0, credit: 150 },
    ],
  });

  const scope = { companyId, ...partnerAccount };
  assert.equal(await getAccountBalance(scope), -650);
  assert.equal(await getAccountBalance({ ...scope, membershipId }), -550);
  assert.equal(await getAccountBalance({
    ...scope, companyId: companyId.toString(), membershipId: membershipId.toString(),
  }), -550);
  assert.equal(await getAccountBalance({ ...scope, membershipId: id() }), 0);
  assert.equal(await getAccountBalance({ ...scope, accountCode: "CASH_HELD_BY_CORRESPONDENT" }), 800);
  assert.equal(await getAccountBalance({ ...scope, currency: "GNF" }), -2000);
  assert.equal(await getAccountBalance({ ...scope, accountCode: "CLEARING", membershipId }), 0);
  await assert.rejects(getAccountBalance({ ...scope, membershipId: "" }));
  await assert.rejects(getAccountBalance({ ...scope, companyId: null }));
});

test("a session sees its own pending journal and an abort leaves no balance", async () => {
  const scope = { ...partnerAccount, companyId: (await companyFixture())._id, membershipId: id() };
  const session = await mongoose.startSession();
  try {
    session.startTransaction();
    await deposit(scope.companyId, scope.membershipId, 125, "FCFA", session);
    assert.equal(await getAccountBalance({ ...scope, session }), -125);
    assert.equal(await getAccountBalance(scope), 0);
    await session.abortTransaction();
    assert.equal(await getAccountBalance(scope), 0);
  } finally {
    await session.endSession();
  }
});

test("legacy partner entries follow the original transaction or operation, never the actor", async () => {
  const company = (await companyFixture())._id;
  const partner = id();
  const transaction = id();
  const accountOperation = id();
  const wrongCompany = id();
  const wrongCurrency = id();
  await Transaction.collection.insertMany([
    { _id: transaction, transactionCode: "T1", company, membership: partner, partnerCurrency: "FCFA" },
    { _id: wrongCompany, transactionCode: "T2", company: id(), membership: partner, partnerCurrency: "FCFA" },
  ]);
  await AccountOperation.collection.insertMany([
    { _id: accountOperation, operationCode: "A1", company, targetMembership: partner, currency: "FCFA" },
    { _id: wrongCurrency, operationCode: "A2", company, targetMembership: partner, currency: "GNF" },
  ]);
  const row = { company, ...partnerAccount, createdBy: userId };
  await LedgerEntry.collection.insertMany([
    { ...row, transaction, debit: 250 },
    { ...row, transaction, credit: 250 },
    { ...row, accountOperation, credit: 500 },
    { ...row, transaction: wrongCompany, debit: 800 },
    { ...row, accountOperation: wrongCurrency, debit: 900 },
    { ...row, debit: 1000 },
  ]);
  await deposit(company, partner, 60);
  const scope = { ...partnerAccount, companyId: company };
  assert.equal(await getAccountBalance({ ...scope, membershipId: partner }), -560);
  assert.equal(await getAccountBalance({ ...scope, membershipId: userId }), 0);
  assert.equal(await getAccountBalance(scope), 2140);
  assert.equal(await LedgerEntry.countDocuments({ company, membership: partner }), 1);
});

async function audit(companyId, expectedExit) {
  const result = await promisify(execFile)(
    process.execPath, ["backend/scripts/checkLedgerBalances.js", String(companyId)],
    { env: { ...process.env, MONGODB_URI: replica.getUri() } },
  ).catch((error) => error);
  assert.equal(result.code ?? 0, expectedExit, result.stderr);
  return JSON.parse(result.stdout);
}

async function companyFixture() {
  return Company.create({
    name: "Test", code: String(id()), address: "Test", contact: "Test",
    baseCurrency: "FCFA", manager: userId,
  });
}

test("opening and cash deposit reconcile separately, even with legacy reservation data", async () => {
  process.env.MAILTRAP_TOKEN = "test";
  const { acceptCompanyInvitation } = await import("../services/companyInvitation.service.js");
  const company = await companyFixture();
  const invitation = await CompanyInvitation.create({
    email: "partner@example.test", company: company._id, currency: "GNF", role: "partner",
    startingBalance: 7500, invitedBy: userId, expiresAt: new Date(Date.now() + 60000),
  });
  const accept = () => acceptCompanyInvitation({
    invitationId: invitation._id, userId: id(), userEmail: invitation.email,
  });
  const { membership } = await accept();
  await assert.rejects(accept(), { errorCode: "INVITATION_NOT_FOUND" });
  assert.equal(await LedgerEntry.countDocuments({ invitation: invitation._id }), 2);
  assert.equal(await getAccountBalance({
    ...partnerAccount, companyId: company.id, membershipId: membership.id, currency: "GNF",
  }), -7500);
  assert.equal(await getAccountBalance({ ...cashAccount, companyId: company.id }), 0);
  await CompanyMembership.collection.updateOne({ _id: membership._id }, { $set: { reservedBalance: 1500 } });
  await createCompanyCashDeposit({
    companyId: company._id, userId,
    payload: { currency: "FCFA", amount: 600, method: "cash", idempotencyKey: "deposit" },
  });
  assert.equal(await getAccountBalance({ ...cashAccount, companyId: company.id }), 600);
  const report = await audit(company.id, 0);
  assert.equal(report.checked, 2);
  assert.deepEqual(report.differences, []);
  assert.deepEqual(report.unmatched, []);
});

test("audit reports missing openings, cash drift and unresolved rows without changing data", async () => {
  const company = await companyFixture();
  const partner = await CompanyMembership.create({
    user: id(), company: company._id, role: "partner", currency: "FCFA", balance: 900,
  });
  await Company.updateOne({ _id: company._id }, { balance: 15 });
  await deposit(company._id, partner._id, 700);
  await LedgerEntry.collection.insertOne({
    ...partnerAccount, company: company._id, credit: 200, debit: 0, createdBy: userId,
  });
  const report = await audit(company.id, 2);
  assert.equal(report.checked, 2);
  assert.deepEqual(report.differences, [
    { ...cashAccount, storedBalance: 15, ledgerBalance: 0, difference: 15 },
    { ...partnerAccount, membershipId: partner.id, storedBalance: 900, ledgerBalance: 700, difference: 200 },
  ]);
  assert.deepEqual(report.unmatched, [
    { ...partnerAccount, membershipId: null, entries: 1, ledgerBalance: 200 },
  ]);
  assert.equal((await CompanyMembership.findById(partner.id)).balance, 900);
  assert.equal((await Company.findById(company.id)).balance, 15);
  assert.equal(await LedgerEntry.countDocuments({ company: company._id }), 3);
});

test("an FX transfer, retry and manager cancellation reconcile to the same partner", async () => {
  const company = await companyFixture();
  const partner = await CompanyMembership.create({
    user: id(), company: company.id, role: "partner", currency: "GNF", balance: 7500,
  });
  await CompanyMembership.create({
    user: userId, company: company.id, role: "manager", currency: "FCFA",
  });
  await CompanyExchangeRate.create({
    company: company.id, from: "FCFA", to: "GNF", rate: 85000, setBy: userId,
  });
  await deposit(company.id, partner.id, 7500, "GNF");
  const scope = { companyId: company.id, membershipId: partner.id };
  const submit = () => createTransactionService({
    ...scope, userId: partner.user, payload: {
      approval: { rate: 85000, partnerCurrency: "GNF", partnerAmount: 1700 },
      idempotencyKey: "transfer", inputAmount: 100, inputCurrency: "FCFA", beneficiaryName: "Test",
    },
  });
  const transaction = await submit();
  assert.equal((await submit()).id, transaction.id);
  const signedBalance = () => getAccountBalance({ ...scope, ...partnerAccount, currency: "GNF" });
  assert.equal(await signedBalance(), -5800);
  assert.equal((await CompanyMembership.findById(partner.id)).balance, 5800);

  await cancelPendingTransactionService({
    companyId: company.id, managerId: userId, transactionCode: transaction.transactionCode,
    reason: "Test cancellation",
  });
  assert.equal(await signedBalance(), -7500);
  assert.equal((await CompanyMembership.findById(partner.id)).balance, 7500);
  assert.equal(await LedgerEntry.countDocuments({
    transaction: transaction._id, membership: partner.id, accountCode: "PARTNER_BALANCE",
  }), 2);
});

test("cash in another currency is reported even when base cash matches", async () => {
  const company = await companyFixture();
  await writeJournalEntries({
    companyId: company.id, userId,
    entries: [
      { ...cashAccount, currency: "GNF", debit: 5000, credit: 0 },
      { accountCode: "CASH_FUNDING_SOURCE", currency: "GNF", debit: 0, credit: 5000 },
    ],
  });
  const report = await audit(company.id, 2);
  assert.deepEqual(report.differences, []);
  assert.deepEqual(report.unmatched, [
    { accountCode: "COMPANY_CASH", currency: "GNF", entries: 1, ledgerBalance: 5000 },
  ]);
});

test("binary rounding noise does not conceal a real fractional discrepancy", async () => {
  const company = await companyFixture();
  const partner = await CompanyMembership.create({
    user: id(), company: company.id, role: "partner", currency: "FCFA", balance: 0.1 + 0.2,
  });
  await deposit(company.id, partner.id, 0.3);
  assert.deepEqual((await audit(company.id, 0)).differences, []);
  await CompanyMembership.updateOne({ _id: partner.id }, { balance: 0.30001 });
  const { differences } = await audit(company.id, 2);
  assert.equal(differences.length, 1);
  assert.equal(differences[0].membershipId, partner.id);
});
