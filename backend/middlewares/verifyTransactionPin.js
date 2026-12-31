import User from "../models/User.js";
import { comparePin } from "../utils/hashPin.js";
import { ApiError, catchAsync } from "./errorHandler.js";
import { pinVerificationLimiter } from "./transactionPinRateLimit.js";

const checkPin = catchAsync(async (req, res, next) => {
  const pin = req.body?.transactionPin;
  if (pin == null || pin === "") {
    throw new ApiError(401, "Transaction PIN required", "TRANSACTION_PIN_REQUIRED");
  }

  if (typeof pin !== "string" || !/^\d{6}$/.test(pin)) {
    return rejectPin(res, next);
  }

  const user = await User.findById(req.user.id).select("+transactionPinHash");
  if (!user?.transactionPinHash) {
    throw new ApiError(403, "Transaction PIN not configured", "TRANSACTION_PIN_NOT_CONFIGURED");
  }

  if (!(await comparePin(pin, user.transactionPinHash))) {
    return rejectPin(res, next);
  }
  next();
});

function rejectPin(res, next) {
  res.locals.invalidTransactionPin = true;
  next(new ApiError(401, "Invalid Transaction PIN", "INVALID_TRANSACTION_PIN"));
}

export default function verifyTransactionPin(req, res, next) {
  return pinVerificationLimiter(req, res, (error) => {
    if (error) return next(error);
    return checkPin(req, res, next);
  });
}
