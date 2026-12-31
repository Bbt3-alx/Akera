import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import jwt from "jsonwebtoken";
import routes from "../../manager/routes.js";
import { blankState } from "../../manager/core.js";
import { Book } from "../../manager/models.js";
import { errorHandler } from "../../middlewares/errorHandler.js";
import Company from "../../models/Company.js";
import Invitation from "../../models/CompanyInvitation.js";
import Membership from "../../models/CompanyMembership.js";
import MembershipReturn from "../../models/MembershipReturn.js";
import User from "../../models/User.js";
import { isSessionRevoked } from "../../services/session.service.js";
import { runTransaction } from "../../utils/dbTransaction.js";

// Use the GET middleware and workspace projection, without sockets or a database.
jest.mock("../../manager/opening.js", () => ({}));
jest.mock("../../manager/paymentsReceipt.js", () => ({}));
jest.mock("../../services/security.service.js", () => ({}));
jest.mock("../../services/session.service.js", () => ({
  sessionIdentity: () => ({}),
  isSessionRevoked: jest.fn(),
}));
jest.mock("../../utils/dbTransaction.js", () => ({ runTransaction: jest.fn() }));

const A = "a".repeat(24);
const B = "b".repeat(24);
const user = "c".repeat(24);
const other = "d".repeat(24);
const secret = "workspace-fixture-only";
let grants, companies;

function read(company, selected = company) {
  const token = jwt.sign({ sub: user, tokenVersion: 1 }, secret, { expiresIn: "1m" });
  const headers = { authorization: "Bearer " + token, "x-company-id": selected };
  const req = { method: "GET", url: "/" + company, headers, get: (key) => headers[key] };
  return new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      set: jest.fn(),
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
      },
    };
    routes.handle(req, res, (err) => {
      if (!err) return reject(new Error("Unmatched workspace route"));
      errorHandler(err, req, res);
    });
  });
}

function rows(value) {
  return {
    select: jest.fn().mockReturnThis(),
    session: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    lean: async () => value,
  };
}

beforeEach(() => {
  jest.replaceProperty(process, "env", { ...process.env, JWT_SECRET: secret });
  isSessionRevoked.mockResolvedValue(false);
  runTransaction.mockImplementation((work) => work({}));
  grants = [
    { _id: "member-a", id: "member-a", user, company: A, status: "active", role: "manager" },
    { _id: "member-b", id: "member-b", user: other, company: B, status: "active", role: "manager" },
  ];
  companies = [A, B].map((_id) => ({
    _id,
    name: "Company " + _id,
    status: "active",
    businessType: "transfer",
    transferWorkflows: ["correspondent_collection"],
    enabledModules: ["correspondent_collections"],
  }));
  const findCompany = (id) => companies.find((c) => c._id === id);
  jest.spyOn(User, "findById").mockReturnValue(rows({ isVerified: true, tokenVersion: 1 }));
  jest.spyOn(Company, "findById").mockImplementation((id) => ({
    session: async () => findCompany(id),
  }));
  jest.spyOn(Membership, "findOne").mockImplementation((filter) => {
    const grant = grants.find((g) => Object.entries(filter).every(([key, v]) => g[key] === v));
    return {
      populate: () => rows(grant && { ...grant, company: findCompany(grant.company) }),
      session: async () => grant,
    };
  });
  jest.spyOn(Membership, "find").mockImplementation(({ company }) =>
    rows(
      grants
        .filter((g) => g.company === company)
        .map((g) => ({ ...g, user: { _id: g.user, email: g.user + "@example.test" } })),
    ),
  );
  jest.spyOn(Invitation, "find").mockReturnValue(rows([]));
  jest.spyOn(MembershipReturn, "find").mockReturnValue(rows([]));
  jest.spyOn(Book, "findOne").mockImplementation(({ company }) =>
    rows({
      data: {
        ...blankState(),
        companyId: company,
        private: { retired: ["retired"] },
        transfers: [
          { ref: company + "-pending", status: "pending", code: "private-code" },
          { ref: company + "-paid", status: "paid", shareable: true, code: "old-code" },
        ],
      },
    }),
  );
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

it("reads only the selected book and excludes private and retired codes", async () => {
  grants[1].user = user;
  for (const scope of [A, B]) {
    const { status, body } = await read(scope);
    expect(status).toBe(200);
    expect(body.companyId).toBe(scope);
    expect(body.transfers).toEqual([
      { ref: scope + "-pending", status: "pending" },
      { ref: scope + "-paid", status: "paid", shareable: true },
    ]);
    expect(body).not.toHaveProperty("private");
    expect(Book.findOne).toHaveBeenLastCalledWith({ company: scope });
    expect(Membership.find).toHaveBeenLastCalledWith({ company: scope });
    expect(Invitation.find).toHaveBeenLastCalledWith(expect.objectContaining({ company: scope }));
    expect(MembershipReturn.find).toHaveBeenLastCalledWith(expect.objectContaining({ company: scope }));
  }
});

it("rejects a path/header mismatch before resolving membership", async () => {
  expect((await read(B, A)).status).toBe(403);
  expect(Membership.findOne).not.toHaveBeenCalled();
  expect(Book.findOne).not.toHaveBeenCalled();
});

it("does not distinguish another company's book from an unknown company", async () => {
  const forbidden = await read(B);
  expect(forbidden.status).toBe(403);
  expect(forbidden).toEqual(await read("e".repeat(24)));
  expect(Book.findOne).not.toHaveBeenCalled();
});

it.each(["employee", "partner"])("does not reuse manager access from A for role %s in B", async (role) => {
  grants[1].user = user;
  grants[1].role = role;
  expect((await read(A)).body.companyId).toBe(A);
  expect(await read(B)).toEqual({
    status: 200,
    body: {
      revision: 0,
      memberId: "member-b",
      role: role === "partner" ? "correspondent" : role,
      permissions: [],
    },
  });
});

it("revokes a previously successful read when the session is revoked", async () => {
  expect((await read(A)).status).toBe(200);
  isSessionRevoked.mockResolvedValue(true);
  expect((await read(A)).status).toBe(401);
  expect(Book.findOne).toHaveBeenCalledTimes(1);
});

it("refuses an unverified account before company lookup", async () => {
  User.findById.mockReturnValue(rows({ isVerified: false, tokenVersion: 1 }));
  expect((await read(A)).status).toBe(403);
  expect(Membership.findOne).not.toHaveBeenCalled();
  expect(Book.findOne).not.toHaveBeenCalled();
});

it("does not hydrate a book if the company no longer enables this workflow", async () => {
  companies[0].enabledModules = [];
  expect((await read(A)).status).toBe(403);
  expect(Book.findOne).not.toHaveBeenCalled();
});

it.each(["revoked", "left", "suspended"])(
  "rechecks a membership that became %s during dispatch",
  async (status) => {
    runTransaction.mockImplementationOnce((work) => {
      grants[0].status = status;
      return work({});
    });
    const duringChange = await read(A);
    const nextRequest = await read(A);
    expect([duringChange.status, nextRequest.status]).toEqual([403, 403]);
    expect(runTransaction).toHaveBeenCalledTimes(1);
    expect(Book.findOne).not.toHaveBeenCalled();
  },
);

it("refuses a mismatched book before hydrating its team", async () => {
  Book.findOne.mockReturnValueOnce(rows({ data: { ...blankState(), companyId: B } }));
  expect((await read(A)).status).toBe(409);
  expect(Membership.find).not.toHaveBeenCalled();
});
