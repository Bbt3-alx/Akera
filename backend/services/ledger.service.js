import { lockOperation } from "../utils/companyOperation.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { isObjectIdOrHexString, Types } from "mongoose";
import { ACCOUNTS } from "../constants/accounts.js";
import AccountOperation from "../models/AccountOperation.js";
import LedgerEntry from "../models/LedgerEntry.js";
import Transaction from "../models/Transaction.js";

function objectId(value) {
  // Mongoose does not cast aggregation filters.
  if (!isObjectIdOrHexString(value)) throw new TypeError("Invalid ledger identifier");
  return new Types.ObjectId(value);
}

// Older rows have no membership. The actor may be a manager. Resolve ownership
// only from a single source in the same company and currency.
function legacyOwner(model, field, currencyField, ownerField) {
  const sameScope = [
    { $eq: ["$company", "$$company"] },
    { $eq: ["$" + currencyField, "$$currency"] },
  ];
  return {
    $lookup: {
      from: model.collection.name,
      localField: field,
      foreignField: "_id",
      let: { company: "$company", currency: "$currency" },
      pipeline: [
        { $match: { $expr: { $and: sameScope } } },
        { $project: { _id: 0, owner: "$" + ownerField } },
      ],
      as: field + "Source",
    },
  };
}

const resolvePartner = [
  {
    $set: {
      transaction: { $cond: [{ $or: ["$membership", "$accountOperation"] }, null, "$transaction"] },
      accountOperation: { $cond: [{ $or: ["$membership", "$transaction"] }, null, "$accountOperation"] },
    },
  },
  legacyOwner(Transaction, "transaction", "partnerCurrency", "membership"),
  legacyOwner(AccountOperation, "accountOperation", "currency", "targetMembership"),
  {
    $set: {
      membership: {
        $ifNull: [
          "$membership",
          { $first: "$transactionSource.owner" },
          { $first: "$accountOperationSource.owner" },
          null,
        ],
      },
    },
  },
];

function balanceStages(groupBy) {
  return [
    {
      $group: {
        _id: groupBy,
        debit: { $sum: "$debit" },
        credit: { $sum: "$credit" },
        entries: { $sum: 1 },
      },
    },
    { $project: { balance: { $subtract: ["$debit", "$credit"] }, entries: 1 } },
  ];
}

// Signed trial balance (debit minus credit). A scoped query includes only
// attributable rows. The company-wide reconciliation also reports orphans.
export async function getAccountBalance({
  companyId,
  membershipId,
  accountCode,
  currency,
  session,
}) {
  if (typeof accountCode !== "string" || typeof currency !== "string") {
    throw new TypeError("Ledger account and currency are required");
  }
  const match = { company: objectId(companyId), accountCode, currency };
  const scope = [];
  if (membershipId !== undefined) {
    const membership = objectId(membershipId);
    if (accountCode === ACCOUNTS.PARTNER_BALANCE) {
      match.membership = { $in: [membership, null] };
      scope.push(...resolvePartner, { $match: { membership } });
    } else {
      match.membership = membership;
    }
  }
  const [row] = await LedgerEntry.aggregate([
    { $match: match },
    ...scope,
    ...balanceStages(null),
  ]).session(session);
  return row?.balance ?? 0;
}

export async function getCashLedgerBalances({ companyId, session }) {
  const totals = await LedgerEntry.aggregate([
    { $match: { company: objectId(companyId), accountCode: ACCOUNTS.COMPANY_CASH } },
    ...balanceStages("$currency"),
  ]).session(session);

  return totals.map(({ _id, balance, entries }) => ({
    accountCode: ACCOUNTS.COMPANY_CASH,
    currency: _id,
    entries,
    ledgerBalance: balance,
  }));
}

// One cumulative read for all partners, including unresolved historical entries.
export async function getPartnerLedgerBalances({ companyId, session }) {
  const totals = await LedgerEntry.aggregate([
    { $match: { company: objectId(companyId), accountCode: ACCOUNTS.PARTNER_BALANCE } },
    ...resolvePartner,
    ...balanceStages({ membership: "$membership", currency: "$currency" }),
  ]).session(session);

  return totals.map(({ _id, balance, entries }) => ({
    accountCode: ACCOUNTS.PARTNER_BALANCE,
    membershipId: _id.membership?.toString() ?? null,
    currency: _id.currency,
    entries,
    // Partner balances are credit-positive liabilities.
    ledgerBalance: 0 - balance,
  }));
}

export async function writeJournalEntries({
  accountOperationId,
  companyId,
  correspondentCollectionId,
  invitationId,
  transactionId,
  entries,
  userId,
  session,
}) {
  validateJournalBalance(entries);

  const formatted = entries.map((entry) => ({
    company: companyId,
    accountOperation: accountOperationId,
    correspondentCollection: correspondentCollectionId,
    invitation: invitationId,
    membership: entry.membership,
    transaction: transactionId,
    accountCode: entry.accountCode,
    currency: entry.currency,
    debit: entry.debit || 0,
    credit: entry.credit || 0,
    createdBy: userId,
  }));

  const insert = async tx => {
    await lockOperation(companyId, tx);
    return LedgerEntry.insertMany(formatted, { session: tx });
  };
  return session ? insert(session) : runTransaction(insert);
}

export function validateJournalBalance(entries) {
  const balances = new Map();

  for (const e of entries) {
    if (!balances.has(e.currency)) {
      balances.set(e.currency, 0);
    }

    balances.set(e.currency, balances.get(e.currency) + e.debit - e.credit);
  }

  for (const [currency, balance] of balances.entries()) {
    if (Math.abs(balance) > 0.001) {
      throw new Error(`Journal not balanced for currency: ${currency}`);
    }
  }
}
