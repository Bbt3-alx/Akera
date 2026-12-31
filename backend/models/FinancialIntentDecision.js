import { model, Schema } from "mongoose";

// The scope-bound key is the primary key. No TTL: a late request must always
// encounter the original decision. The decision and its effect commit together.
const schema = new Schema({
  _id: String,
  state: { type: String, enum: ["closed", "recorded"], required: true },
  decidedAt: { type: Date, default: Date.now },
  closureId: Schema.Types.ObjectId,
}, { versionKey: false });

export default model("FinancialIntentDecision", schema);
