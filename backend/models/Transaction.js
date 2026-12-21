import { Schema, model } from "mongoose";

//Transaction Schema
const transactionSchema = new Schema(
  {
    transactionCode: {
      type: String,
      unique: true,
      required: true,
      index: true,
    },

    membership: {
      type: Schema.Types.ObjectId,
      ref: "CompanyMembership",
      required: true,
      index: true,
    },

    company: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
      index: true,
    },

    inputAmount: {
      type: Number,
      required: true,
    },

    inputCurrency: {
      type: String,
      enum: ["FCFA", "GNF"],
      required: true,
    },

    partnerAmount: {
      type: Number,
      required: true,
    },

    partnerCurrency: {
      type: String,
      enum: ["FCFA", "GNF"],
      required: true,
    },

    companyAmount: {
      type: Number,
      required: true,
    },

    companyCurrency: {
      type: String,
      enum: ["FCFA", "GNF"],
      required: true,
    },

    exchangeRate: {
      type: Number,
    },

    // Only new cross-currency linked deposits carry this approval snapshot.
    approvedRateAt: { type: Date, immutable: true },

    sourceType: {
      type: String,
      enum: ["partner_balance", "correspondent_collection"],
      default: "partner_balance",
      index: true,
    },

    date: { type: Date, default: Date.now, index: true },

    beneficiaryName: {
      type: String,
      required: true,
      trim: true,
      maxLength: [100, "Beneficiary name too long"],
    },

    description: {
      type: String,
      trim: true,
      maxLength: [255, "Description too long"],
    },

    status: {
      type: String,
      enum: [
        "pending",
        "processing",
        "completed",
        "canceling",
        "canceled",
        "reversing",
        "reversed",
        "archived",
        
      ],
      default: "pending",
      index: true,
    },

    idempotencyHash: {
      type: String,
      immutable: true,
    },

    idempotencyKey: {
      type: String,
      required: true,
      index: true,
    },

    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    processedBy: { type: Schema.Types.ObjectId, ref: "User" },
    processedAt: { type: Date },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    
    canceledAt: { type: Date, default: null, index: true },
    cancelReason: String,
    canceledBy: { type: Schema.Types.ObjectId, ref: "User" },
    
    reversedAt: Date,
    reversedBy: { type: Schema.Types.ObjectId, ref: "User" },
    reversedReason: String,

    archived: { type: Boolean, default: false },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  },
);

// Compound indexes
transactionSchema.index({ company: 1, createdAt: -1, _id: -1 });
transactionSchema.index({ company: 1, status: 1, createdAt: -1, _id: -1 });
transactionSchema.index(
  { idempotencyKey: 1, company: 1, createdBy: 1, membership: 1 },
  { unique: true },
);

const Transaction = model("Transaction", transactionSchema);
export default Transaction;
