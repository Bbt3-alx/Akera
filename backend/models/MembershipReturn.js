import { Schema, model } from "mongoose";

const schema = new Schema({
  membership: { type: Schema.Types.ObjectId, ref: "CompanyMembership", required: true },
  company: { type: Schema.Types.ObjectId, ref: "Company", required: true },
  user: { type: Schema.Types.ObjectId, ref: "User", required: true },
  departure: { type: String, required: true },
  role: { type: String, enum: ["employee", "partner"], required: true },
  status: { type: String, enum: ["pending", "approved", "refused", "cancelled"], required: true },
  createdAt: { type: Date, required: true },
  decidedAt: Date,
  decidedBy: { type: Schema.Types.ObjectId, ref: "User" },
});

schema.index({ membership: 1, createdAt: -1, _id: -1 });
schema.index({ membership: 1 }, { unique: true, partialFilterExpression: { status: "pending" } });

export default model("MembershipReturn", schema);
