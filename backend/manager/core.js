import { randomUUID } from "node:crypto";
import { ApiError } from "../middlewares/errorHandler.js";

export const id = () => randomUUID();

export function check(condition, message, status = 400) {
  if (!condition) throw new ApiError(status, message, "MANAGER_OPERATION_REFUSED");
}

export function field(value, label = "Champ", max = 180) {
  check(
    typeof value === "string" && value.trim() && value.trim().length <= max,
    label + " invalide ou manquant.",
  );
  return value.trim();
}

export function amount(value, label = "Montant", allowZero = false) {
  check(
    typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value)),
    label + " invalide.",
  );
  const n = Number(value);
  check(Number.isSafeInteger(n) && n >= (allowZero ? 0 : 1), label + " invalide.");
  return n;
}

export function blankState() {
  return {
    companyId: "",
    companyName: "",
    revision: 0,
    settings: { rate: 0, roundGNF: 1, roundFCFA: 1, threshold: 0 },
    members: [],
    cash: { main: 0 },
    openingCash: { main: 0 },
    cost: 0,
    estimated: false,
    transfers: [],
    receipts: [],
    advances: [],
    incidents: [],
    refunds: [],
    payments: [],
    exchanges: [],
    orders: [],
    transits: [],
    movements: [],
    buyers: [],
    adjustments: [],
    audit: [],
    checks: [],
    priorities: [],
    private: {},
  };
}
