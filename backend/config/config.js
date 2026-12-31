// config.js
const defaultAllowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "https://akera.onrender.com",
];

const envAllowedOrigins = process.env.ALLOWED_ORIGINS?.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowedOrigins = [
  ...new Set([
    ...defaultAllowedOrigins,
    ...(envAllowedOrigins?.length ? envAllowedOrigins : []),
  ]),
];

export const CORS_OPTIONS = {
  origin: allowedOrigins,
  credentials: true,
  exposedHeaders: ["Retry-After"],
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: [
    "Content-Type",
    "Authorization",
    "x-company-id",
    "idempotency-key",
  ],
};

export function rateLimitMessage(errorCode) {
  return {
    success: false,
    code: 429,
    errorCode,
    message: "Trop de requêtes. Réessayez plus tard.",
  };
}

export const RATE_LIMIT_OPTIONS = {
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitMessage("API_RATE_LIMITED"),
  // Reserve one slot before authentication. Only a read handed to the
  // verified-user limiter releases it. Writes and anonymous attempts count.
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.locals.verifiedRead === true,
};
