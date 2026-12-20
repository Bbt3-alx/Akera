import { ACCOUNTS } from "../constants/accounts.js";
import LedgerEntry from "../models/LedgerEntry.js";
import AuditLog from "../models/AuditLog.js";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const SECURITY_ACTION_PREFIX = "SECURITY_";

// These requests can move money but their original audit format records
// only successful HTTP responses. Do not infer an effect from the label.
const UNCLASSIFIED_ACTIONS = [
  "COMPANY_CASH_DEPOSIT",
  "ACCOUNT_OPERATION_COLLECTION_DEPOSIT",
  "ACCOUNT_OPERATION_CONFIRM",
  "CORRESPONDENT_COLLECTION_CREATE",
  "CORRESPONDENT_COLLECTION_CONFIRM",
  "CORRESPONDENT_COLLECTION_PAY",
  "CORRESPONDENT_COLLECTION_CANCEL",
  "CORRESPONDENT_DELIVERY_CONFIRM",
  "REMOTE_AGENT_AGENT_DEPOSIT",
  "REMOTE_AGENT_PAYOUT_PAY",
];

export async function listAuditTimelineLogs({
  companyId,
  filters = {},
  pagination = {},
}) {
  const page = normalizePositiveInteger(pagination.page, DEFAULT_PAGE);
  const limit = Math.min(
    normalizePositiveInteger(pagination.limit, DEFAULT_LIMIT),
    MAX_LIMIT,
  );
  const query = buildAuditLogQuery(companyId, filters);

  const securityQuery = buildSecuritySummaryQuery(query);
  const [logs, total, today, security] = await Promise.all([
    AuditLog.find(query)
      .populate("userId", "firstName lastName name email")
      .sort({ Timestamp: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(query),
    AuditLog.countDocuments({
      ...query,
      Timestamp: {
        ...(query.Timestamp ?? {}),
        $gte: startOfUtcDay(new Date()),
      },
    }),
    securityQuery ? AuditLog.countDocuments(securityQuery) : 0,
  ]);

  return {
    logs: await attachJournalEntries(logs, companyId),
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
    summary: {
      total,
      today,
      security,
    },
  };
}

function buildSecuritySummaryQuery(query) {
  if (typeof query.action === "string") {
    return query.action.startsWith(SECURITY_ACTION_PREFIX) ? query : null;
  }

  return {
    ...query,
    action: new RegExp(`^${escapeRegExp(SECURITY_ACTION_PREFIX)}`),
  };
}

// The same transaction can have creation, payment and reversal postings.
// Read only the exact rows attached to each effect and scope both sides.
async function attachJournalEntries(logs, companyId) {
  const ids = logs.filter(log => log.outcome === "recorded").flatMap(log => log.ledgerEntryIds ?? []);
  const entries = ids.length ? await LedgerEntry.find({
    company: companyId, _id: { $in: ids },
  }).select("transaction accountCode currency debit credit").lean() : [];
  const byId = new Map(entries.map(entry => [String(entry._id), entry]));

  return logs.map(log => {
    if (!log.outcome && UNCLASSIFIED_ACTIONS.includes(log.action)) return { ...log, outcome: "legacy" };
    if (log.outcome !== "recorded") return log;
    const rowIds = (log.ledgerEntryIds ?? []).map(String);
    const matches = rowIds.map(id => byId.get(id));
    if (new Set(rowIds).size !== rowIds.length ||
        matches.some(row => !row || String(row.transaction) !== String(log.targetId)) ||
        !completePosting(log.action, matches)) {
      return { ...log, outcome: "unknown" };
    }
    return {
      ...log,
      entries: matches.map(({ accountCode, currency, debit, credit }) => ({
        accountCode, currency, debit, credit,
      })),
    };
  });
}

// Rows of a creation and its payment have the same transaction ID. Validate
// the whole set of debit/credit pairs for this action, in insertion order.
// Never derive amounts from audit metadata or from the current exchange rate.
const { PARTNER_BALANCE, CLEARING, FX_POSITION, COMPANY_CASH } = ACCOUNTS;
const postingPairs = new Map([
  ["TRANSACTION_CREATE", [[PARTNER_BALANCE, CLEARING]]],
  ["TRANSACTION_CANCEL", [[CLEARING, PARTNER_BALANCE]]],
  ["TRANSACTION_PAY", [[CLEARING, FX_POSITION], [FX_POSITION, COMPANY_CASH]]],
  ["TRANSACTION_REVERSE", [[FX_POSITION, CLEARING], [COMPANY_CASH, FX_POSITION], [CLEARING, PARTNER_BALANCE]]],
]);

function completePosting(action, rows) {
  const pairs = postingPairs.get(action);
  if (!pairs || rows.length !== 2 * pairs.length) return false;
  return pairs.every(([from, to], index) => {
    const debit = rows[2 * index];
    const credit = rows[2 * index + 1];
    return debit.accountCode === from && credit.accountCode === to &&
      debit.currency === credit.currency && debit.debit > 0 && debit.debit === credit.credit &&
      debit.credit === 0 && credit.debit === 0;
  });
}

export function buildAuditLogQuery(companyId, filters) {
  const query = { companyId };

  for (const key of ["action", "collectionName"]) {
    if (typeof filters[key] === "string" && filters[key].trim()) {
      query[key] = filters[key].trim();
    }
  }

  if (typeof filters.search === "string" && filters.search.trim()) {
    query.targetCode = new RegExp(escapeRegExp(filters.search.trim()), "i");
  }

  if (filters.outcome === "legacy") {
    query.outcome = { $exists: false };
    query.$or = [{ collectionName: "Transaction" }, { action: { $in: UNCLASSIFIED_ACTIONS } }];
  } else if (["attempt", "recorded", "replay", "rejected", "unknown"].includes(filters.outcome)) {
    query.outcome = filters.outcome;
  }

  const timestampFilter = buildDateFilter(filters.from, filters.to);
  if (Object.keys(timestampFilter).length > 0) {
    query.Timestamp = timestampFilter;
  }

  return query;
}

function buildDateFilter(from, to) {
  const filter = {};

  if (from) {
    filter.$gte = new Date(`${from}T00:00:00.000Z`);
  }

  if (to) {
    filter.$lte = new Date(`${to}T23:59:59.999Z`);
  }

  return filter;
}

function normalizePositiveInteger(value, fallback) {
  const parsed = Number.parseInt(value, 10);

  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function startOfUtcDay(date) {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
