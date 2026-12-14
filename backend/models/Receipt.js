import { Schema, model } from "mongoose";

const receiptSchema = new Schema(
  {
    transaction: {
      type: Schema.Types.ObjectId,
      ref: "Transaction",
      required: true,
      unique: true,
    },

    company: {
      type: Schema.Types.ObjectId,
      ref: "Company",
      required: true,
    },

    receiptNumber: {
      type: String,
      required: true,
      unique: true,
    },

    snapshot: {
      type: Object,
      required: true,
    },

    signatureHash: {
      type: String,
      required: true,
    },

    // Legacy receipts have no token. Never expose the digest in normal reads.
    verificationTokenHash: {
      type: String,
      unique: true,
      sparse: true,
      select: false,
    },

    // Existing receipts still point to a file. New PDFs commit with the payment.
    pdfPath: String,
    pdfData: {
      type: Buffer,
      select: false,
      required() {
        return !this.pdfPath;
      },
    },

    generatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
  },
  { timestamps: true },
);

receiptSchema.index(
  { company: 1, receiptNumber: 1 },
  { unique: true }
);

const Receipt = model("Receipt", receiptSchema);

export default Receipt;
