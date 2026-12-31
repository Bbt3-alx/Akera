// The quoted rate is always GNF per 5,000 FCFA.
export const FCFA_BASE = 5000;

export function isValidRate(rate) {
  return Number.isFinite(rate) && rate > 0 && rate <= Number.MAX_SAFE_INTEGER;
}

// Use the decimal representation exchanged over JSON, including exponent notation.
// Do not evaluate amount * rate or amount / rate in binary floating point.
function fraction(value) {
  if (Number.isSafeInteger(value)) return [BigInt(value), 1n];
  const [mantissa, exponent = "0"] = String(value).split("e");
  const [whole, decimals = ""] = mantissa.split(".");
  const digits = BigInt(whole + decimals);
  const scale = decimals.length - Number(exponent);
  return scale >= 0
    ? [digits, 10n ** BigInt(scale)]
    : [digits * 10n ** BigInt(-scale), 1n];
}

// Return null when the result cannot be posted as a positive, safe whole unit.
export function exchangeAmount(amount, from, rate, rounding) {
  if (!Number.isFinite(amount) || amount <= 0 || amount > Number.MAX_SAFE_INTEGER ||
      !isValidRate(rate) || (from !== "FCFA" && from !== "GNF") ||
      (rounding !== "floor" && rounding !== "half-up")) return null;

  const [units, unitScale] = fraction(amount);
  const [quote, quoteScale] = fraction(rate);
  const base = BigInt(FCFA_BASE) * quoteScale;
  const numerator = units * (from === "FCFA" ? quote : base);
  const denominator = unitScale * (from === "FCFA" ? base : quote);
  const offset = rounding === "half-up" ? denominator / 2n : 0n;
  const result = (numerator + offset) / denominator;
  return result > 0n && result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : null;
}
