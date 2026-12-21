import { Schema, model } from "mongoose";

const auditLogSchema = new Schema({
  action: {
    type: String,
    required: true,
    enum: [
      "MEMBERSHIP_SUSPEND",
      "MEMBERSHIP_REACTIVATE",
      "MEMBERSHIP_LEAVE",
      "MEMBERSHIP_REQUEST_RETURN",
      "MEMBERSHIP_CANCEL_RETURN",
      "MEMBERSHIP_APPROVE_RETURN",
      "MEMBERSHIP_REFUSE_RETURN",
      "COMPANY_PROFILE_UPDATE",
      "CREATE",
      "UPDATE",
      "CANCEL",
      "STATUS_CHANGE",
      "RESTORE",
      "TRANSACTION_CREATE",
      "TRANSACTION_PAY",
      "TRANSACTION_CANCEL",
      "TRANSACTION_REVERSE",
      "SECURITY_TRANSACTION_PIN_SETUP",
      "SECURITY_TRANSACTION_PIN_CHANGE",
      "COMPANY_CASH_DEPOSIT",
      "ACCOUNT_OPERATION_COLLECTION_DEPOSIT",
      "ACCOUNT_OPERATION_WITHDRAWAL_REQUEST",
      "ACCOUNT_OPERATION_CONFIRM",
      "ACCOUNT_OPERATION_REJECT",
      "CORRESPONDENT_COLLECTION_CREATE",
      "CORRESPONDENT_COLLECTION_CONFIRM",
      "CORRESPONDENT_COLLECTION_PAY",
      "CORRESPONDENT_COLLECTION_CANCEL",
      "CORRESPONDENT_DELIVERY_CREATE",
      "CORRESPONDENT_DELIVERY_CONFIRM",
      "CORRESPONDENT_DELIVERY_CANCEL",
      "CORRESPONDENT_MODIFICATION_REQUEST_CREATE",
      "CORRESPONDENT_MODIFICATION_REQUEST_APPROVE",
      "CORRESPONDENT_MODIFICATION_REQUEST_REJECT",
      "REMOTE_AGENT_PAYOUT_CREATE",
      "REMOTE_AGENT_AGENT_DEPOSIT",
      "REMOTE_AGENT_PAYOUT_PAY",
      "REMOTE_AGENT_PAYOUT_CANCEL",
      "REMOTE_AGENT_GROUP_CREATE",
      "REMOTE_AGENT_GROUP_UPDATE",
      "REMOTE_AGENT_GROUP_MEMBER_ADD",
      "REMOTE_AGENT_GROUP_MEMBER_UPDATE",
      "RECONCILIATION_SCAN",
      "RECONCILIATION_ISSUE_RESOLVE",
    ],
  },
  collectionName: { type: String, required: true },
  targetId: {
    type: Schema.Types.ObjectId,
    required() {
      return this.collectionName !== "Transaction" || !["attempt", "rejected", "unknown"].includes(this.outcome);
    },
  },
  outcome: { type: String, enum: ["attempt", "rejected", "unknown", "recorded", "replay"] },
  httpStatus: Number,
  ledgerEntryIds: { type: [{ type: Schema.Types.ObjectId, ref: "LedgerEntry" }], default: undefined },
  targetCode: { type: String },
  userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  details: { type: Schema.Types.Mixed },
  companyId: { type: Schema.Types.ObjectId, ref: "Company", required: true },
  changes: {
    type: Schema.Types.Mixed,
  },
  Timestamp: { type: Date, default: Date.now },
});

auditLogSchema.index(
  { companyId: 1, userId: 1, "details.commandId": 1 },
  { partialFilterExpression: { "details.signature": { $exists: true } } },
);
auditLogSchema.index({ companyId: 1, Timestamp: -1 });
auditLogSchema.index({ companyId: 1, action: 1, Timestamp: -1 });
auditLogSchema.index({ companyId: 1, collectionName: 1, Timestamp: -1 });
auditLogSchema.index({ companyId: 1, targetCode: 1 });

const AuditLog = model("AuditLog", auditLogSchema);
export default AuditLog;
