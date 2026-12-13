export const FCFA_BASE: 5000;
export function isValidRate(rate: unknown): rate is number;
export function exchangeAmount(
  amount: number,
  from: "FCFA" | "GNF",
  rate: number,
  rounding: "floor" | "half-up",
): number | null;
