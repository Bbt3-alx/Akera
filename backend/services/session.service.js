import { createHash } from "node:crypto";
import RevokedSession from "../models/RevokedSession.js";
import { ApiError } from "../middlewares/errorHandler.js";

export function sessionUnavailable() {
  return new ApiError(503, "Session verification unavailable", "SESSION_UNAVAILABLE");
}

export function sessionIdentity(token, expiry) {
  // Supports existing signed sessions that predate the per-login jti.
  return {
    digest: createHash("sha256").update(token).digest("hex"),
    expiresAt: expiry === undefined ? null : new Date(expiry * 1000),
  };
}

export function isSessionRevoked({ digest }) {
  return RevokedSession.exists({ _id: digest }).read("primary");
}

export async function revokeSession({ digest, expiresAt }) {
  try {
    const result = await RevokedSession.updateOne(
      { _id: digest },
      { $setOnInsert: { expiresAt } },
      { upsert: true, writeConcern: { w: "majority" } },
    );
    if (!result.acknowledged) throw sessionUnavailable();
  } catch {
    // A failed write can have an unknown outcome. Never report success.
    throw sessionUnavailable();
  }
}
