import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, jest } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import request from "supertest";
import { errorHandler } from "../../middlewares/errorHandler.js";
import CompanyMembership from "../../models/CompanyMembership.js";
import RevokedSession from "../../models/RevokedSession.js";
import Receipt from "../../models/Receipt.js";
import Transaction from "../../models/Transaction.js";
import User from "../../models/User.js";
import transactionRoutes from "../../routes/transactionRoute.js";

const app = express();
app.use("/api/v1/transactions", transactionRoutes);
app.use(errorHandler);

const company = new Types.ObjectId();
const owner = new Types.ObjectId();
const otherUser = new Types.ObjectId();
const transaction = { _id: new Types.ObjectId(), company, createdBy: owner, transactionCode: "TX-A" };
const receipt = {
  _id: new Types.ObjectId(), company, transaction: transaction._id,
  snapshot: { transactionCode: "TX-A" },
};
const url = "/api/v1/transactions/receipt/" + receipt._id;
const notFound = { success: false, message: "Not found" };
const pdf = Buffer.from("%PDF-1.4\n%%EOF\n");
let directory;

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), "akera-receipt-"));
  receipt.pdfPath = join(directory, "receipt.pdf");
  writeFileSync(receipt.pdfPath, pdf);
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));
afterEach(() => jest.restoreAllMocks());

// Exercise the actual Mongoose filters and casts, replacing only the DB lookup.
function mockLookup(model, document) {
  return jest.spyOn(model.collection, "findOne").mockImplementation(async (filter) =>
    Object.entries(filter).every(([key, value]) => document[key]?.equals(value))
      ? { ...document }
      : null,
  );
}

beforeEach(() => {
  jest.replaceProperty(process, "env", { ...process.env, JWT_SECRET: randomUUID() });
  jest.spyOn(RevokedSession.collection, "findOne").mockResolvedValue(null);
  mockLookup(Receipt, receipt);
  mockLookup(Transaction, transaction);
});

function download({ role = "partner", user = owner, tenant = company, path = url } = {}) {
  jest.spyOn(jwt, "verify").mockReturnValue({ sub: user.toString(), tokenVersion: 1 });
  jest.spyOn(User.collection, "findOne").mockResolvedValue({
    _id: user,
    tokenVersion: 1,
    isActive: true,
    isVerified: true,
  });
  jest.spyOn(CompanyMembership, "findOne").mockReturnValue({
    populate: () => ({
      lean: async () => ({ _id: new Types.ObjectId(), company: { _id: tenant }, role }),
    }),
  });
  return request(app)
    .get(path)
    .set("Authorization", "Bearer test")
    .set("x-company-id", tenant.toString());
}

it("denies a revoked session before looking up any receipt", async () => {
  RevokedSession.collection.findOne.mockResolvedValue({ _id: "revoked" });
  const response = await download().expect(401);
  expect(response.body.errorCode).toBe("TOKEN_REVOKED");
  expect(Receipt.collection.findOne).not.toHaveBeenCalled();
});

it("requires authentication before looking up a receipt", async () => {
  await request(app).get(url).expect(401);
  expect(Receipt.collection.findOne).not.toHaveBeenCalled();
});

it.each([
  ["partner", owner],
  ["employee", otherUser],
  ["manager", otherUser],
])("serves the PDF to a permitted %s", async (role, user) => {
  const response = await download({ role, user })
    .expect(200)
    .expect("Content-Type", /application\/pdf/)
    .expect("Cache-Control", "private, no-store")
    .expect("Content-Disposition", /attachment/);
  expect(response.body).toEqual(pdf);
});

it("serves the stored bytes only after the transaction access check", async () => {
  Receipt.collection.findOne.mockResolvedValue({
    _id: receipt._id, company, transaction: transaction._id, receiptNumber: "R-1", pdfData: pdf,
  });
  await download({ user: otherUser }).expect(404, notFound);
  expect(Receipt.collection.findOne).toHaveBeenCalledTimes(1);
  const response = await download()
    .expect(200)
    .expect("Content-Type", /application\/pdf/)
    .expect("Content-Disposition", /attachment/)
    .expect("Cache-Control", "private, no-store");
  expect(response.body).toEqual(pdf);
});

it("hides another partner's receipt in the same company", async () => {
  await download({ user: otherUser }).expect(404, notFound);
  await download({ user: otherUser }).query({ transactionCode: "TX-B" }).expect(404, notFound);
});

it("checks the selected transaction before sending even a file-based receipt", async () => {
  const result = await download().query({ transactionCode: "TX-A" }).expect(200);
  expect(result.body).toEqual(pdf);
  for (const transactionCode of ["TX-B", "", ["TX-A", "TX-B"]]) {
    const mismatch = await download().query({ transactionCode }).expect(409);
    expect(mismatch.body.errorCode).toBe("RECEIPT_TRANSACTION_MISMATCH");
    expect(mismatch.headers["content-disposition"]).toBeUndefined();
  }
});

it("hides receipts from a manager of another company", async () => {
  await download({ role: "manager", tenant: new Types.ObjectId() }).expect(404, notFound);
  expect(Transaction.collection.findOne).not.toHaveBeenCalled();
});

it("hides a receipt if the linked transaction belongs to another company", async () => {
  Transaction.collection.findOne.mockRestore();
  mockLookup(Transaction, { ...transaction, company: new Types.ObjectId() });
  await download({ role: "manager" }).expect(404, notFound);
});

it("hides a receipt if the linked transaction no longer exists", async () => {
  Transaction.collection.findOne.mockResolvedValue(null);
  await download({ role: "manager" }).expect(404, notFound);
});

it("requires the exact transaction referenced by the receipt", async () => {
  Receipt.collection.findOne.mockResolvedValue({
    ...receipt,
    transaction: new Types.ObjectId(),
  });
  await download({ role: "manager" }).expect(404, notFound);
});

it("rejects a missing transaction reference without a broad lookup", async () => {
  Receipt.collection.findOne.mockResolvedValue({ pdfPath: receipt.pdfPath });
  await download().expect(404, notFound);
  expect(Transaction.collection.findOne).not.toHaveBeenCalled();
});

it("denies an unrecognized membership role", async () => {
  await download({ role: "unknown" }).expect(404, notFound);
});

it("rejects malformed receipt IDs before querying the database", async () => {
  await download({ path: "/api/v1/transactions/receipt/invalid" }).expect(404, notFound);
  expect(Receipt.collection.findOne).not.toHaveBeenCalled();
});
