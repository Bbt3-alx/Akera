import bcrypt from "bcryptjs";
import { ApiError } from "../middlewares/errorHandler.js";
import { escapeAngles } from "../middlewares/security.js";
import User from "../models/User.js";
import Company from "../models/Company.js";
import Membership from "../models/CompanyMembership.js";
import { lockOperation } from "../utils/companyOperation.js";
import { runTransaction } from "../utils/dbTransaction.js";
import { check } from "./core.js";
import { requireLocalProfile } from "./localTeam.js";

const categories = ["transfers", "treasury", "team", "checks"];
const projection = "_id phone lastLogin managerProfile";
const fields = ["preferredName", "phone", "avatar", "theme", "notifications"];

// Exactly 48 × 48 RGB pixels. No image container, metadata or external URL.
const validPixels = (value) =>
  typeof value === "string" && value.length === 9216 && !/[^A-Za-z0-9+/]/.test(value);
const validRevision = (value) => Number.isSafeInteger(value) && value >= 0 && value < Number.MAX_SAFE_INTEGER;

function validateField(key, value) {
  if (key === "notifications") {
    check(
      value && typeof value === "object" && !Array.isArray(value) &&
        Object.keys(value).length === categories.length &&
        categories.every((k) => Object.hasOwn(value, k) && typeof value[k] === "boolean"),
      "Préférences de notification invalides.",
    );
    return value;
  }
  check(typeof value === "string", "Valeur de profil invalide.");
  if (key === "theme") {
    check(["light", "dark", "system"].includes(value), "Thème invalide.");
    return value;
  }
  if (value === "") return "";
  if (key === "preferredName") {
    const name = value.normalize("NFC").replace(/\p{Zs}+/gu, " ").replace(/^ | $/g, "");
    check(
      [...name].length <= 40 && /\p{L}/u.test(name) && !/[^\p{L}\p{M}\p{Nd}\p{Pd} '’.]/u.test(name),
      "Nom d’usage invalide.",
    );
    return name;
  }
  if (key === "phone") {
    const phone = value.replace(/[\p{Zs}()-]/gu, "");
    check(/^\+?\d{8,15}$/.test(phone), "Numéro de téléphone invalide.");
    return phone;
  }
  check(validPixels(value), "Photo de profil invalide.");
  return value;
}

function patchValues(body) {
  check(
    body && typeof body === "object" && !Array.isArray(body) &&
      Object.hasOwn(body, "revision") && validRevision(body.revision),
    "Version du profil invalide.",
  );
  const changes = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === "revision") continue;
    check(fields.includes(key), "Champ de profil non autorisé.");
    changes[key === "phone" ? "phone" : "managerProfile." + key] = validateField(key, value);
  }
  check(Object.keys(changes).length, "Aucune modification du profil.");
  return changes;
}

// The selected company authorizes access. The profile belongs only to the authenticated account.
export async function authorize(companyId, userId, session, writing, role = "manager") {
  const company = writing
    ? await lockOperation(companyId, session)
    : await Company.findById(companyId).session(session).lean();
  check(
    company?.status === "active" && !company.deletedAt && !company.freeze &&
      company.correspondentWorkspace === true && company.businessType === "transfer" &&
      company.transferWorkflows?.length === 1 && company.transferWorkflows[0] === "correspondent_collection" &&
      company.enabledModules?.includes("correspondent_collections"),
    "Accès refusé.",
    403,
  );
  if (role?.localMemberId) {
    return requireLocalProfile(companyId, userId, role.localMemberId, session);
  }
  const manager = await Membership.exists({
    company: companyId, user: userId, role, status: "active",
  }).session(session);
  check(manager, "Accès refusé.", 403);
}

function present(companyId, user) {
  const data = user.managerProfile ?? {};
  return {
    companyId,
    userId: String(user._id),
    revision: data.revision ?? 0,
    preferredName: data.preferredName ?? "",
    phone: user.phone ?? "",
    avatar: data.avatar ?? "",
    theme: data.theme ?? null,
    notifications: Object.fromEntries(categories.map((key) => [key, data.notifications?.[key] ?? true])),
    lastLogin: user.lastLogin?.toISOString() ?? null,
  };
}

export const owner = (userId) => ({ _id: userId, isActive: { $ne: false }, isVerified: true });

async function authorizeLogo(companyId, userId, session, writing) {
  await authorize(companyId, userId, session, writing);
  check(await User.exists(owner(userId)).session(session), "Accès refusé.", 403);
}

export function getCompanyLogo(companyId, userId) {
  return runTransaction(async (session) => {
    await authorizeLogo(companyId, userId, session, false);
    const company = await Company.findById(companyId).select("workspaceLogo").session(session).lean();
    check(company, "Accès refusé.", 403);
    const { revision = 0, logo = "" } = company.workspaceLogo ?? {};
    return { companyId, userId, revision, logo };
  });
}

export function updateCompanyLogo(companyId, userId, body) {
  check(
    body && typeof body === "object" && !Array.isArray(body) && Object.keys(body).length === 2 &&
      Object.hasOwn(body, "revision") && validRevision(body.revision) &&
      Object.hasOwn(body, "logo") && (body.logo === "" || validPixels(body.logo)),
    "Logo ou version invalide.",
  );
  const { revision, logo } = body;
  return runTransaction(async (session) => {
    await authorizeLogo(companyId, userId, session, true);
    const version = revision === 0 ? { $in: [null, 0] } : revision;
    // Retain a revision even after removal so a stale editor cannot restore the old logo.
    const result = await Company.updateOne(
      { _id: companyId, "workspaceLogo.revision": version },
      { $set: { workspaceLogo: { revision: revision + 1, logo } } },
      { session, runValidators: true },
    );
    check(result.matchedCount === 1, "Le logo a changé. Actualisez-le avant de réessayer.", 409);
    return { companyId, userId, revision: revision + 1, logo };
  });
}

export function getProfile(companyId, userId, role = "manager") {
  return runTransaction(async (session) => {
    await authorize(companyId, userId, session, false, role);
    const user = await User.findOne(owner(userId)).select(projection).session(session).lean();
    check(user, "Accès refusé.", 403);
    return present(companyId, user);
  });
}

export function updateProfile(companyId, userId, body, role = "manager") {
  const changes = patchValues(body);
  return runTransaction(async (session) => {
    await authorize(companyId, userId, session, true, role);
    // Existing users have no profile revision until their first edit.
    const version = body.revision === 0 ? { $in: [null, 0] } : body.revision;
    const user = await User.findOneAndUpdate(
      { ...owner(userId), "managerProfile.revision": version },
      { $set: changes, $inc: { "managerProfile.revision": 1 } },
      { session, returnDocument: "after", runValidators: true },
    ).select(projection).lean();
    check(user, "Le profil a changé. Actualisez-le avant de réessayer.", 409);
    return present(companyId, user);
  });
}

function validatePasswordChange(body) {
  const keys = ["currentPassword", "newPassword", "confirmPassword"];
  if (!body || Array.isArray(body) || Object.keys(body).length !== keys.length ||
      !keys.every((key) => Object.hasOwn(body, key) && typeof body[key] === "string" && body[key])) {
    throw new ApiError(422, "Renseignez les trois mots de passe.", "VALIDATION_ERROR");
  }
  const { newPassword, confirmPassword } = body;
  if (newPassword !== confirmPassword) {
    throw new ApiError(422, "Les deux mots de passe ne correspondent pas.", "PASSWORD_MISMATCH");
  }
  const encoded = escapeAngles(newPassword);
  if (!newPassword.trim() || [...newPassword].length < 8 || Buffer.byteLength(encoded) > 72) {
    throw new ApiError(422, "Utilisez au moins 8 caractères et au maximum 72 octets.", "VALIDATION_ERROR");
  }
  return encoded;
}

export async function changePassword(companyId, userId, tokenVersion, body, role = "manager") {
  const password = validatePasswordChange(body);
  await authorize(companyId, userId, null, false, role);
  const filter = { ...owner(userId), tokenVersion };
  const user = await User.findOne(filter).select("password").lean();
  check(user, "Accès refusé.", 403);
  if (!(await bcrypt.compare(body.currentPassword, user.password))) {
    throw new ApiError(400, "Mot de passe actuel incorrect.", "CURRENT_PASSWORD_INVALID");
  }
  if (await bcrypt.compare(password, user.password)) {
    throw new ApiError(422, "Choisissez un mot de passe différent du mot de passe actuel.", "PASSWORD_REUSED");
  }
  // Keep bcrypt outside the company lock. Recheck both access and the exact
  // credential read above on every transaction attempt, across all companies.
  const hash = await bcrypt.hash(password, 12);
  return runTransaction(async (session) => {
    await authorize(companyId, userId, session, true, role);
    const updated = await User.updateOne(
      { ...filter, password: user.password },
      {
        $set: { password: hash },
        $unset: { resetPasswordToken: 1, resetPasswordExpiresAt: 1, emailChange: 1 },
        $inc: { tokenVersion: 1 },
      },
      { session },
    );
    check(updated.modifiedCount === 1, "Le compte a changé. Reconnectez-vous.", 403);
    return { message: "Mot de passe modifié. Reconnectez-vous avec votre nouveau mot de passe." };
  });
}
