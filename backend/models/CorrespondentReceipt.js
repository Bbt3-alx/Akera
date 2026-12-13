import { model, Schema } from "mongoose";

// The collection ID is the primary key, including for simultaneous first editions.
const schema = new Schema({
  _id: { type: Schema.Types.ObjectId, ref: "CorrespondentCollection", required: true },
  company: { type: Schema.Types.ObjectId, ref: "Company", required: true },
  verificationTokenHash: { type: String, required: true, unique: true, select: false },
  snapshotHash: { type: String, required: true },
  pdfData: { type: Buffer, required: true, select: false },
}, { timestamps: true });

export default model("CorrespondentReceipt", schema);
