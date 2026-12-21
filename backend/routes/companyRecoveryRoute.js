import express from "express";
import { catchAsync } from "../middlewares/errorHandler.js";
import { requireVerifiedUser } from "../middlewares/requireVerifiedUser.js";
import verifyToken from "../middlewares/verifyToken.js";
import { personalRecoveries, reviewRecoveries, runRecovery } from "../services/companyRecovery.service.js";

const router = express.Router();
router.use(verifyToken, requireVerifiedUser);
router.get("/mine", catchAsync(async (req, res) => {
  res.json({ success: true, data: await personalRecoveries(req.user.id) });
}));
router.get("/review", catchAsync(async (req, res) => {
  res.json({ success: true, data: await reviewRecoveries(req.user.id) });
}));
for (const action of ["submit", "accept", "decide"]) {
  router.post("/" + action, catchAsync(async (req, res) => {
    const data = await runRecovery(action, req.user.id, req.body ?? {});
    res.json({ success: true, data });
  }));
}

export default router;
