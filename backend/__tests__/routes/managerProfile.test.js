import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import routes from "../../manager/routes.js";
import { errorHandler } from "../../middlewares/errorHandler.js";
import Company from "../../models/Company.js";
import Membership from "../../models/CompanyMembership.js";
import User from "../../models/User.js";
import { isSessionRevoked } from "../../services/session.service.js";
import { runTransaction } from "../../utils/dbTransaction.js";

// Exercise the middleware, company lock, validation and response projection without network or database.
jest.mock("../../manager/opening.js", () => ({}));
jest.mock("../../manager/paymentsReceipt.js", () => ({}));
jest.mock("../../services/security.service.js", () => ({}));
jest.mock("../../services/session.service.js", () => ({
  sessionIdentity: () => ({}),
  isSessionRevoked: jest.fn(),
}));
jest.mock("../../utils/dbTransaction.js", () => ({ runTransaction: jest.fn() }));

const company = "a".repeat(24);
const second = "b".repeat(24);
const owner = "c".repeat(24);
const other = "d".repeat(24);
const secret = "profile-route-fixture";
const notifications = { transfers: true, treasury: true, team: true, checks: true };
const avatar = Buffer.alloc(48 * 48 * 3, 90).toString("base64");
const session = { inTransaction: () => true };
let accounts, companies, grants;

function request(body, { scope = company, selected = scope, user = owner, resource = "profile" } = {}) {
  const token = jwt.sign({ sub: user, tokenVersion: 1 }, secret, { expiresIn: "1m" });
  const headers = { authorization: "Bearer " + token, "x-company-id": selected };
  const req = {
    method: body === undefined ? "GET" : "PATCH",
    url: "/" + scope + "/" + resource,
    headers,
    get: (key) => headers[key],
    body,
  };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      set: jest.fn(),
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(data) {
        resolve({ status: this.statusCode, data });
      },
    };
    routes.handle(req, res, (err) => {
      if (!err) return reject(new Error("Unmatched profile route"));
      errorHandler(err, req, res);
    });
  });
}

function query(data) {
  return {
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    lean: async () => data,
  };
}

beforeEach(() => {
  jest.replaceProperty(process, "env", { ...process.env, JWT_SECRET: secret });
  isSessionRevoked.mockResolvedValue(false);
  runTransaction.mockImplementation((work) => work(session));
  accounts = Object.fromEntries([owner, other].map((_id) => [_id, {
    _id, tokenVersion: 1, isActive: true, isVerified: true, password: "test-only",
    email: _id + "@example.test", transactionPinHash: "test-only", verificationToken: "test-only",
  }]));
  companies = Object.fromEntries([company, second].map((_id) => [_id, {
    _id, status: "active", correspondentWorkspace: true, businessType: "transfer",
    enabledModules: ["correspondent_collections"], transferWorkflows: ["correspondent_collection"],
  }]));
  grants = [
    { _id: "a1", user: owner, company, role: "manager", status: "active" },
    { _id: "a2", user: other, company, role: "manager", status: "active" },
    { _id: "b1", user: owner, company: second, role: "manager", status: "active" },
  ];
  const membership = (filter) => grants.find((m) => Object.entries(filter).every(([k, v]) => m[k] === v));
  jest.spyOn(Company, "findById").mockImplementation((id) => query(companies[id]));
  jest.spyOn(Company, "findByIdAndUpdate").mockImplementation(async (id) => companies[id]);
  jest.spyOn(Membership, "findOne").mockImplementation((filter) => {
    const m = membership(filter);
    return { ...query(m), populate: () => query(m && { ...m, company: companies[m.company] }) };
  });
  jest.spyOn(Membership, "exists").mockImplementation((filter) => ({
    session: async () => membership(filter),
  }));
  jest.spyOn(User, "findById").mockImplementation((id) => query(accounts[id]));
  jest.spyOn(User, "findOne").mockImplementation(({ _id }) => query(accounts[_id]));
  jest.spyOn(User, "findOneAndUpdate").mockImplementation((filter, update) => {
    const user = accounts[filter._id];
    const expected = filter["managerProfile.revision"];
    const current = user.managerProfile?.revision ?? null;
    if (!(expected?.$in ? expected.$in.includes(current) : current === expected)) return query(null);
    user.managerProfile ??= {};
    for (const [key, value] of Object.entries(update.$set)) {
      if (key === "phone") user.phone = value;
      else user.managerProfile[key.slice("managerProfile.".length)] = value;
    }
    user.managerProfile.revision = (current ?? 0) + update.$inc["managerProfile.revision"];
    return query(user);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it("returns only private profile fields and defaults for an existing account", async () => {
  const lastLogin = "2026-12-22T10:23:44.000Z";
  Object.assign(accounts[owner], { phone: "12345678", lastLogin: new Date(lastLogin) });
  expect(await request()).toEqual({
    status: 200,
    data: {
      userId: owner, companyId: company, preferredName: "", avatar: "", theme: null, revision: 0,
      phone: "12345678", lastLogin, notifications,
    },
  });
  expect(User.schema.path("managerProfile").options.select).toBe(false);
  expect(User.findOne).toHaveBeenCalledWith({ _id: owner, isVerified: true, isActive: { $ne: false } });
  expect(Company.findByIdAndUpdate).not.toHaveBeenCalled();
});

it("normalizes and persists a complete edit, supports partial changes and removal", async () => {
  const input = {
    revision: 0, preferredName: "  E\u0301va   N’Diaye-2.  ", phone: "+223 (76) 123-456",
    theme: "system", avatar, notifications: { ...notifications, checks: false },
  };
  expect(Buffer.byteLength(JSON.stringify(input))).toBeLessThan(10240);
  const result = await request(input);
  expect(result).toEqual({
    status: 200,
    data: {
      ...input, revision: 1, preferredName: "Éva N’Diaye-2.", phone: "+22376123456",
      lastLogin: null, userId: owner, companyId: company,
    },
  });
  const [filter, changes, options] = User.findOneAndUpdate.mock.calls[0];
  expect(filter).toEqual({
    _id: owner, isVerified: true, isActive: { $ne: false }, "managerProfile.revision": { $in: [null, 0] },
  });
  expect(options).toMatchObject({ session, runValidators: true, returnDocument: "after" });
  expect(changes.$inc).toEqual({ "managerProfile.revision": 1 });
  expect((await request({ revision: 1, theme: "light" })).data).toEqual({
    ...result.data, theme: "light", revision: 2,
  });
  const clear = await request({ revision: 2, preferredName: "", phone: "", avatar: "" });
  expect(clear.data).toMatchObject({ revision: 3, avatar: "", phone: "", preferredName: "" });
  expect(await request()).toEqual(clear);
});

it("shares the profile across eligible companies only for its owner and rejects conflicting edits", async () => {
  const saved = await request({ revision: 0, preferredName: "Awa", theme: "dark" });
  expect((await request(undefined, { scope: second })).data).toEqual({ ...saved.data, companyId: second });
  expect((await request({ revision: 0, preferredName: "Binta" }, { scope: second })).status).toBe(409);
  expect(await request()).toEqual(saved);
  expect((await request(undefined, { user: other })).data).toMatchObject({
    userId: other, preferredName: "", revision: 0, theme: null,
  });
  expect((await request(undefined, { user: other, scope: second })).status).toBe(403);
  expect((await request({ revision: 0, phone: "12345678" }, { user: other, scope: second })).status).toBe(403);
  expect(User.findOneAndUpdate).toHaveBeenCalledTimes(2);
});

it.each([
  ["no changes", {}],
  ["missing revision", { revision: undefined, theme: "light" }],
  ["negative revision", { revision: -1, theme: "light" }],
  ["non-integer revision", { revision: 1.1, theme: "light" }],
  ["target user", { userId: other }],
  ["target company", { companyId: second }],
  ["identity", { firstName: "Alice" }],
  ["login", { email: "alice@example.test" }],
  ["PIN", { transactionPinHash: "x" }],
  ["role", { role: "manager" }],
  ["operator", { $set: { isVerified: true } }],
  ["empty name", { preferredName: "  " }],
  ["name without letter", { preferredName: "1234" }],
  ["long name", { preferredName: "é".repeat(41) }],
  ["format control", { preferredName: "A\u202eB" }],
  ["markup", { preferredName: "<a>" }],
  ["phone type", { phone: 12345678 }],
  ["short phone", { phone: "+1234567" }],
  ["long phone", { phone: "1".repeat(16) }],
  ["bad phone", { phone: "1+2345678" }],
  ["unknown theme", { theme: "high-contrast" }],
  ["external avatar", { avatar: "https://example.test/test.png" }],
  ["wrong size", { avatar: avatar.slice(1) }],
  ["invalid pixel data", { avatar: avatar.slice(1) + "=" }],
  ["partial preferences", { notifications: { checks: false } }],
  ["wrong preference", { notifications: { ...notifications, checks: "false" } }],
  ["extra preference", { notifications: { ...notifications, sms: true } }],
])("rejects %s before mutation", async (_, patch) => {
  expect((await request({ revision: 0, ...patch })).status).toBe(400);
  expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});

it.each([
  ["missing logo", { revision: 0 }],
  ["missing revision", { logo: "" }],
  ["negative revision", { revision: -1, logo: "" }],
  ["unsafe revision", { revision: Number.MAX_SAFE_INTEGER, logo: "" }],
  ["string revision", { revision: "0", logo: "" }],
  ["external URL", { revision: 0, logo: "https://example.test/logo.png" }],
  ["wrong size", { revision: 0, logo: avatar.slice(1) }],
  ["non-base64 data", { revision: 0, logo: avatar.slice(1) + "=" }],
  ["nested object", { revision: 0, logo: { url: "private" } }],
  ["extra company", { revision: 0, logo: "", companyId: second }],
  ["receipt branding", { revision: 0, logo: "", logoUrl: "private" }],
])("rejects a company logo with %s before the transaction", async (_, body) => {
  expect((await request(body, { resource: "company-logo" })).status).toBe(400);
  expect(runTransaction).not.toHaveBeenCalled();
});

it.each([
  ["employee", () => { grants[0].role = "employee"; }],
  ["partner", () => { grants[0].role = "partner"; }],
  ["suspended membership", () => { grants[0].status = "suspended"; }],
  ["unverified account", () => { accounts[owner].isVerified = false; }],
  ["inactive account", () => { accounts[owner].isActive = false; }],
  ["inactive company", () => { companies[company].status = "inactive"; }],
  ["frozen company", () => { companies[company].freeze = { reason: "test" }; }],
  ["legacy register", () => { companies[company].correspondentWorkspace = false; }],
  ["other activity", () => { companies[company].businessType = "gold_trading"; }],
  ["multiple workflows", () => { companies[company].transferWorkflows.push("remote_agent_payout"); }],
  ["disabled module", () => { companies[company].enabledModules = []; }],
])("rejects reads and writes for %s", async (_, change) => {
  change();
  expect((await request()).status).toBe(403);
  expect((await request({ revision: 0, theme: "dark" })).status).toBe(403);
  expect((await request(undefined, { resource: "company-logo" })).status).toBe(403);
  expect((await request({ revision: 0, logo: "" }, { resource: "company-logo" })).status).toBe(403);
  expect(User.findOne).not.toHaveBeenCalled();
  expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});

it("refuses a mismatched selection and a revoked token before company resolution", async () => {
  expect((await request(undefined, { selected: second })).status).toBe(403);
  isSessionRevoked.mockResolvedValue(true);
  expect((await request({ revision: 0, phone: "12345678" })).status).toBe(401);
  expect(Membership.findOne).not.toHaveBeenCalled();
});

it("revalidates membership inside the transaction and detects an intervening suspension", async () => {
  runTransaction.mockImplementationOnce((work) => {
    grants[0].status = "suspended";
    return work(session);
  });
  expect((await request()).status).toBe(403);
  grants[0].status = "active";
  runTransaction.mockImplementationOnce((work) => {
    grants[0].accessVersion = 2;
    return work(session);
  });
  expect((await request({ revision: 0, theme: "dark" })).status).toBe(403);
  expect(User.findOneAndUpdate).not.toHaveBeenCalled();
});
