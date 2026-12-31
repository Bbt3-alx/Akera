import { Schema, model } from "mongoose";
import {
  ALLOWED_COMPANY_BUSINESS_TYPES,
  ALLOWED_COMPANY_MODULES,
  COMPANY_BUSINESS_TYPES,
  DEFAULT_TRANSFER_WORKFLOWS,
  ALLOWED_TRANSFER_WORKFLOWS,
  deriveEnabledModulesFromBusinessType,
} from "../constants/companyModules.js";

// Company Schema
const companySchema = new Schema(
  {
    name: { type: String, required: true },
    address: { type: String, required: true },
    contact: { type: String, required: true },
    code: { type: String, required: true, unique: true, index: true },
    balance: { type: Number, default: 0 },
    usdBalance: { type: Number, default: 0 }, // Balance in USD after selling gold.
    totalWeightExpedited: { type: Number, default: 0 }, // Total weight expedited by the company for sell.
    remainWeight: { type: Number, default: 0 }, // Remain weight to be sold
    manager: { type: Schema.Types.ObjectId, ref: "User", required: true }, // Associated manager
    partners: [{ type: Schema.Types.ObjectId, ref: "Partner", required: true }], // Associated partners
    transactions: [{ type: Schema.Types.ObjectId, ref: "Transaction" }],
    operations: [{ type: Schema.Types.ObjectId, ref: "BuyOperation" }],
    baseCurrency: { type: String, enum: ["FCFA", "GNF"], required: true },
    businessType: {
      type: String,
      enum: ALLOWED_COMPANY_BUSINESS_TYPES,
      default: COMPANY_BUSINESS_TYPES.TRANSFER,
      required: true,
    },
    transferWorkflows: {
      type: [String],
      enum: ALLOWED_TRANSFER_WORKFLOWS,
      default: () => [...DEFAULT_TRANSFER_WORKFLOWS],
    },
    enabledModules: {
      type: [String],
      enum: ALLOWED_COMPANY_MODULES,
      default() {
        return deriveEnabledModulesFromBusinessType(
          this.businessType,
          this.transferWorkflows,
        );
      },
    },
    status: {
      type: String,
      enum: ["active", "inactive", "closed"],
      default: "active",
    },
    operationRevision: { type: Number, default: 0 },
    correspondentWorkspace: Boolean,
    // Private to the Correspondants manager UI, separate from receipt branding.
    workspaceLogo: {
      type: new Schema({
        revision: { type: Number, min: 0, required: true },
        logo: { type: String, maxlength: 9216 },
      }, { _id: false }),
      select: false,
    },
    profileVersion: { type: Number, default: 0 },
    freeze: {
      type: new Schema({
        frozenAt: { type: Date, required: true },
        deadline: { type: Date, required: true },
        generation: { type: String, required: true },
        actor: { type: Schema.Types.ObjectId, ref: "User", required: true },
        reason: { type: String, enum: ["last_manager_left"], required: true },
        commandId: { type: String, required: true },
      }, { _id: false }),
      default: undefined,
    },
    deletedAt: { type: Date, default: null },
    deletedBy: { type: Schema.Types.ObjectId, ref: "User" },
    usdCustomers: [{ type: Schema.Types.ObjectId, ref: "UsdCustomer" }],
  },
  { timestamps: true },
);
companySchema.index({ status: 1, "freeze.reason": 1, "freeze.deadline": 1 });
companySchema.index({ name: 1, deletedAt: 1 });
companySchema.index({ contact: 1, deletedAt: 1 });

const Company = model("Company", companySchema);

export default Company;
