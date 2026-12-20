import rateLimit from "express-rate-limit";
import { rateLimitMessage } from "../config/config.js";

function isRead(req) {
  if (req.method === "GET" || req.method === "HEAD") return true;
  // AK-15 sends names in a POST body. Match only this read-only endpoint,
  // including Express's optional trailing slash and case-insensitive forms.
  return req.method === "POST" &&
    /^\/api\/v1\/transactions\/history\/search\/?$/i.test(req.originalUrl.split("?")[0]);
}

export function createRequestBudgets({ windowMs, max, standardHeaders, legacyHeaders }) {
  const common = { windowMs, standardHeaders, legacyHeaders };
  // Two readers behind one address, plus one unchanged IP budget for
  // everything else. This ceiling counts every request, even rejected reads.
  const edge = rateLimit({
    ...common,
    max: 3 * max,
    requestPropertyName: "edgeRateLimit",
    message: rateLimitMessage("GLOBAL_RATE_LIMITED"),
  });
  const reader = rateLimit({
    ...common,
    max,
    keyGenerator: (req) => String(req.user.id),
    message: rateLimitMessage("READ_RATE_LIMITED"),
  });

  function limitVerifiedRead(req, res, next) {
    if (!isRead(req)) return next();
    // Only verifyToken calls this after checking the user and revocation.
    // Release the IP reservation on finish, even for a reader's own 429.
    res.locals.verifiedRead = true;
    return reader(req, res, next);
  }

  return { edge, limitVerifiedRead };
}
