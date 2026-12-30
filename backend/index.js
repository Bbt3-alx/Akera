import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import { createRequestBudgets } from "./middlewares/requestBudgets.js";
import helmet from "helmet";
import dotenv from "dotenv";
import { connectDB } from "./config/connectDB.js";
import cookieParser from "cookie-parser";
import path from "path";
import { CORS_OPTIONS, RATE_LIMIT_OPTIONS } from "./config/config.js";
import companyRecoveryRoutes from "./routes/companyRecoveryRoute.js";
import managerRoutes from "./manager/routes.js";
import authRoutes from "./routes/auth.route.js";
import userRoutes from "./routes/userRoute.js";
import companyRoutes from "./routes/companyRoute.js";
import partnerRoutes from "./routes/partnerRoute.js";
import transactionRoutes from "./routes/transactionRoute.js";
import buyOperationRoutes from "./routes/buyOperationRoutes.js";
import sellOperationRoutes from "./routes/sellOperationRoutes.js";
import paymentRoutes from "./routes/paymentRoutes.js";
import shipmentRoutes from "./routes/shippingOperationRoutes.js";
import usdTransactionRoutes from "./routes/usdTransactionRoutes.js";
import usdCustomerRoutes from "./routes/usdCustomerRoutes.js";
import receiptRoutes from "./routes/receiptRoute.js";
import companyBrandingRoutes from "./routes/companyBrandingRoute.js";
import securityRoutes from "./routes/securityRoute.js";
import membershipRoutes from "./routes/membershipRoute.js";
import companyInvitationRoutes from "./routes/companyInvitationRoute.js";
import companyExchangeRateRoutes from "./routes/companyExchangeRateRoute.js";
import companyCashRoutes from "./routes/companyCashRoute.js";
import companyDashboardRoutes from "./routes/companyDashboardRoute.js";
import accountOperationRoutes from "./routes/accountOperationRoute.js";
import correspondentCollectionRoutes from "./routes/correspondentCollectionRoute.js";
import correspondentDeliveryRoutes from "./routes/correspondentDeliveryRoute.js";
import correspondentModificationRequestRoutes from "./routes/correspondentModificationRequestRoute.js";
import remoteAgentPayoutRoutes from "./routes/remoteAgentPayoutRoute.js";
import reconciliationRoutes from "./routes/reconciliationRoute.js";
import auditTimelineRoutes from "./routes/auditTimelineRoute.js";
import { swaggerDocs, swaggerUi } from "./swaggerConfig.js";
import { activityLogger } from "./middlewares/activityLogger.js";
import getDashboard from "./routes/dashbordRoute.js";
import { errorHandler, catchAsync } from "./middlewares/errorHandler.js";
import { standardizeResponse } from "./middlewares/responseFormatter.js";
import { xssProtection } from "./middlewares/security.js";
import { idempotencyCheck } from "./middlewares/idempotency.js";

dotenv.config();
const app = express();
const __dirname = path.resolve();

// CORS must run before middleware that can respond to preflight requests.
app.use(cors(CORS_OPTIONS));
app.options("*", cors(CORS_OPTIONS));

// Activity logger
app.use(activityLogger);

// Security Middleware
app.use(helmet());
const { edge, limitVerifiedRead } = createRequestBudgets(RATE_LIMIT_OPTIONS);
app.locals.limitVerifiedRead = limitVerifiedRead;
app.use(edge);
app.use(rateLimit(RATE_LIMIT_OPTIONS));

// Body Parsers
app.use("/api/v1/manager/drafts", express.json({ limit: "512kb" }));
app.use(express.json({ limit: "10kb" }));
app.use(express.urlencoded({ extended: true, limit: "10kb" }));
app.use(cookieParser());

app.use(xssProtection);

// Routes
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/manager", managerRoutes);
app.use("/api/v1/company-recoveries", companyRecoveryRoutes);
app.use("/api/v1/users", userRoutes);
app.use("/api/v1/companies", companyRoutes);
app.use("/api/v1/partners", partnerRoutes);
app.use("/api/v1/transactions", transactionRoutes);
app.use("/api/v1/operations", buyOperationRoutes);
app.use("/api/v1/sells", sellOperationRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1/shipments", shipmentRoutes);
app.use("/api/v1/dollars", usdTransactionRoutes);
app.use("/api/v1/dollars", usdCustomerRoutes);
app.use("/api/v1/dashboard", getDashboard);
app.use("/api/v1/receipts", receiptRoutes)
app.use("/api/v1/company/branding", companyBrandingRoutes);
app.use("/api/v1/security", securityRoutes);
app.use("/api/v1/memberships", membershipRoutes);
app.use("/api/v1/company-invitations", companyInvitationRoutes);
app.use("/api/v1/company/exchange-rate", companyExchangeRateRoutes);
app.use("/api/v1/company/cash", companyCashRoutes);
app.use("/api/v1/company/dashboard", companyDashboardRoutes);
app.use("/api/v1/account-operations", accountOperationRoutes);
app.use("/api/v1/correspondent-collections", correspondentCollectionRoutes);
app.use("/api/v1/correspondent-deliveries", correspondentDeliveryRoutes);
app.use(
  "/api/v1/correspondent-modification-requests",
  correspondentModificationRequestRoutes,
);
app.use("/api/v1/remote-agent-payouts", remoteAgentPayoutRoutes);
app.use("/api/v1/reconciliation", reconciliationRoutes);
app.use("/api/v1/audit-logs", auditTimelineRoutes);
// app.use(standardizeResponse);
app.use((err, req, res, next) => {
  errorHandler(err, req, res);
});

// Swagger (Dev only)
// if (process.env.NODE_ENV !== "production") {
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocs));
// }

// Production static files
if (process.env.NODE_ENV === "production") {
  app.use(
    express.static(path.join(__dirname, "/frontend/dist"), {
      maxAge: "1y",
    }),
  );
  app.get("*", (req, res) => {
    res.sendFile(path.resolve(__dirname, "frontend", "dist", "index.html"));
  });
}

process.on("unhandledRejection", (err) => {
  console.error("UNHANDLED REJECTION:", err);
});

process.on("uncaughtException", (err) => {
  console.error("UNCAUGHT EXCEPTION:", err);
});

// Error Handling
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({
    success: false,
    code: 500,
    message: "Internal Server Error",
  });
});

// Start server
const startServer = async () => {
  try {
    await connectDB();
    const PORT = process.env.PORT || 3000;
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
};

if (process.env.NODE_ENV !== "test") {
  startServer();
}

export default app;
