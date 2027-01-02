import { Router } from "express";
import rateLimit from "express-rate-limit";
import { isObjectIdOrHexString } from "mongoose";
import { catchAsync } from "../middlewares/errorHandler.js";
import { transactionPinLimiter } from "../middlewares/transactionPinRateLimit.js";
import {
  changeTransactionPin,
  getTransactionPinStatus,
  setupTransactionPin,
} from "../services/security.service.js";
import { check } from "./core.js";
import { acceptLocalInvitation, localSpaces, previewLocalInvitation } from "./localTeam.js";
import { authorize, changePassword, getProfile, updateProfile } from "./profile.js";

// Mounted behind verified-account authentication, before company membership.
// A delegation never selects a company role or impersonates its holder.
const router = Router();
const invitationLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: (req) => String(req.user.id),
});

router.get(
  "/spaces",
  catchAsync(async (req, res) => {
    res.json(await localSpaces(req.user.id));
  }),
);
router.post(
  "/preview",
  invitationLimit,
  catchAsync(async (req, res) => {
    res.json(await previewLocalInvitation(req.user.id, req.body));
  }),
);
router.post(
  "/accept",
  invitationLimit,
  catchAsync(async (req, res) => {
    res.json(await acceptLocalInvitation(req.user.id, req.body, req.body?.preview ?? null));
  }),
);

const path = "/:companyId/:memberId";
function scope(req) {
  check(isObjectIdOrHexString(req.params.companyId), "Entreprise invalide.");
  return { localMemberId: req.params.memberId };
}
router.get(
  path + "/profile",
  catchAsync(async (req, res) => {
    res.json(await getProfile(req.params.companyId, req.user.id, scope(req)));
  }),
);
router.patch(
  path + "/profile",
  catchAsync(async (req, res) => {
    res.json(await updateProfile(req.params.companyId, req.user.id, req.body, scope(req)));
  }),
);
router.post(
  path + "/profile/password",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => String(req.user.id),
    skipSuccessfulRequests: true,
  }),
  catchAsync(async (req, res) => {
    const result = await changePassword(
      req.params.companyId,
      req.user.id,
      req.authSession.tokenVersion,
      req.body,
      scope(req),
    );
    res.clearCookie("token", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
    });
    res.json(result);
  }),
);

const pinAccess = catchAsync(async (req, res, next) => {
  await authorize(req.params.companyId, req.user.id, null, false, scope(req));
  next();
});
router.get(
  path + "/pin",
  pinAccess,
  catchAsync(async (req, res) => {
    res.json(await getTransactionPinStatus(req.user.id));
  }),
);
router.post(
  path + "/pin",
  transactionPinLimiter,
  pinAccess,
  catchAsync(async (req, res) => {
    const { currentPassword, transactionPin } = req.body;
    res.json(await setupTransactionPin({ userId: req.user.id, currentPassword, transactionPin }));
  }),
);
router.patch(
  path + "/pin",
  transactionPinLimiter,
  pinAccess,
  catchAsync(async (req, res) => {
    const { currentPassword, currentTransactionPin, newTransactionPin } = req.body;
    res.json(
      await changeTransactionPin({
        userId: req.user.id,
        currentPassword,
        currentTransactionPin,
        newTransactionPin,
      }),
    );
  }),
);

export default router;
