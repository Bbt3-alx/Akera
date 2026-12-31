import CompanyMembership from "../models/CompanyMembership.js";

export async function fetchActiveMemberships(userId) {
  const rows = await CompanyMembership.find({
    user: userId,
    status: "active",
  })
    .populate("company")
    .lean();
  return rows.filter(({ company }) => company?._id && !company.deletedAt &&
    !company.freeze && (company.status === undefined || company.status === "active"));
}
