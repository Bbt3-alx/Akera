import { afterEach, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import request from "supertest";
import { errorHandler } from "../../middlewares/errorHandler.js";
import verifyTransactionPin from "../../middlewares/verifyTransactionPin.js";
import User from "../../models/User.js";
import * as pinHash from "../../utils/hashPin.js";

function pinApp() {
  const app = express();
  app.use(express.json());
  app.post("/", (req, res, next) => {
    req.user = { id: "user-1" };
    next();
  }, verifyTransactionPin, (req, res) => res.sendStatus(204));
  app.use(errorHandler);
  return request(app).post("/");
}

describe("verifyTransactionPin middleware", () => {
  afterEach(() => jest.restoreAllMocks());

  it.each([undefined, {}])("rejects missing transactionPin in %j", async (body) => {
    const response = await pinApp().send(body).expect(401);
    expect(response.body.errorCode).toBe("TRANSACTION_PIN_REQUIRED");
  });

  it.each([123456, ["123456"], "12345", "ABCDEF"])("rejects malformed PIN %j before comparison", async (value) => {
    mockFindById({ transactionPinHash: "pin-hash" });
    const compare = jest.spyOn(pinHash, "comparePin").mockResolvedValue(true);
    const response = await pinApp().send({ transactionPin: value }).expect(401);
    expect(response.body.errorCode).toBe("INVALID_TRANSACTION_PIN");
    expect(compare).not.toHaveBeenCalled();
  });

  it("rejects requests when the user has no configured PIN", async () => {
    mockFindById({ transactionPinHash: undefined });
    const response = await pinApp().send({ transactionPin: "123456" }).expect(403);
    expect(response.body.errorCode).toBe("TRANSACTION_PIN_NOT_CONFIGURED");
  });

  it("rejects wrong transaction PIN values", async () => {
    mockFindById({ transactionPinHash: "pin-hash" });
    jest.spyOn(pinHash, "comparePin").mockResolvedValue(false);
    const response = await pinApp().send({ transactionPin: "123456" }).expect(401);
    expect(pinHash.comparePin).toHaveBeenCalledWith("123456", "pin-hash");
    expect(response.body.errorCode).toBe("INVALID_TRANSACTION_PIN");
  });
});

function mockFindById(user) {
  return jest.spyOn(User, "findById").mockReturnValue({
    select: jest.fn().mockResolvedValue(user),
  });
}
