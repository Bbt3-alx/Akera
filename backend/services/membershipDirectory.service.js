import Company from "../models/Company.js";
import CompanyMembership from "../models/CompanyMembership.js";
import MembershipReturn from "../models/MembershipReturn.js";
import RemoteAgentGroup from "../models/RemoteAgentGroup.js";
import { ApiError } from "../middlewares/errorHandler.js";
import { employeeReference, partnerReference } from "../utils/partnerReference.js";
import { deadlineAt, lifecycleNow } from "./companyLifecycle.service.js";

const states = ["active", "suspended", "left"];

export function membershipReference(member) {
  return member.role === "partner"
    ? partnerReference(member._id)
    : employeeReference(member._id);
}

export function profile(company) {
  const { name, contact, address, code, businessType, baseCurrency } = company;
  return {
    id: String(company._id), name, contact, address, code, businessType, baseCurrency,
    version: company.profileVersion ?? 0,
  };
}

export async function companyProfile(companyId) {
  const company = await Company.findOne({ _id: companyId, status: "active", deletedAt: null })
    .select("name contact address code businessType baseCurrency profileVersion").lean();
  if (!company) throw new ApiError(403, "Accès à cette entreprise refusé.", "COMPANY_ACCESS_DENIED");
  return profile(company);
}

// The group record alone is insufficient. An employee may have lost access
// independently, including before enforcement of the membership lifecycle.
export async function paymentCoverage(companyIds, { affected, session } = {}) {
  const groups = await RemoteAgentGroup.find({
    company: { $in: companyIds }, status: "active",
    ...(affected && { "members.membership": { $in: affected } }),
  }).select("name members company").sort({ name: 1, _id: 1 }).session(session).lean();

  const authorities = await CompanyMembership.find({
    company: { $in: companyIds }, status: "active", role: "employee",
    _id: { $in: groups.flatMap(g => g.members.map(m => m.membership)) },
  }).select("company").session(session).lean();
  const allowed = new Map(authorities.map(m => [String(m._id), String(m.company)]));
  const withoutPayer = [];
  const last = new Map();
  const activeGroups = new Map();
  for (const group of groups) {
    const payers = new Set();
    for (const m of group.members) {
      const key = String(m.membership);
      if (m.status !== "active" || allowed.get(key) !== String(group.company)) continue;
      if (m.permissions?.includes("remote_payout:pay")) payers.add(key);
      if (!activeGroups.has(key)) activeGroups.set(key, []);
      activeGroups.get(key).push({ name: group.name, role: m.role, permissions: m.permissions ?? [] });
    }
    if (payers.size === 0) withoutPayer.push(group.name);
    if (payers.size === 1) {
      const [key] = payers;
      if (!last.has(key)) last.set(key, []);
      last.get(key).push(group.name);
    }
  }
  return { withoutPayer, last, activeGroups };
}

async function latestReturns(members) {
  const requests = await MembershipReturn.aggregate([
    { $match: { membership: { $in: members.filter(m => m.status === "left").map(m => m._id) } } },
    { $sort: { createdAt: -1, _id: -1 } },
    { $group: { _id: "$membership", latest: { $first: "$$ROOT" } } },
  ]);
  return new Map(requests.map(({ latest: r }) => [
    [r.company, r.membership, r.user, r.departure].join("/"),
    { id: String(r._id), role: r.role, createdAt: r.createdAt, status: r.status },
  ]));
}

function access(member, requests, coverage) {
  const id = String(member._id);
  return {
    id,
    role: member.role,
    status: member.status,
    version: member.accessVersion ?? 0,
    reference: membershipReference(member),
    lastPayerGroups: coverage.last.get(id) ?? [],
    returnRequest: requests.get([member.company, member._id, member.user, member.departure].join("/")),
  };
}

export async function membershipDirectory(companyId) {
  const members = await CompanyMembership.find({ company: companyId, status: { $in: states } })
    .select("user company status role permissions accessVersion departure")
    .populate("user", "firstName lastName")
    .sort({ joinedAt: 1, _id: 1 })
    .lean();
  const [coverage, requests] = await Promise.all([
    paymentCoverage([companyId]),
    latestReturns(members),
  ]);
  return {
    companyId: String(companyId),
    groupsWithoutPayer: coverage.withoutPayer,
    members: members.filter(m => m.user).map(({ user, ...m }) => ({
      ...access({ ...m, user: user._id }, requests, coverage),
      name: [user.firstName, user.lastName].filter(Boolean).join(" "),
      permissions: m.status === "active" ? m.permissions ?? [] : [],
      groups: coverage.activeGroups.get(String(m._id)) ?? [],
    })),
  };
}

export async function myMemberships(userId) {
  const members = await CompanyMembership.find({ user: userId, status: { $in: states } })
    .select("user company status role accessVersion departure").sort({ joinedAt: 1, _id: 1 }).lean();
  if (!members.length) return [];
  const ids = members.map(m => m.company);
  const [companies, managers, requests, coverage] = await Promise.all([
    Company.find({ _id: { $in: ids }, deletedAt: null, $or: [
      { status: "active" }, { status: "inactive", "freeze.reason": "last_manager_left" },
    ] }).select("name code status").lean(),
    CompanyMembership.find({ company: { $in: ids }, role: "manager", status: "active", user: { $ne: userId } })
      .distinct("company"),
    latestReturns(members),
    paymentCoverage(ids, { affected: members.map(m => m._id) }),
  ]);
  const others = new Set(managers.map(String));
  const visible = new Map(companies.map(c => [String(c._id), c]));
  return members.flatMap(member => {
    const id = String(member.company);
    const company = visible.get(id);
    if (!company) return [];
    const lastManager = member.role === "manager" && member.status === "active" && !others.has(id);
    return [{
      ...access(member, requests, coverage),
      company: { id, name: company.name, code: company.code, status: company.status },
      lastManager,
      ...(lastManager && { deadline: deadlineAt(lifecycleNow()) }),
    }];
  });
}
