import { Schema, model } from "mongoose";

const ref = Schema.Types.ObjectId;
// Each draft belongs to its creator until its one-time atomic publication.
const draft = new Schema(
  {
    owner: { type: ref, required: true, index: true },
    key: { type: String, required: true },
    revision: { type: Number, default: 0 },
    step: Number,
    data: Schema.Types.Mixed,
    company: ref,
    openedAt: Date,
  },
  { timestamps: true },
);
draft.index({ owner: 1, key: 1 }, { unique: true });
export const Draft = model("CorrespondentDraft", draft);

const book = new Schema(
  {
    company: { type: ref, required: true, unique: true },
    data: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: true, minimize: false },
);
export const Book = model("CorrespondentBook", book);

// Separate from the public history. A retry recovers only the original
// actor's result, even if intervening commands have advanced the book.
const command = new Schema({
  company: { type: ref, required: true },
  actor: { type: ref, required: true },
  memberId: String,
  delegationId: String,
  key: String,
  signature: String,
  result: Schema.Types.Mixed,
  action: String,
  revision: Number,
  createdAt: Date,
});
command.index({ company: 1, actor: 1, key: 1 }, { unique: true });
export const Command = model("CorrespondentCommand", command);
