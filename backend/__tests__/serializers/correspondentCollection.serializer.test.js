import { describe, expect, it } from "@jest/globals";

import {
  serializeCorrespondentCollection,
} from "../../serializers/correspondentCollection.serializer.js";

describe("correspondent collection serializer", () => {
  it("returns safe fields with display names and without sensitive metadata", () => {
    const result = serializeCorrespondentCollection({
      _id: "collection-1",
      company: "company-1",
      correspondentMembership: {
        _id: "partner-membership-1",
        user: {
          _id: "partner-user-1",
          firstName: "Awa",
          lastName: "Traore",
          email: "awa@example.com",
        },
      },
      createdByMembership: "manager-membership-1",
      createdBy: {
        _id: "manager-user-1",
        email: "manager@example.com",
      },
      confirmedByMembership: "manager-membership-1",
      confirmedBy: {
        _id: "legacy-manager-user-1",
        email: "legacy@example.com",
      },
      paidByMembership: "manager-membership-1",
      paidBy: {
        _id: "manager-user-1",
        firstName: "Mariam",
        lastName: "Keita",
        email: "mariam@example.com",
      },
      canceledByMembership: undefined,
      canceledBy: undefined,
      transactionCode: "TX-99210452",
      collectionCode: "CCL-260625-ABCD",
      referenceCode: "CLIENT-REF-42",
      amount: 25000,
      beneficiaryName: "Kadidia",
      beneficiaryPhone: "+22371000000",
      currency: "FCFA",
      payoutAmount: 20000000,
      payoutCurrency: "FCFA",
      inputAmount: 25000,
      inputCurrency: "FCFA",
      inputSide: "account",
      conversionDirection: "FCFA_TO_GNF",
      status: "paid",
      customerName: "Client Bamako",
      customerPhone: "+22370000000",
      note: "Market collection",
      description: "Should not override note",
      rateValue: 82000,
      rateBaseAmount: 5000,
      rateQuoteCurrency: "GNF",
      rateBaseCurrency: "FCFA",
      counterAmount: 20000000,
      counterCurrency: "FCFA",
      rateNote: "Kalil sold GNF to Abdoulaye",
      confirmedAt: "2026-06-25T10:00:00.000Z",
      paidAt: "2026-06-27T10:00:00.000Z",
      canceledAt: undefined,
      cancelReason: undefined,
      accountOperation: { _id: "operation-1", ledgerEntries: ["internal"] },
      cancellationAccountOperation: {
        _id: "cancel-operation-1",
        ledgerEntries: ["internal-cancel"],
      },
      idempotencyKey: "collection-create-1",
      idempotencyPayload: { amount: 25000 },
      transactionPin: "123456",
      auditMetadata: { ipAddress: "127.0.0.1" },
      createdAt: "2026-06-25T09:00:00.000Z",
      updatedAt: "2026-06-25T10:00:00.000Z",
    });

    expect(result).toEqual({
      id: "collection-1",
      transactionCode: "TX-99210452",
      amount: 25000,
      beneficiaryName: "Kadidia",
      beneficiaryPhone: "+22371000000",
      currency: "FCFA",
      payoutAmount: 20000000,
      payoutCurrency: "FCFA",
      inputAmount: 25000,
      inputCurrency: "FCFA",
      inputSide: "account",
      conversionDirection: "FCFA_TO_GNF",
      status: "paid",
      customerName: "Client Bamako",
      customerPhone: "+22370000000",
      note: "Market collection",
      rateValue: 82000,
      rateBaseAmount: 5000,
      rateQuoteCurrency: "GNF",
      rateBaseCurrency: "FCFA",
      counterAmount: 20000000,
      counterCurrency: "FCFA",
      rateNote: "Kalil sold GNF to Abdoulaye",
      correspondentMembership: "partner-membership-1",
      partnerReference: expect.stringMatching(/^PT(?:-[0-9A-F]{4}){4}$/),
      correspondentName: "Awa Traore",
      correspondentEmail: "awa@example.com",
      createdBy: "manager-user-1",
      createdByName: "manager@example.com",
      confirmedBy: "legacy-manager-user-1",
      confirmedByName: "legacy@example.com",
      paidBy: "manager-user-1",
      paidByName: "Mariam Keita",
      canceledBy: undefined,
      canceledByName: null,
      accountOperation: "operation-1",
      cancellationAccountOperation: "cancel-operation-1",
      createdAt: "2026-06-25T09:00:00.000Z",
      updatedAt: "2026-06-25T10:00:00.000Z",
      confirmedAt: "2026-06-25T10:00:00.000Z",
      paidAt: "2026-06-27T10:00:00.000Z",
      canceledAt: undefined,
      cancelReason: undefined,
    });
    expect(JSON.stringify(result)).not.toContain("collection-create-1");
    expect(JSON.stringify(result)).not.toContain("idempotencyPayload");
    expect(JSON.stringify(result)).not.toContain("123456");
    expect(JSON.stringify(result)).not.toContain("ipAddress");
    expect(JSON.stringify(result)).not.toContain("internal");
    expect(result).not.toHaveProperty("collectionCode");
    expect(result).not.toHaveProperty("referenceCode");
  });

  it("uses a legacy collection code as the transaction code fallback", () => {
    expect(
      serializeCorrespondentCollection({
        _id: "legacy-collection-1",
        collectionCode: "CCL-260625-ABCD",
      }),
    ).toMatchObject({
      id: "legacy-collection-1",
      transactionCode: "CCL-260625-ABCD",
    });
  });
});
