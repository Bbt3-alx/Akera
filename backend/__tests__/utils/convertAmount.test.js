import { describe, expect, it } from "@jest/globals";
import { convert } from "../../utils/convertAmount.js";

describe("FCFA / GNF conversion", () => {
  it.each([
    [3, "FCFA", "GNF", 82500, 50],
    [3, "FCFA", "GNF", 82499.99, 49],
    [3, "FCFA", "GNF", 82500.01, 50],
    [128138, "GNF", "FCFA", 82008.32, 7813],
    [128138, "GNF", "FCFA", 82008.33, 7812],
    [0.03, "FCFA", "GNF", 8250000, 50],
    [1e-7, "GNF", "FCFA", 1e-7, 5000],
    [Number.MAX_SAFE_INTEGER, "GNF", "FCFA", 5000, Number.MAX_SAFE_INTEGER],
    [12.5, "fcfa", "FCFA", undefined, 12.5],
  ])("converts %s %s to %s at %s with a single half-up rounding", (amount, from, to, rate, result) => {
    expect(convert({ amount, from, to, rate })).toBe(result);
  });

  it.each([
    [-1, "GNF", "GNF", 82000, "INVALID_AMOUNT"],
    [Number.MAX_SAFE_INTEGER + 1, "FCFA", "FCFA", 82000, "INVALID_AMOUNT"],
    [1, "GNF", "FCFA", 85000, "INVALID_CONVERTED_AMOUNT"],
    [Number.MAX_SAFE_INTEGER, "FCFA", "GNF", 85000, "INVALID_CONVERTED_AMOUNT"],
    [10, "FCFA", "GNF", 0, "INVALID_RATE"],
    [10, "FCFA", "GNF", Number.MAX_SAFE_INTEGER + 1, "INVALID_RATE"],
  ])("rejects %s %s to %s at %s before posting", (amount, from, to, rate, errorCode) => {
    expect(() => convert({ amount, from, to, rate })).toThrow(
      expect.objectContaining({ statusCode: 400, errorCode }),
    );
  });
});
