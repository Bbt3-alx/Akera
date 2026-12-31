import { Schema, model } from "mongoose";

const userSchema = new Schema(
  {
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    password: { type: String, required: true },
    phone: { type: String, required: false },
    emailChange: {
      type: new Schema(
        {
          challengeId: String,
          companyId: String,
          sessionDigest: String,
          tokenVersion: Number,
          sourceEmail: String,
          newEmail: String,
          digest: String,
          attempts: Number,
          requestedAt: Date,
          expiresAt: Date,
          delivered: Boolean,
        },
        { _id: false },
      ),
      select: false,
    },
    managerProfile: {
      type: new Schema(
        {
          revision: { type: Number, min: 0 },
          preferredName: String,
          avatar: String,
          theme: { type: String, enum: ["light", "dark", "system"] },
          notifications: {
            transfers: Boolean,
            treasury: Boolean,
            team: Boolean,
            checks: Boolean,
          },
        },
        { _id: false },
      ),
      select: false,
    },
    isActive: { type: Boolean, default: true },
    transactionPinHash: {type: String, select: false},
    lastLogin: { type: Date },
    isVerified: { type: Boolean, default: false },
    resetPasswordToken: String,
    resetPasswordExpiresAt: Date,
    verificationToken: String,
    verificationTokenExpiresAt: Date,
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true },
);

const User = model("User", userSchema);

export default User;
