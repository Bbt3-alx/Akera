import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { randomBytes } from "node:crypto";
import jwt from "jsonwebtoken";
import request from "supertest";
import app from "../../index.js";
import RevokedSession from "../../models/RevokedSession.js";
import User from "../../models/User.js";

// Exercise the actual Express stack and short budgets. Mock the database,
// the unrelated Redis script loader and the socket address, never the limiter.
jest.mock("../../config/config.js", () => {
  const defaults = jest.requireActual("../../config/config.js");
  return {
    ...defaults,
    RATE_LIMIT_OPTIONS: { ...defaults.RATE_LIMIT_OPTIONS, max: 4 },
  };
});
jest.mock("../../config/redis.js", () => ({ sendCommand: async () => "test-script" }));
jest.mock("../../services/auth.service.js", () => ({
  getAuthenticatedUser: async (id) => ({ id }),
}));
let mockAddress = 0;
jest.mock("../../middlewares/activityLogger.js", () => ({
  activityLogger(req, res, next) {
    Object.defineProperty(req, "ip", { value: "127.0.0." + mockAddress });
    next();
  },
}));

const origin = "http://localhost:5173";
const me = "/api/v1/auth/me";
const transactions = "/api/v1/transactions";
const search = transactions + "/history/search";
const key = randomBytes(40).toString("hex");
const originalKey = process.env.JWT_SECRET;
const id = () => randomBytes(12).toString("hex");
function call(sub, method = "get", path = me, expiresIn = 300) {
  const test = request(app)[method](path).set("Origin", origin);
  if (!sub) return test;
  const token = jwt.sign({ sub, jti: id(), tokenVersion: 0 }, key, { expiresIn });
  return test.set("Authorization", "Bearer " + token);
}

beforeEach(() => {
  process.env.JWT_SECRET = key;
  mockAddress += 1;
  jest.spyOn(User, "findById").mockImplementation((sub) => ({
    select: () => ({
      lean: async () => ({ _id: sub, isVerified: true, isActive: true, tokenVersion: 0 }),
    }),
  }));
  jest.spyOn(RevokedSession, "exists").mockReturnValue({ read: async () => null });
});

afterEach(() => {
  jest.restoreAllMocks();
  if (originalKey === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalKey;
});

describe("request budgets", () => {
  it("exposes only Retry-After and does not charge CORS preflights", async () => {
    await call(null, "options").set("Access-Control-Request-Method", "GET").expect(204);
    const result = await call().expect(401);
    expect(result.headers["ratelimit-remaining"]).toBe("3");
    expect(result.headers["access-control-expose-headers"]).toBe("Retry-After");
    const denied = await call().set("Origin", "https://not-allowed.example.test").expect(401);
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("isolates readers behind one IP, not sessions, company headers or untrusted claims", async () => {
    const a = id(), b = id();
    for (let i = 0; i < 4; i += 1) await call(a).expect(200);
    const denied = await call(a, "get", me + "?userId=" + b)
      .set("x-user-id", b).set("x-company-id", id()).expect(429);
    expect(denied.body.errorCode).toBe("READ_RATE_LIMITED");
    expect(Number(denied.headers["retry-after"])).toBeGreaterThan(0);
    expect(denied.headers["access-control-expose-headers"]).toBe("Retry-After");
    const fresh = await call(b).expect(200);
    expect(fresh.headers["ratelimit-remaining"]).toBe("3");
    mockAddress += 1;
    await call(a).expect(429);
  });

  it("charges GET, HEAD and the exact POST history search as reads even on missing company", async () => {
    const a = id();
    await call(a).expect(200);
    await call(a, "head").expect(200);
    await call(a, "post", search).expect(400);
    await call(a, "post", search.toUpperCase() + "/?page=1").expect(400);
    const denied = await call(a).expect(429);
    expect(denied.body.errorCode).toBe("READ_RATE_LIMITED");
    await call(id(), "post", search).expect(400);
  });

  it("keeps unauthenticated, expired and revoked reads in the IP budget with login", async () => {
    const a = id();
    await call().expect(401);
    await call(a, "get", me, -60).expect(401);
    RevokedSession.exists.mockReturnValueOnce({ read: async () => ({}) });
    await call(a).expect(401);
    await call().set("x-user-id", a).expect(401);
    const denied = await call(null, "post", "/api/v1/auth/login").expect(429);
    expect(denied.body.errorCode).toBe("API_RATE_LIMITED");
    expect(Number(denied.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("does not spend the IP write budget on throttled reads or delegate lookalike POSTs", async () => {
    const a = id();
    for (let i = 0; i < 4; i += 1) await call(a).expect(200);
    await call(a).expect(429);
    for (const path of [search + "/extra", transactions, transactions, transactions]) {
      await call(a, "post", path).expect(400);
    }
    const denied = await call(id(), "post", transactions).expect(429);
    expect(denied.body.errorCode).toBe("API_RATE_LIMITED");
  });

  it("bounds all traffic before authentication, including multiple verified identities", async () => {
    for (const who of [id(), id(), id()]) {
      for (let i = 0; i < 4; i += 1) await call(who).expect(200);
    }
    const denied = await call(id()).expect(429);
    expect(denied.body.errorCode).toBe("GLOBAL_RATE_LIMITED");
    expect(Number(denied.headers["retry-after"])).toBeGreaterThan(0);
    expect(User.findById).toHaveBeenCalledTimes(12);
  });
});
