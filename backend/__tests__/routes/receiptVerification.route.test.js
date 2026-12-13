import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, jest } from "@jest/globals";
import express from "express";
import { Types } from "mongoose";
import request from "supertest";
import { errorHandler } from "../../middlewares/errorHandler.js";
import Receipt from "../../models/Receipt.js";
import Transaction from "../../models/Transaction.js";
import receiptRoutes from "../../routes/receiptRoute.js";

const app = express();
app.use("/api/v1/receipts", receiptRoutes);
app.use(errorHandler);

const token = "v2." + "a".repeat(64);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const snapshot = {
  transactionCode: "TX-00000012",
  beneficiaryName: "Test Beneficiary",
  companyAmount: 20000,
  companyCurrency: "FCFA",
  processedAt: new Date("2026-06-14T10:00:00.000Z"),
};
const legacy = {
  company: new Types.ObjectId(),
  transaction: new Types.ObjectId(),
  receiptNumber: "RCPT-000012",
  snapshot,
  signatureHash: digest(JSON.stringify(snapshot)),
};
const current = { ...legacy, verificationTokenHash: digest(token) };
const invalid = { success: false, valid: false };
const valid = { success: true, valid: true };

function verify(reference) {
  return request(app).get("/api/v1/receipts/verify/" + encodeURIComponent(reference));
}

beforeEach(() => {
  jest.spyOn(Receipt.collection, "findOne").mockResolvedValue(current);
  jest.spyOn(Transaction.collection, "findOne").mockResolvedValue({ _id: current.transaction });
});

afterEach(() => jest.restoreAllMocks());

it("checks the token digest and completed payment without returning private fields", async () => {
  await verify(token).expect("Cache-Control", /no-store/).expect(200, valid);
  expect(Receipt.collection.findOne.mock.calls[0][0]).toEqual({
    verificationTokenHash: digest(token),
  });
  expect(Transaction.collection.findOne.mock.calls[0][0]).toEqual({
    _id: current.transaction,
    company: current.company,
    transactionCode: snapshot.transactionCode,
    status: "completed",
  });
});

it.each(["RCPT-000012", "RCPT-A8F23C-000012"])(
  "keeps pre-token QR links working for %s with the same minimal response",
  async (receiptNumber) => {
    Receipt.collection.findOne.mockResolvedValue({ ...legacy, receiptNumber });
    await verify(receiptNumber).expect(200, valid);
    expect(Receipt.collection.findOne.mock.calls[0][0]).toEqual({
      receiptNumber,
      verificationTokenHash: { $exists: false },
    });
  },
);

it("excludes token-protected receipts from the number lookup", async () => {
  Receipt.collection.findOne.mockImplementation(async (filter) =>
    filter.verificationTokenHash?.$exists === false ? null : current,
  );
  await verify(current.receiptNumber).expect(404, invalid);
  expect(Transaction.collection.findOne).not.toHaveBeenCalled();
});

it("returns no data for unknown verification tokens", async () => {
  Receipt.collection.findOne.mockResolvedValue(null);
  await verify(token).expect("Cache-Control", /no-store/).expect(404, invalid);
  expect(Transaction.collection.findOne).not.toHaveBeenCalled();
});

it.each([
  { snapshot: { ...snapshot, companyAmount: 99999 } },
  { snapshot: null },
  { transaction: null },
  { company: null },
])("rejects inconsistent receipt data before checking the payment (%#)", async (fields) => {
  Receipt.collection.findOne.mockResolvedValue({ ...current, ...fields });
  await verify(token).expect(404, invalid);
  expect(Transaction.collection.findOne).not.toHaveBeenCalled();
});

it("does not confirm a missing, reversed or unrelated payment", async () => {
  Transaction.collection.findOne.mockResolvedValue(null);
  await verify(token).expect(404, invalid);
});

it("forwards lookup failures without returning private error details", async () => {
  Receipt.collection.findOne.mockRejectedValue(new Error("private database error"));
  const response = await verify(token).expect(500);
  expect(response.body.message).toBe("Internal server error");
  expect(response.text).not.toContain("private database error");
});
