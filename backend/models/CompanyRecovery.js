import { Schema, model } from "mongoose";

const requiredId = { type: Schema.Types.ObjectId, required: true };
const party = { ...requiredId, ref: "User" };
const generation = { type: String, required: true, immutable: true };
const context = {
  company: { ...requiredId, ref: "Company" },
  generation,
  requester: party,
  manager: party,
};

// Provisioned out of band. Neither grants nor mandates can be obtained by
// self-registration, a company role, or a company identifier.
const authoritySchema = new Schema({
  user: { ...party, unique: true },
  active: { type: Boolean, required: true, default: false },
  version: { type: Number, default: 0 },
});

const mandateSchema = new Schema({
  ...context,
  verifiedBy: party,
  verifiedAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
  version: { type: Number, default: 0 },
});
mandateSchema.index({ requester: 1, company: 1, generation: 1 });

const recoverySchema = new Schema({
  ...context,
  mandate: { ...requiredId, ref: "CompanyMandate" },
  status: { type: String, enum: ["pending", "approved", "rejected"], required: true },
  submittedAt: { type: Date, required: true },
  deadline: { type: Date, required: true },
  acceptedAt: Date,
  decidedAt: Date,
  decidedBy: party.type,
});
recoverySchema.index({ company: 1, generation: 1, status: 1 });
recoverySchema.index({ requester: 1, company: 1, generation: 1 }, {
  unique: true, partialFilterExpression: { status: "pending" },
});
recoverySchema.index({ manager: 1, status: 1 });
recoverySchema.index({ status: 1, submittedAt: 1 });

const commandSchema = new Schema({
  actor: party,
  commandId: { type: String, required: true },
  fingerprint: { type: String, required: true },
  request: { ...requiredId, ref: "CompanyRecovery" },
  status: { type: String, required: true },
});
commandSchema.index({ actor: 1, commandId: 1 }, { unique: true });

// Deliberate allowlist. Original company _id is the reconciliation key.
// No contact details, trade name, address, logo, module flags or login rights.
const archiveSchema = new Schema({
  _id: requiredId,
  generation,
  retiredAt: { type: Date, required: true },
  baseCurrency: { type: String, required: true },
  balance: Number,
  usdBalance: Number,
  totalWeightExpedited: Number,
  remainWeight: Number,
  receiptCounter: Number,
  receiptPrefix: String,
  partners: [Schema.Types.ObjectId],
  operations: [Schema.Types.ObjectId],
  transactions: [Schema.Types.ObjectId],
  usdCustomers: [Schema.Types.ObjectId],
});

export const RecoveryAuthority = model("RecoveryAuthority", authoritySchema);
export const CompanyMandate = model("CompanyMandate", mandateSchema);
export const CompanyRecovery = model("CompanyRecovery", recoverySchema);
export const RecoveryCommand = model("RecoveryCommand", commandSchema);
export const CompanyFinanceArchive = model("CompanyFinanceArchive", archiveSchema);
