import rateLimit from "express-rate-limit";

const windowMs = 15 * 60 * 1000;
const max = 5;

export const transactionPinLimiter = rateLimit({
  windowMs,
  max,
  message: "Too many transaction PIN attempts, please try again later.",
  standardHeaders: true,
  legacyHeaders: false,
});

// The PIN belongs to the user across companies. Count only verification
// failures, even if a valid PIN is followed by a rejected business operation.
export const pinVerificationLimiter = rateLimit({
  windowMs,
  max,
  keyGenerator: (req) => String(req.user.id),
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => !res.locals.invalidTransactionPin,
  message: {
    success: false,
    code: 429,
    errorCode: "TRANSACTION_PIN_RATE_LIMITED",
    message: "Too many invalid transaction PINs. Please try again later.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});
