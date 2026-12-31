import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import Joi from "joi";
import User from "../models/User.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { authorize, owner } from "./profile.js";
import { check } from "./core.js";

const validity = 10 * 60 * 1000;
const cooldown = 60 * 1000;
const attempts = 5;
// Keep addresses compatible with the sign-in form as well as the mail provider.
const address = Joi.string().max(254).email({ allowUnicode: false, tlds: { allow: false } })
  .pattern(/^[a-z0-9_+.'-]*[a-z0-9_+-]@[a-z0-9.-]+\.[a-z]{2,}$/);
const invalid = () => new ApiError(400, "Code incorrect ou expiré.", "EMAIL_CODE_INVALID");
const unavailable = () => new ApiError(409, "Impossible d’utiliser cette adresse.", "EMAIL_UNAVAILABLE");

function fields(body, keys) {
  if (!body || Array.isArray(body) || Object.keys(body).length !== keys.length ||
      !keys.every((key) => Object.hasOwn(body, key) && typeof body[key] === "string" && body[key])) {
    throw new ApiError(422, "Vérifiez les informations saisies.", "VALIDATION_ERROR");
  }
}

function proof(userId, request, code) {
  return createHmac("sha256", process.env.JWT_SECRET)
    .update(JSON.stringify(["akera:email-change:v1", userId, request.companyId, request.sessionDigest,
      request.tokenVersion, request.sourceEmail, request.newEmail, request.challengeId, code]))
    .digest();
}

async function deliver(email, code) {
  if (process.env.EMAIL_DELIVERY_MODE === "console" && process.env.NODE_ENV !== "production") {
    console.log(`[DEV EMAIL] Verification code for ${email}: ${code}`);
    return "console";
  }
  const { mailtrapClient, sender } = await import("../mail/mailtrapConfig.js");
  await mailtrapClient.send({
    from: sender,
    to: [{ email }],
    subject: "Confirmez votre nouvelle adresse e-mail Akera",
    text: `Votre code pour changer l’adresse de connexion Akera est ${code}. Il expire dans 10 minutes. ` +
      "Ne partagez ce code avec personne. Si vous n’avez pas fait cette demande, ignorez ce message.",
    category: "Email change",
  });
  return "email";
}

export async function requestEmailChange(companyId, userId, auth, body, role = "manager") {
  fields(body, ["newEmail", "currentPassword"]);
  const newEmail = body.newEmail.trim().toLowerCase();
  if (address.validate(newEmail).error)
    throw new ApiError(422, "Adresse e-mail invalide.", "VALIDATION_ERROR");
  await authorize(companyId, userId, null, false, role);
  const filter = { ...owner(userId), tokenVersion: auth.tokenVersion };
  const user = await User.findOne(filter).select("email password").lean();
  check(user, "Accès refusé.", 403);
  if (!(await bcrypt.compare(body.currentPassword, user.password)))
    throw new ApiError(400, "Mot de passe actuel incorrect.", "CURRENT_PASSWORD_INVALID");
  if (newEmail === user.email)
    throw new ApiError(422, "Choisissez une autre adresse.", "EMAIL_UNCHANGED");

  const verificationCode = String(randomInt(0, 1000000)).padStart(6, "0");
  const requestedAt = new Date(Date.now());
  const request = {
    challengeId: randomUUID(), companyId, sessionDigest: auth.digest, tokenVersion: auth.tokenVersion,
    sourceEmail: user.email, newEmail, attempts: 0, requestedAt,
    expiresAt: new Date(requestedAt.getTime() + validity), delivered: false,
  };
  request.digest = proof(userId, request, verificationCode).toString("hex");
  const credential = { ...filter, email: user.email, password: user.password };
  await runTransaction(async (session) => {
    await authorize(companyId, userId, session, true, role);
    const saved = await User.updateOne({
      ...credential,
      $or: [
        { "emailChange.requestedAt": { $exists: false } },
        { "emailChange.requestedAt": { $lte: new Date(Date.now() - cooldown) } },
      ],
    }, { $set: { emailChange: request } }, { session });
    if (!saved.matchedCount) {
      check(await User.exists(credential).session(session), "Accès refusé.", 403);
      throw new ApiError(429, "Patientez une minute avant de demander un nouveau code.", "EMAIL_COOLDOWN");
    }
  });

  // Delivery must not be retried by MongoDB. A failed or superseded request cannot be used.
  const challenge = { ...credential, "emailChange.challengeId": request.challengeId };
  let delivery;
  try {
    delivery = await deliver(newEmail, verificationCode);
  } catch {
    await User.updateOne(challenge, { $unset: { emailChange: 1 } });
    throw new ApiError(503, "Envoi du code impossible. Réessayez.", "EMAIL_SEND_ERROR");
  }
  const sent = await User.updateOne(challenge, { $set: { "emailChange.delivered": true } });
  if (!sent.matchedCount) throw invalid();
  return { challengeId: request.challengeId, expiresAt: request.expiresAt.toISOString(), delivery };
}

export async function confirmEmailChange(companyId, userId, auth, body, role = "manager") {
  fields(body, ["challengeId", "verificationCode"]);
  if (!/^[0-9a-f-]{36}$/.test(body.challengeId) || !/^\d{6}$/.test(body.verificationCode)) throw invalid();
  const filter = {
    ...owner(userId), tokenVersion: auth.tokenVersion,
    "emailChange.challengeId": body.challengeId, "emailChange.companyId": companyId,
    "emailChange.sessionDigest": auth.digest, "emailChange.tokenVersion": auth.tokenVersion,
    "emailChange.delivered": true, "emailChange.attempts": { $lt: attempts },
  };
  let result;
  try {
    result = await runTransaction(async (session) => {
      await authorize(companyId, userId, session, true, role);
      const user = await User.findOne({ ...filter, "emailChange.expiresAt": { $gt: new Date(Date.now()) } })
        .select("email +emailChange").session(session).lean();
      const request = user?.emailChange;
      if (!request || user.email !== request.sourceEmail) throw invalid();
      const supplied = proof(userId, request, body.verificationCode);
      if (!timingSafeEqual(supplied, Buffer.from(request.digest, "hex"))) {
        // Return instead of throwing here so the failed attempt is committed.
        await User.updateOne(filter, { $inc: { "emailChange.attempts": 1 } }, { session });
        return "invalid";
      }
      // Only the verified recipient can receive a conflict. The unique index also covers races.
      if (await User.exists({ email: request.newEmail }).session(session)) {
        await User.updateOne(filter, { $unset: { emailChange: 1 } }, { session });
        return "taken";
      }
      const updated = await User.updateOne(
        { ...filter, email: request.sourceEmail, "emailChange.expiresAt": { $gt: new Date(Date.now()) } },
        {
          $set: { email: request.newEmail },
          $unset: {
            emailChange: 1, resetPasswordToken: 1, resetPasswordExpiresAt: 1,
            verificationToken: 1, verificationTokenExpiresAt: 1,
          },
          $inc: { tokenVersion: 1 },
        },
        { session, runValidators: true },
      );
      if (updated.modifiedCount !== 1) throw invalid();
      return "changed";
    });
  } catch (e) {
    if (e?.code !== 11000) throw e;
    await User.updateOne(filter, { $unset: { emailChange: 1 } });
    throw unavailable();
  }
  if (result === "invalid") throw invalid();
  if (result === "taken") throw unavailable();
  return { message: "Adresse e-mail modifiée. Reconnectez-vous avec votre nouvelle adresse." };
}
