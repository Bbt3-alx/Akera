import { RecoveryAuthority, CompanyMandate } from "../../models/CompanyRecovery.js";
import Company from "../../models/Company.js";
import {
  enableLifecycleLab, lifecycleNow, processDueProfiles,
} from "../../services/companyLifecycle.service.js";

// Simulates external attestation on a throw-away replica. No application route
// can grant administrator rights, verify a mandate, or set the business clock.
export async function startLifecycleLab({ replSet, now }) {
  let instant = new Date(now);
  const stop = await enableLifecycleLab(replSet, () => instant.getTime());
  let active = true;
  function check() {
    if (!active || process.env.NODE_ENV !== "test" || !Number.isFinite(instant.getTime())) {
      throw new Error("Lifecycle lab is not active");
    }
  }
  return {
    stop() { active = false; stop(); },
    setTime(value) { instant = new Date(value); check(); },
    async authorize(user) {
      check();
      return RecoveryAuthority.findOneAndUpdate({ user }, { $set: { active: true } }, { upsert: true, returnDocument: "after" });
    },
    async verify({ companyId, requesterId, managerId, verifiedBy }) {
      check();
      const company = await Company.findOne({ _id: companyId, status: "inactive" });
      if (!company?.freeze || !await RecoveryAuthority.exists({ user: verifiedBy, active: true }) ||
          [String(requesterId), String(managerId)].includes(String(verifiedBy))) {
        throw new Error("Independent verification required");
      }
      const grant = await CompanyMandate.create({
        company: companyId, requester: requesterId, manager: managerId,
        verifiedBy, verifiedAt: lifecycleNow(), generation: company.freeze.generation,
      });
      return grant.id;
    },
    async runDue() { check(); return processDueProfiles(); },
  };
}
