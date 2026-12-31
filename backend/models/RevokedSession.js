import { model, Schema } from "mongoose";

// Only a digest of the verified bearer is retained. No fallback to an
// in-process list: all API instances must see the same logout decision.
const schema = new Schema({
  _id: String,
  expiresAt: { type: Date, expires: 0 },
}, { versionKey: false });

export default model("RevokedSession", schema);
