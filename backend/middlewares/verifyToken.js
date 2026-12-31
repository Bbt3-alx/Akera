import jwt from "jsonwebtoken";
import { isObjectIdOrHexString } from "mongoose";
import {
  isSessionRevoked,
  sessionIdentity,
  sessionUnavailable,
} from "../services/session.service.js";
import User from "../models/User.js";
import { ApiError } from "./errorHandler.js";

const extractBearerToken = (authHeader) => {
  if (!authHeader) {
    return null;
  }

  const match = authHeader.trim().match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
};

const verifyToken = async (req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  const authHeader = req.get?.("authorization") || req.headers.authorization;

  if (!authHeader || !/^Bearer\b/i.test(authHeader.trim())) {
    return next(
      new ApiError(
        401,
        "Authorization header missing or malformed",
        "AUTH_HEADER_INVALID",
      ),
    );
  }

  const token = extractBearerToken(authHeader);

  if (!token) {
    return next(
      new ApiError(
        401,
        "No token provided, authorization denied",
        "TOKEN_MISSING",
      ),
    );
  }

  if (!process.env.JWT_SECRET) return next(sessionUnavailable());
  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      return next(new ApiError(401, "Session expired", "TOKEN_EXPIRED"));
    }
    return next(new ApiError(401, "Invalid token", "TOKEN_INVALID"));
  }
  if (!isObjectIdOrHexString(payload.sub)) {
    return next(new ApiError(401, "Invalid token payload", "TOKEN_INVALID"));
  }

  const session = sessionIdentity(token, payload.exp);
  let user, revoked;
  try {
    [user, revoked] = await Promise.all([
      User.findById(payload.sub).select("_id email isActive tokenVersion").lean(),
      isSessionRevoked(session),
    ]);
  } catch {
    return next(sessionUnavailable());
  }

  if (!user) {
    return next(new ApiError(403, "Invalid token. Unauthorized.", "TOKEN_UNAUTHORIZED"));
  }
  if (revoked || payload.tokenVersion !== user.tokenVersion) {
    return next(new ApiError(401, "Token has been revoked. Please log in again", "TOKEN_REVOKED"));
  }
  if (user.isActive === false) {
    return next(new ApiError(403, "User account is inactive", "USER_INACTIVE"));
  }
  // A session can expire while waiting on the database, including TTL cleanup.
  if (session.expiresAt && session.expiresAt.getTime() <= Date.now()) {
    return next(new ApiError(401, "Session expired", "TOKEN_EXPIRED"));
  }

  req.authSession = { ...session, tokenVersion: payload.tokenVersion };
  req.user = { id: payload.sub, email: user.email };
  const limitVerifiedRead = req.app?.locals?.limitVerifiedRead;
  if (limitVerifiedRead) return limitVerifiedRead(req, res, next);
  next();
};

export default verifyToken;
