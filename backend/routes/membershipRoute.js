import express from "express";
import verifyToken from "../middlewares/verifyToken.js";
import { requireVerifiedUser } from "../middlewares/requireVerifiedUser.js";
import resolveCompanyContext from "../middlewares/resolveCompanyContext.js";
import { ApiError, catchAsync } from "../middlewares/errorHandler.js";
import {
  companyProfile, membershipDirectory, myMemberships,
} from "../services/membershipDirectory.service.js";
import { changeMembership, editProfile } from "../services/membershipAccess.service.js";

const router = express.Router();
const manager = [resolveCompanyContext, (req, res, next) =>
  req.context?.role === "manager" ? next() :
    next(new ApiError(403, "Accès réservé aux gestionnaires de cette entreprise.", "MANAGER_REQUIRED")),
];
const send = handler => catchAsync(async (req, res) => {
  res.json({ success: true, data: await handler(req) });
});

router.use(verifyToken, requireVerifiedUser);
router.get("/mine", send(req => myMemberships(req.user.id)));
router.get("/", manager, send(req => membershipDirectory(req.context.companyId)));
router.get("/company", manager, send(req => companyProfile(req.context.companyId)));
router.patch("/company", manager, send(req =>
  editProfile(req.context.companyId, req.user.id, req.body)));

for (const action of ["leave", "request-return", "cancel-return"]) {
  router.post("/mine/:id/" + action, send(req => changeMembership({
    action, id: req.params.id, userId: req.user.id, payload: req.body,
  })));
}

for (const action of ["suspend", "reactivate", "approve-return", "refuse-return"]) {
  router.post("/:id/" + action, manager, send(req => changeMembership({
    action, id: req.params.id, userId: req.user.id, companyId: req.context.companyId, payload: req.body,
  })));
}

export default router;
