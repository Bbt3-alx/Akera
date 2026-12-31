import { ApiError } from "./errorHandler.js";

export const requireManagerContext = (req, res, next) => {
  if (req.context?.role !== "manager") {
    return next(
      new ApiError(
        403,
        "This operation requires a manager in the active company",
        "TRANSACTION_PIN_MANAGER_REQUIRED",
      ),
    );
  }

  next();
};
