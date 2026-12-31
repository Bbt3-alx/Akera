import { describe, expect, it } from "@jest/globals";
import { Types } from "mongoose";
import { serializeCorrespondentSummary, serializeCorrespondentCollection } from "../../serializers/correspondentCollection.serializer.js";
import { serializeCorrespondentDelivery } from "../../serializers/correspondentDelivery.serializer.js";
import { serializeTransaction } from "../../serializers/transaction.serializer.js";

describe("public account reference", () => {
  const person = { firstName: "Awa", lastName: "Démo", email: "private@example.test" };
  const account = { _id: new Types.ObjectId(), user: person, currency: "FCFA", balance: 250000 };
  const other = { ...account, _id: new Types.ObjectId() };

  it("distinguishes equal names, currencies and balances without displaying an id", () => {
    const a = serializeCorrespondentSummary(account);
    const b = serializeCorrespondentSummary(other);
    expect(a.partnerReference).toMatch(/^PT(?:-[0-9A-F]{4}){4}$/);
    expect(a.partnerReference).not.toBe(b.partnerReference);
    expect(a.partnerReference).not.toContain(String(account._id));
  });

  it("keeps the public reference with unpopulated ids, changed names and missing contact data", () => {
    const reference = serializeCorrespondentSummary(account).partnerReference;
    expect(reference).toBeTruthy();
    for (const membership of [account._id, String(account._id), { ...account, user: { firstName: "Éloïse" } }, { ...account, user: null }]) {
      const data = { membership, correspondentMembership: membership };
      expect(serializeTransaction(data).partnerReference).toBe(reference);
      expect(serializeCorrespondentCollection(data).partnerReference).toBe(reference);
      expect(serializeCorrespondentDelivery(data).partnerReference).toBe(reference);
    }
  });

  it("does not substitute a user, a transaction or a different account for a missing membership", () => {
    expect(serializeTransaction({ _id: other._id, createdBy: person }).partnerReference).toBeNull();
    expect(serializeCorrespondentSummary({ user: person }).partnerReference).toBeNull();
  });
});
