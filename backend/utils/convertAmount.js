import { ApiError } from "../middlewares/errorHandler.js";
import { exchangeAmount, isValidRate } from "../../shared/exchange.js";

/**
 * Convert an amount between supported currencies.
 *
 * Rate semantics for FCFA <-> GNF conversions:
 * - `rate` is the value of 5000 FCFA expressed in GNF in both directions.
 *   Example: if `FCFA_BASE = 5000` and `rate = 85000`, then 5000 FCFA == 85_000 GNF.
 *
 * @param {Object} params
 * @param {number} params.amount - Amount in the source currency (>= 0).
 * @param {string} params.from - Source currency code (e.g. "FCFA").
 * @param {string} params.to - Target currency code (e.g. "GNF").
 * @param {number} params.rate - Exchange rate according to the semantics above (> 0).
 * @returns {number} Converted amount (rounded to nearest integer).
 * @throws {ApiError} On invalid input or unsupported conversion.
 */
export function convert({ amount, from, to, rate }) {
  const f = String(from || "").toUpperCase();
  const t = String(to || "").toUpperCase();

  if (!f || !t) {
    throw new ApiError(400, "Invalid currency", "INVALID_CURRENCY");
  }

  if (!Number.isFinite(amount) || amount < 0 || amount > Number.MAX_SAFE_INTEGER) {
    throw new ApiError(400, "Invalid amount", "INVALID_AMOUNT");
  }

  if (f === t) return amount;

  if (!isValidRate(rate)) {
    throw new ApiError(400, "Invalid exchange rate", "INVALID_RATE");
  }

  if (!["FCFA", "GNF"].includes(f) || !["FCFA", "GNF"].includes(t)) {
    throw new ApiError(
      400,
      `Unsupported currency conversion: ${f} → ${t}`,
      "UNSUPPORTED_CURRENCY",
    );
  }
  if (amount === 0) return 0;

  const result = exchangeAmount(amount, f, rate, "half-up");
  if (result === null) {
    throw new ApiError(400, "Converted amount is out of range", "INVALID_CONVERTED_AMOUNT");
  }
  return result;
}
