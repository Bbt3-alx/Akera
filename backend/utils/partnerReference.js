import { createHash } from "node:crypto";

// A reference belongs to a company membership, never to a global user.
// Keep it stable across name/contact changes and old unpopulated documents.
// The API continues to authorize and write using the underlying membership.
export function partnerReference(membershipId) {
  return membershipReference(membershipId, "partner", "PT");
}

export function employeeReference(membershipId) {
  return membershipReference(membershipId, "employee", "EM");
}

function membershipReference(membershipId, role, prefix) {
  if (!membershipId) return null;
  const id = String(membershipId);
  const code = createHash("sha256")
    .update(`akera:${role}:v1:${id}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();
  return prefix + "-" + code.match(/.{4}/g).join("-");
}
