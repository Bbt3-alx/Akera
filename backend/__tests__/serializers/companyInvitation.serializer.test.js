import { describe, expect, it } from "@jest/globals";

import { serializeCompanyInvitation } from "../../serializers/companyInvitation.serializer.js";

describe("company invitation serializer", () => {
  it("omits credentials by default and separates accepted from active", () => {
    const accepted = {
      _id: "invitation-1", token: "opaque", invitationCode: "short",
      status: "accepted", deliveryStatus: "submitted",
    };
    const legacy = serializeCompanyInvitation(accepted);
    expect(legacy).not.toHaveProperty("invitationCode");
    expect(legacy).not.toHaveProperty("token");
    expect(legacy.membershipStatus).toBeUndefined();
    for (const status of ["active", "suspended"]) {
      const result = serializeCompanyInvitation({
        ...accepted, membership: { status, balance: 500, id: "private" },
      });
      expect(result.membershipStatus).toBe(status);
      expect(result.deliveryStatus).toBe("submitted");
      expect(result).not.toHaveProperty("membership");
    }
  });

  it("includes the short invitation code for authorized callers", () => {
    expect(
      serializeCompanyInvitation({
        _id: "invitation-1",
        email: "awa@example.com",
        invitationCode: "ABCD234567",
        status: "pending",
      }, { includeCode: true }),
    ).toMatchObject({
      id: "invitation-1",
      invitationCode: "ABCD234567",
    });
  });
});
