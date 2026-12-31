import { Types } from "mongoose";
import { ApiError } from "../middlewares/errorHandler.js";
import CompanyMembership from "../models/CompanyMembership.js";
import Transaction from "../models/Transaction.js";
import User from "../models/User.js";

export const historyOrder = { createdAt: -1, _id: -1 };

function invalid() {
  throw new ApiError(400, "Invalid history filters", "INVALID_HISTORY_FILTERS");
}

function literal(value) {
  if (typeof value !== "string" || value.length > 100) invalid();
  return new RegExp(value.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

function date(value) {
  const parsed = new Date(value);
  if (typeof value !== "string" || !Number.isFinite(+parsed) || parsed.toISOString() !== value) invalid();
  return parsed;
}

function integer(value, fallback, max) {
  if (value === undefined) return fallback;
  if (!["number", "string"].includes(typeof value) || !/^[1-9]\d*$/.test(value) || +value > max) invalid();
  return Number(value);
}

// A boundary is a position in an already authorised result, never an access grant.
function parseHistory(value) {
  if (value === "start") return null;
  if (typeof value !== "string") invalid();
  const match = /^(\d{1,15})\.([a-f0-9]{24})\.(\d{1,12})\.(\d{1,15})$/.exec(value);
  if (!match) invalid();
  return { date: new Date(+match[1]), id: new Types.ObjectId(match[2]), total: +match[3], revision: +match[4] };
}

function partnerFilter(value) {
  // Match the displayed partner, including the historical creator fallback.
  const name = literal(value);
  return [
    { $lookup: {
      from: CompanyMembership.collection.name, localField: "membership", foreignField: "_id",
      pipeline: [{ $project: { user: 1 } }], as: "owner",
    } },
    { $lookup: {
      from: User.collection.name,
      let: { user: { $ifNull: [{ $first: "$owner.user" }, "$createdBy"] } },
      pipeline: [
        { $match: { $expr: { $eq: ["$_id", "$$user"] } } },
        { $project: { fullName: { $trim: { input: { $concat: [
          { $ifNull: ["$firstName", ""] }, " ", { $ifNull: ["$lastName", ""] },
        ] } } }, name: 1 } },
        { $match: { $or: [{ fullName: name }, { fullName: "", name }] } },
      ],
      as: "matchingPartner",
    } },
    { $match: { "matchingPartner.0": { $exists: true } } },
    { $unset: ["owner", "matchingPartner"] },
  ];
}

export async function readHistory(filter, query) {
  const page = integer(query.page, 1, 100000000);
  const limit = integer(query.limit, 10, 100);
  const boundary = parseHistory(query.history);
  const match = { company: new Types.ObjectId(filter.company) };
  if (filter.createdBy) match.createdBy = new Types.ObjectId(filter.createdBy);
  if (query.status !== undefined) {
    if (!Transaction.schema.path("status").enumValues.includes(query.status)) invalid();
    match.status = query.status;
  }
  if (query.from !== undefined || query.until !== undefined) {
    const from = date(query.from), until = date(query.until);
    if (until <= from) invalid();
    match.createdAt = { $gte: from, $lt: until };
  }
  if (query.beneficiary !== undefined) match.beneficiaryName = literal(query.beneficiary);
  if (query.partner !== undefined && filter.createdBy) invalid();

  const within = boundary ? [{ $match: { $or: [
    { createdAt: { $lt: boundary.date } },
    { createdAt: boundary.date, _id: { $lte: boundary.id } },
  ] } }] : [];
  // One ordered input for the page, its total and the count of more recent rows.
  const [result] = await Transaction.aggregate([
    { $match: match },
    { $sort: historyOrder },
    ...(query.partner !== undefined ? partnerFilter(query.partner) : []),
    { $facet: {
      rows: [...within, { $skip: (page - 1) * limit }, { $limit: limit }],
      size: [...within, { $group: {
        _id: null, n: { $sum: 1 },
        updated: { $max: { $ifNull: ["$updatedAt", "$createdAt"] } },
      } }],
      all: [{ $count: "n" }],
      first: [{ $limit: 1 }, { $project: { createdAt: 1 } }],
    } },
  ]);
  const total = result.size[0]?.n ?? 0;
  // Two status transitions can cancel out in the count. Revalidate the
  // latest revision in the retained range as well, without locking writers.
  const revision = result.size[0]?.updated?.getTime() ?? 0;
  if (boundary && (boundary.total !== total || boundary.revision !== revision)) {
    // A status change or a backdated insertion would move rows across pages.
    throw new ApiError(409, "Transaction history changed", "HISTORY_CHANGED");
  }
  const head = result.first[0];
  const history = !boundary && head
    ? [head.createdAt.getTime(), head._id, total, revision].join(".")
    : query.history;
  return {
    transactions: result.rows,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit), history, newer: (result.all[0]?.n ?? 0) - total },
  };
}
