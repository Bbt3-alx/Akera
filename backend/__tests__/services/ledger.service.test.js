import Company from "../../models/Company.js";
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { Types } from "mongoose";
import LedgerEntry from "../../models/LedgerEntry.js";
import { writeJournalEntries } from "../../services/ledger.service.js";

describe("partner journal attribution", () => {
  afterEach(() => jest.restoreAllMocks());

  const companyId = new Types.ObjectId();
  const userId = new Types.ObjectId();
  const membership = new Types.ObjectId();
  const debit = { accountCode: "PARTNER_BALANCE", currency: "FCFA", debit: 500, credit: 0 };
  const credit = { accountCode: "CLEARING", currency: "FCFA", credit: 500, debit: 0 };

  it("persists the target membership on the partner leg only", async () => {
    jest.spyOn(Company, "findByIdAndUpdate").mockResolvedValue({ status: "active" });
    jest.spyOn(LedgerEntry, "insertMany").mockImplementation(async (rows) =>
      rows.map((row) => new LedgerEntry(row)),
    );
    const [partner, clearing] = await writeJournalEntries({
      companyId, userId, session: { inTransaction: () => true }, entries: [{ ...debit, membership }, credit],
    });
    expect(partner.membership).toEqual(membership);
    expect(clearing.membership).toBeUndefined();
  });

  it("rejects a new partner entry without a target membership", async () => {
    const row = new LedgerEntry({ company: companyId, createdBy: userId, ...debit });
    await expect(row.validate()).rejects.toMatchObject({
      errors: { membership: expect.anything() },
    });
  });
});
