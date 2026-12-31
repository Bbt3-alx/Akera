import { body, query, param } from "express-validator";

export const customerSanitization = [
  body("email").normalizeEmail(),
  body("phone").trim().escape(),
  param("id").trim().escape(),
];

export const escapeAngles = (value) => value.replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const xssProtection = (req, res, next) => {
  // Compare the two exact inputs before applying the same encoding as login.
  const changingPassword = req.method === "POST" &&
    /^\/api\/v1\/manager\/[^/]+\/profile\/password\/?$/i.test(req.path);
  const sanitize = (obj) => {
    for (const key in obj) {
      if (changingPassword && obj === req.body && (key === "newPassword" || key === "confirmPassword")) continue;
      if (typeof obj[key] === "string") {
        obj[key] = escapeAngles(obj[key]);
      }
    }
  };

  sanitize(req.body);
  sanitize(req.query);
  sanitize(req.params);
  next();
};
