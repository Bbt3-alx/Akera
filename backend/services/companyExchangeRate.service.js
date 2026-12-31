import { lockOperation } from "../utils/companyOperation.js";
import { runTransaction } from "../utils/dbTransaction.js";
import CompanyExchangeRate from "../models/CompanyExchangeRate.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { isValidRate } from "../../shared/exchange.js";

export const CANONICAL_EXCHANGE_RATE_FROM = "FCFA";
export const CANONICAL_EXCHANGE_RATE_TO = "GNF";

export async function getCurrentCompanyExchangeRate({ companyId, session }) {
  const query = CompanyExchangeRate.findOne({ company: companyId });
  if (session) query.session(session);
  return query.lean();
}

export async function upsertCompanyExchangeRate({
  companyId,
  userId,
  role,
  payload = {},
}) {
  assertManagerRole(role);
  const rate = normalizeRate(payload.rate);

  return runTransaction(async session => {
    await lockOperation(companyId, session);
    return CompanyExchangeRate.findOneAndUpdate(
      { company: companyId },
      {
        $set: {
          rate,
          from: CANONICAL_EXCHANGE_RATE_FROM,
          to: CANONICAL_EXCHANGE_RATE_TO,
          setBy: userId,
        },
      },
      {
        new: true,
        session,
        runValidators: true,
        setDefaultsOnInsert: true,
        upsert: true,
      },
    ).lean();
  });
}

function assertManagerRole(role) {
  if (role !== "manager") {
    throw new ApiError(
      403,
      "Only managers can update exchange rates",
      "EXCHANGE_RATE_MANAGER_REQUIRED",
    );
  }
}

function normalizeRate(rate) {
  if (!isValidRate(rate)) {
    throw new ApiError(
      400,
      "Exchange rate must be positive and within the safe numeric range",
      "INVALID_EXCHANGE_RATE",
    );
  }

  return rate;
}
