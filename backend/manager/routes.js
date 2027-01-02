import localAccess from "./localAccess.js";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { isObjectIdOrHexString } from "mongoose";
import verifyToken from "../middlewares/verifyToken.js";
import verifyTransactionPin from "../middlewares/verifyTransactionPin.js";
import { requireVerifiedUser } from "../middlewares/requireVerifiedUser.js";
import resolveCompanyContext from "../middlewares/resolveCompanyContext.js";
import { transactionPinLimiter } from "../middlewares/transactionPinRateLimit.js";
import { catchAsync, ApiError } from "../middlewares/errorHandler.js";
import { getTransactionPinStatus, setupTransactionPin } from "../services/security.service.js";
import { check } from "./core.js";
import { Draft } from "./models.js";
import { saveDraft, openDraft, uuid } from "./opening.js";
import { getWorkspace, execute, policy, buyerStatement, lookupTransferCode } from "./commands.js";
import { counterPolicy, counterWorkspace } from "./commands.js";
import { counterReceipt } from "./correspondentReceipt.js";
import { mobileReceipt } from "./mobileReceipt.js";
import { activityReport, reportCsv, reportPdf } from "./collaboratorReports.js";
import { sendReport } from "./reportRoutes.js";
import { acceptLocalInvitation } from "./localTeam.js";
import { receiptPdf } from "./paymentsReceipt.js";
import {
  changePassword,
  getCompanyLogo,
  getProfile,
  updateCompanyLogo,
  updateProfile,
} from "./profile.js";
import { requestEmailChange, confirmEmailChange } from "./emailChange.js";

const router = Router();
router.use(verifyToken, requireVerifiedUser);
router.get(
  "/drafts",
  catchAsync(async (req, res) => {
    const drafts = await Draft.find({ owner: req.user.id, company: null })
      .sort({ updatedAt: -1 })
      .select("key revision step updatedAt data.name")
      .lean();
    const { configured } = await getTransactionPinStatus(req.user.id);
    res.json({ drafts, configured });
  }),
);
router.get(
  "/drafts/:key",
  catchAsync(async (req, res) => {
    const draft = await Draft.findOne({
      owner: req.user.id,
      key: uuid(req.params.key),
      company: null,
    }).lean();
    check(draft, "Brouillon introuvable.", 404);
    res.json(draft);
  }),
);
router.put(
  "/drafts/:key",
  catchAsync(async (req, res) => {
    const draft = await saveDraft(req.user.id, req.params.key, req.body);
    res.json(draft);
  }),
);
router.post(
  "/pin",
  transactionPinLimiter,
  catchAsync(async (req, res) => {
    const { transactionPin, currentPassword } = req.body;
    res.json(await setupTransactionPin({ transactionPin, currentPassword, userId: req.user.id }));
  }),
);
router.post(
  "/drafts/:key/open",
  verifyTransactionPin,
  catchAsync(async (req, res) => {
    res.json(await openDraft(req.user.id, req.params.key, req.body.revision));
  }),
);
router.post(
  "/:companyId/statement",
  catchAsync(async (req, res) => {
    check(isObjectIdOrHexString(req.params.companyId), "Entreprise invalide.");
    res.json(await buyerStatement(req.params.companyId, req.user, req.body.invitationCode));
  }),
);
router.post(
  "/correspondent/accept",
  rateLimit({ windowMs: 900000, max: 10, keyGenerator: (req) => String(req.user.id) }),
  catchAsync(async (req, res) => {
    res.json(await acceptLocalInvitation(req.user.id, req.body));
  }),
);
router.use(
  "/collaborator",
  (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  },
  localAccess,
);

// The scope is explicit: a team invitation grants no company membership.
const delegated = "/collaborator/:companyId/:memberId";
router.use(delegated, (req, res, next) => {
  check(
    isObjectIdOrHexString(req.params.companyId) && /^[a-z0-9-]{6,64}$/i.test(req.params.memberId),
    "Établissement invalide.",
    400,
  );
  next();
});
function validateCounterPin(req, res, next) {
  if (req.body?.action === "orderClaim") return checkClaimPin(req, res, next);
  if (counterPolicy(req.body?.action).pin === false) return next();
  req.body.transactionPin = req.body.payload?.pin;
  return verifyTransactionPin(req, res, next);
}
const checkClaimPin = catchAsync(async (req, res, next) => {
  const { configured } = await getTransactionPinStatus(req.user.id);
  check(configured, "Créez votre PIN personnel avant de commencer une remise.", 403);
  next();
});
router.get(
  delegated,
  catchAsync(async (req, res) => {
    res.json(await counterWorkspace(req.params.companyId, req.user.id, null, req.params.memberId));
  }),
);
const proofPath = "/mobile-money/:id/proof";
function mobileProof(role) {
  return catchAsync(async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const { companyId, memberId, id } = req.params;
    if (role !== "collaborator") check(req.context.role === role, "Accès refusé.", 403);
    const state = role === "manager"
      ? await getWorkspace(companyId, req.user.id, true)
      : await counterWorkspace(companyId, req.user.id, null, memberId);
    const pdf = await mobileReceipt(state, id);
    res.set("Content-Disposition", 'inline; filename="justificatif-mobile-money.pdf"');
    res.type("application/pdf").send(pdf);
  });
}
router.get(delegated + proofPath, mobileProof("collaborator"));
router.post(
  delegated + "/reports/:format",
  catchAsync(async (req, res) => {
    const { companyId, memberId, format } = req.params;
    check(["preview", "csv", "pdf"].includes(format), "Format de rapport inconnu.", 404);
    // Keep customer search terms out of URLs. Every read, including a download
    // after a preview, resolves the current delegation again.
    const state = await counterWorkspace(companyId, req.user.id, null, memberId);
    const report = activityReport(state, req.body);
    if (format === "preview") return res.json(report);
    const filename = report.scope === "team" ? "activite-etablissement" : "mon-activite";
    if (format === "csv")
      return res.attachment(filename + ".csv").type("text/csv").send(reportCsv(report));
    res.set("Content-Disposition", 'inline; filename="' + filename + '.pdf"');
    res.type("application/pdf").send(await reportPdf(report));
  }),
);
router.post(
  delegated + "/recover",
  catchAsync(async (req, res) => {
    res.json(
      await counterWorkspace(
        req.params.companyId,
        req.user.id,
        { commandId: req.body?.commandId },
        req.params.memberId,
      ),
    );
  }),
);
router.post(
  delegated + "/commands",
  validateCounterPin,
  catchAsync(async (req, res) => {
    res.json(
      await execute(req.params.companyId, req.user.id, req.body, true, {
        delegatedMemberId: req.params.memberId,
        authSession: req.authSession,
      }),
    );
  }),
);
router.get(
  delegated + "/receipts/:reference",
  catchAsync(async (req, res) => {
    const state = await counterWorkspace(
      req.params.companyId,
      req.user.id,
      null,
      req.params.memberId,
    );
    const bytes = await counterReceipt(
      { finance: { receipts: state.receipts } },
      req.params.reference,
    );
    res.type("application/pdf").send(bytes);
  }),
);

router.use(
  "/:companyId",
  (req, res, next) => {
    check(
      req.params.companyId === req.get("x-company-id"),
      "Entreprise différente de la sélection.",
      403,
    );
    next();
  },
  resolveCompanyContext,
);

router.get(
  "/:companyId",
  catchAsync(async (req, res) => {
    res.json(await getWorkspace(req.params.companyId, req.user.id));
  }),
);
router.post("/:companyId/reports/:format", catchAsync((req, res) => sendReport(req, res, false)));
router.get("/:companyId" + proofPath, mobileProof("manager"));
router.get(
  "/:companyId/company-logo",
  catchAsync(async (req, res) => {
    check(req.context.role === "manager", "Accès refusé.", 403);
    res.json(await getCompanyLogo(req.params.companyId, req.user.id));
  }),
);
router.patch(
  "/:companyId/company-logo",
  catchAsync(async (req, res) => {
    check(req.context.role === "manager", "Accès refusé.", 403);
    res.json(await updateCompanyLogo(req.params.companyId, req.user.id, req.body));
  }),
);
router.use("/:companyId/correspondent", (req, res, next) => {
  check(req.context.role === "partner", "Accès refusé.", 403);
  res.set("Cache-Control", "private, no-store");
  res.locals.counter = true;
  next();
});
router.get(
  "/:companyId/correspondent",
  catchAsync(async (req, res) => {
    res.json(await counterWorkspace(req.params.companyId, req.user.id));
  }),
);
router.post("/:companyId/correspondent/reports/:format", catchAsync((req, res) => sendReport(req, res, true)));
router.get("/:companyId/correspondent" + proofPath, mobileProof("partner"));
router.post(
  "/:companyId/correspondent/recover",
  catchAsync(async (req, res) => {
    res.json(
      await counterWorkspace(req.params.companyId, req.user.id, { commandId: req.body?.commandId }),
    );
  }),
);
router.post(
  "/:companyId/correspondent/commands",
  validateCounterPin,
  catchAsync(async (req, res) => {
    res.json(
      await execute(req.params.companyId, req.user.id, req.body, true, {
        authSession: req.authSession,
      }),
    );
  }),
);
router.get(
  "/:companyId/correspondent/receipts/:reference",
  catchAsync(async (req, res) => {
    const state = await counterWorkspace(req.params.companyId, req.user.id);
    const bytes = await counterReceipt(state, req.params.reference);
    res.type("application/pdf").send(bytes);
  }),
);

const profilePaths = (suffix) => [
  "/:companyId/profile" + suffix,
  "/:companyId/correspondent/profile" + suffix,
];
function profileRole(req, res) {
  const role = res.locals?.counter ? "partner" : "manager";
  check(req.context.role === role, "Accès refusé.", 403);
  return role;
}
router.get(
  profilePaths(""),
  catchAsync(async (req, res) => {
    const role = profileRole(req, res);
    res.json(await getProfile(req.params.companyId, req.user.id, role));
  }),
);
router.patch(
  profilePaths(""),
  catchAsync(async (req, res) => {
    const role = profileRole(req, res);
    res.json(await updateProfile(req.params.companyId, req.user.id, req.body, role));
  }),
);
const emailLimit = (max) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user.id),
    message: {
      success: false,
      code: 429,
      errorCode: "EMAIL_RATE_LIMITED",
      message: "Trop de tentatives. Réessayez dans quelques minutes.",
    },
  });

router.post(
  profilePaths("/email/request"),
  emailLimit(5),
  catchAsync(async (req, res) => {
    const role = profileRole(req, res);
    res.json(
      await requestEmailChange(req.params.companyId, req.user.id, req.authSession, req.body, role),
    );
  }),
);
router.post(
  profilePaths("/email/confirm"),
  emailLimit(20),
  catchAsync(async (req, res) => {
    const role = profileRole(req, res);
    const result = await confirmEmailChange(
      req.params.companyId,
      req.user.id,
      req.authSession,
      req.body,
      role,
    );
    res.clearCookie("token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });
    res.json(result);
  }),
);
router.post(
  profilePaths("/password"),
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => String(req.user.id),
    message: {
      success: false,
      code: 429,
      errorCode: "PASSWORD_RATE_LIMITED",
      message: "Trop de tentatives. Patientez 15 minutes avant de réessayer.",
    },
  }),
  catchAsync(async (req, res) => {
    const role = profileRole(req, res);
    const result = await changePassword(
      req.params.companyId,
      req.user.id,
      req.authSession.tokenVersion,
      req.body,
      role,
    );
    res.clearCookie("token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });
    res.json(result);
  }),
);
router.post(
  "/:companyId/lookup",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => String(req.user.id),
    message: {
      success: false,
      code: 429,
      message: "Trop de codes incorrects. Patientez avant de réessayer.",
    },
  }),
  catchAsync(async (req, res) => {
    check(req.context.role === "manager", "Accès refusé.", 403);
    res.json(await lookupTransferCode(req.params.companyId, req.user.id, req.body));
  }),
);
router.post(
  "/:companyId/commands",
  (req, res, next) => {
    if (req.body?.action === "orderClaim") return checkClaimPin(req, res, next);
    if (policy(req.body?.action).pin === false) return next();
    req.body.transactionPin = req.body.payload?.pin;
    return verifyTransactionPin(req, res, next);
  },
  catchAsync(async (req, res) => {
    res.json(
      await execute(req.params.companyId, req.user.id, req.body, false, {
        authSession: req.authSession,
      }),
    );
  }),
);
router.get(
  "/:companyId/receipts/:reference",
  catchAsync(async (req, res) => {
    check(req.context.role === "manager", "Reçu inaccessible.", 403);
    const state = await getWorkspace(req.params.companyId, req.user.id);
    check(state.receipts, "Registre indisponible.", 404);
    const bytes = await receiptPdf(state, req.params.reference);
    res
      .type("application/pdf")
      .attachment(req.params.reference.replace(/[^a-zA-Z0-9-]/g, "") + ".pdf")
      .send(bytes);
  }),
);
router.use((error, req, res, next) => {
  if (error.code === 11000)
    return next(
      new ApiError(
        409,
        "Cette opération ou cette référence existe déjà. Actualisez les données.",
        "MANAGER_CONFLICT",
      ),
    );
  next(error);
});
export default router;
