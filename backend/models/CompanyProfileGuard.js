import { Schema, model } from "mongoose";

// The legacy name/contact indexes are not unique. Serialize profile creation
// and edits before checking both fields, including changes in different
// companies. No profile value is stored and no index migration is needed.
const CompanyProfileGuard = model("CompanyProfileGuard", new Schema({
  _id: String, revision: Number,
}));

export function lockProfiles(session) {
  return CompanyProfileGuard.updateOne(
    { _id: "profiles" }, { $inc: { revision: 1 } }, { upsert: true, session },
  );
}

export default CompanyProfileGuard;
