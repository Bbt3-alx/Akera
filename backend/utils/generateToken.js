import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";

export function generateAccessToken(user) {
  const seconds = Number(process.env.AKERA_TEST_SESSION_SECONDS);
  const shortTest = process.env.NODE_ENV === "test" &&
    Number.isInteger(seconds) && seconds > 0 && seconds <= 900;
  return jwt.sign(
    { sub: user._id, tokenVersion: user.tokenVersion },
    process.env.JWT_SECRET,
    { expiresIn: shortTest ? seconds : "15m", jwtid: randomUUID() },
  );
}
