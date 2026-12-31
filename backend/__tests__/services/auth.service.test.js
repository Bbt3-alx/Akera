import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { afterEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("../../mail/mails.js", () => ({
  sendResetPasswordEmail: jest.fn(),
  sendResetSuccessEmail: jest.fn(),
  sendVerificationEmail: jest.fn(),
  sendWelcomeEmail: jest.fn(),
}));

import { sendResetPasswordEmail, sendVerificationEmail } from "../../mail/mails.js";
import User from "../../models/User.js";
import {
  forgotPassword,
  loginUser,
  resendVerificationEmail,
  signupUser,
} from "../../services/auth.service.js";

const VERIFICATION_TOKEN_TTL_MS = 15 * 60 * 1000;

describe("auth service email verification", () => {
  afterEach(() => {
    jest.restoreAllMocks();
    sendVerificationEmail.mockReset();
  });

  it("sends one verification email on signup outside production", async () => {
    process.env.NODE_ENV = "test";
    jest.spyOn(User, "findOne").mockReturnValue(createLeanQuery(null));
    jest.spyOn(User, "create").mockImplementation(async (data) => ({
      _id: new mongoose.Types.ObjectId(),
      isVerified: false,
      ...data,
    }));

    await signupUser(createSignupPayload());

    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmail).toHaveBeenCalledWith(
      "awa@example.com",
      expect.stringMatching(/^\d{6}$/),
    );
  });

  it("creates a signup user with verification token and expiry", async () => {
    const now = new Date("2026-06-14T10:00:00.000Z").getTime();
    jest.spyOn(Date, "now").mockReturnValue(now);
    jest.spyOn(User, "findOne").mockReturnValue(createLeanQuery(null));
    const createUser = jest
      .spyOn(User, "create")
      .mockImplementation(async (data) => ({
        _id: new mongoose.Types.ObjectId(),
        isVerified: false,
        ...data,
      }));

    await signupUser(createSignupPayload());

    expect(createUser).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "awa@example.com",
        verificationToken: expect.stringMatching(/^\d{6}$/),
        verificationTokenExpiresAt: now + VERIFICATION_TOKEN_TTL_MS,
      }),
    );
  });

  it("rejects registration passwords shorter than eight characters", async () => {
    await expect(
      signupUser({
        ...createSignupPayload(),
        password: "short7",
      }),
    ).rejects.toMatchObject({
      statusCode: 422,
      errorCode: "VALIDATION_ERROR",
    });
  });

  it("resend still sends a verification email", async () => {
    const now = new Date("2026-06-14T10:00:00.000Z").getTime();
    jest.spyOn(Date, "now").mockReturnValue(now);
    const user = {
      email: "awa@example.com",
      isVerified: false,
      save: jest.fn().mockResolvedValue(undefined),
    };
    jest.spyOn(User, "findOne").mockResolvedValue(user);

    await resendVerificationEmail({ email: "Awa@Example.com" });

    expect(user.verificationToken).toEqual(expect.stringMatching(/^\d{6}$/));
    expect(user.verificationTokenExpiresAt).toBe(
      now + VERIFICATION_TOKEN_TTL_MS,
    );
    expect(user.save).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(sendVerificationEmail).toHaveBeenCalledWith(
      "awa@example.com",
      user.verificationToken,
    );
  });

  it("rejects login before verification", async () => {
    const password = "secret123";
    const passwordHash = await bcrypt.hash(password, 10);
    jest.spyOn(User, "findOne").mockResolvedValue({
      _id: new mongoose.Types.ObjectId(),
      email: "awa@example.com",
      password: passwordHash,
      isVerified: false,
    });

    await expect(
      loginUser({ email: "awa@example.com", password }),
    ).rejects.toMatchObject({
      statusCode: 403,
      errorCode: "EMAIL_NOT_VERIFIED",
    });
  });
});

describe("forgotPassword and email changes", () => {
  const email = "awa@example.test";
  const account = { _id: new mongoose.Types.ObjectId() };
  const previousClientUrl = process.env.CLIENT_URL;

  afterEach(() => {
    if (previousClientUrl === undefined) delete process.env.CLIENT_URL;
    else process.env.CLIENT_URL = previousClientUrl;
    jest.restoreAllMocks();
    sendResetPasswordEmail.mockReset();
  });

  it("matches the normalized address at write time and sends only the stored link", async () => {
    const now = Date.now();
    jest.spyOn(Date, "now").mockReturnValue(now);
    process.env.CLIENT_URL = "https://akera.example.test";
    const issue = jest.spyOn(User, "findOneAndUpdate").mockReturnValue(createLeanQuery(account));
    const cleanup = jest.spyOn(User, "updateOne").mockResolvedValue({ modifiedCount: 1 });

    const reply = await forgotPassword({ email: "  Awa@Example.Test " });

    expect(issue).toHaveBeenCalledTimes(1);
    expect(issue).toHaveBeenCalledWith(
      { email },
      { $set: { resetPasswordToken: expect.stringMatching(/^[a-f0-9]{40}$/), resetPasswordExpiresAt: now + 3600000 } },
      { projection: { _id: 1 } },
    );
    const token = issue.mock.calls[0][1].$set.resetPasswordToken;
    expect(sendResetPasswordEmail).toHaveBeenCalledTimes(1);
    expect(sendResetPasswordEmail).toHaveBeenCalledWith(email, `https://akera.example.test/reset-password/${token}`);
    expect(cleanup).not.toHaveBeenCalled();

    // A simultaneous change removed the old address before the second write.
    issue.mockReturnValue(createLeanQuery(null));
    await expect(forgotPassword({ email })).resolves.toEqual(reply);
    expect(sendResetPasswordEmail).toHaveBeenCalledTimes(1);
  });

  it("does not write or send for invalid addresses", async () => {
    const issue = jest.spyOn(User, "findOneAndUpdate").mockReturnValue(createLeanQuery(null));
    await expect(forgotPassword({ email: "missing-domain@" })).rejects.toMatchObject({ statusCode: 422 });
    expect(issue).not.toHaveBeenCalled();
    expect(sendResetPasswordEmail).not.toHaveBeenCalled();
  });

  it.each([false, true])("revokes only the undelivered token (newer request: %s)", async (resend) => {
    const issue = jest.spyOn(User, "findOneAndUpdate").mockReturnValue(createLeanQuery(account));
    const cleanup = jest.spyOn(User, "updateOne").mockResolvedValue({ modifiedCount: resend ? 0 : 1 });
    const deliveryError = new Error("Delivery failed");
    sendResetPasswordEmail.mockImplementationOnce(async () => {
      if (resend) await forgotPassword({ email });
      throw deliveryError;
    });

    await expect(forgotPassword({ email })).rejects.toBe(deliveryError);
    const first = issue.mock.calls[0][1].$set.resetPasswordToken;
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(cleanup).toHaveBeenCalledWith(
      { _id: account._id, email, resetPasswordToken: first },
      { $unset: { resetPasswordToken: 1, resetPasswordExpiresAt: 1 } },
    );
    if (resend) expect(issue.mock.calls[1][1].$set.resetPasswordToken).not.toBe(first);
  });
});

function createSignupPayload() {
  return {
    email: "Awa@Example.com",
    firstName: "Awa",
    lastName: "Diallo",
    password: "secret123",
  };
}

function createLeanQuery(result) {
  return {
    lean: jest.fn().mockResolvedValue(result),
  };
}
