import { transactionAudit } from "../middlewares/transactionAudit.js";
import { closeIntent } from "../controllers/financialIntent.controller.js";
import {
  createTransaction,
  createCollectionTransaction,
  payTransaction,
  cancelPendingTransaction,
  reverseCompletedTransaction,
  getMyTransactions,
  getTransactions,
  getTransactionIntent,
  getPaymentStatus,
  getTransactionById,
  getTransactionByCode,
  getTrialBalance,
  legacyTransactionRouteDisabled,
} from "../controllers/transaction.controller.js";
import { downloadReceipt } from "../controllers/receipt.controller.js";
import { catchAsync } from "../middlewares/errorHandler.js";
import verifyToken from "../middlewares/verifyToken.js";
import resolveCompanyContext from "../middlewares/resolveCompanyContext.js";
import express from "express";
import { audit } from "../middlewares/audit.js";
import verifyTransactionPin from "../middlewares/verifyTransactionPin.js";
import { requireManagerContext } from "../middlewares/requireManagerContext.js";
import { requireVerifiedUser } from "../middlewares/requireVerifiedUser.js";
import { requireCompanyModule } from "../middlewares/requireCompanyModule.js";
import { COMPANY_MODULES } from "../constants/companyModules.js";

const router = express.Router();

router.use(verifyToken);
router.use(requireVerifiedUser);
router.use(resolveCompanyContext);
const requireTransfers = requireCompanyModule(COMPANY_MODULES.TRANSFERS);

// ROUTE TO MAKE A NEW TRANSACTION

router.post(
  "/",
  requireTransfers,
  transactionAudit("TRANSACTION_CREATE"),
  catchAsync(createTransaction),
);

router.post(
  "/collections",
  requireTransfers,
  requireCompanyModule(COMPANY_MODULES.CORRESPONDENT_COLLECTIONS),
  audit("ACCOUNT_OPERATION_COLLECTION_DEPOSIT", "AccountOperation"),
  catchAsync(createCollectionTransaction),
);

router.post(
  "/pay/:transactionCode",
  requireTransfers,
  transactionAudit("TRANSACTION_PAY"),
  catchAsync(payTransaction),
);
router.post("/intent/close", requireTransfers, catchAsync(closeIntent("transaction")));
router.get("/intent", requireTransfers, catchAsync(getTransactionIntent));
router.get("/payment/:transactionCode", requireTransfers, requireManagerContext, catchAsync(getPaymentStatus));
router.get("/receipt/:id", catchAsync(downloadReceipt));
// ROUTE TO RETRIEVE ALL THE TRANSACTION BELONG TO A COMPANY
router.get("/", catchAsync(getTransactions));
router.post("/history/search", catchAsync(getTransactions));

// ROUTE TO RETRIEVE ALL TRANSACTIONS OF A PARTNER
router.get("/mine", catchAsync(getMyTransactions));

// ROUTE TO GET A TRANSACTION BY ITS ID
router.get("/id/:id", catchAsync(getTransactionById));

// Get transaction by code
router.get("/code/:transactionCode", catchAsync(getTransactionByCode));

// ROUTE TO EDIT A TRANSACTION
router.put("/:id/edit", legacyTransactionRouteDisabled);

// ROUTE TO CANCEL A TRANSACTION
router.put(
  "/:transactionCode/cancel",
  requireTransfers,
  transactionAudit("TRANSACTION_CANCEL"),
  catchAsync(cancelPendingTransaction),
);

// Route to reverse a completed transaction
router.post(
  "/:transactionCode/reverse",
  requireTransfers,
  requireManagerContext,
  transactionAudit("TRANSACTION_REVERSE"),
  verifyTransactionPin,
  catchAsync(reverseCompletedTransaction),
);

// ROUTE TO RESTORE A TRANSACTION
router.put("/:id/restore", legacyTransactionRouteDisabled);

router.get("/trial-balance", catchAsync(getTrialBalance));
export default router;
