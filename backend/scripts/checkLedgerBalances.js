import mongoose from "mongoose";
import { ACCOUNTS } from "../constants/accounts.js";
import Company from "../models/Company.js";
import CompanyMembership from "../models/CompanyMembership.js";
import { getCashLedgerBalances, getPartnerLedgerBalances } from "../services/ledger.service.js";
import { runTransaction } from "../utils/dbTransaction.js";

async function checkBalances(companyId, session) {
  const company = await Company.findById(companyId)
    .select("balance baseCurrency").session(session).lean();
  if (!company) throw new Error("Company not found");

  const partners = await CompanyMembership.find({ company: companyId, role: "partner" })
    .select("currency balance").session(session).lean();
  const differences = [];
  const cash = { accountCode: ACCOUNTS.COMPANY_CASH, currency: company.baseCurrency };
  const cashRows = await getCashLedgerBalances({ companyId, session });
  const baseCash = cashRows.find((row) => row.currency === cash.currency);
  const unmatched = cashRows.filter((row) => row.currency !== cash.currency);
  compare(cash, company.balance, baseCash?.ledgerBalance ?? 0);

  const totals = await getPartnerLedgerBalances({ companyId, session });
  const byPartner = new Map(totals.map((row) => [row.membershipId + "/" + row.currency, row]));
  for (const partner of partners) {
    const membershipId = partner._id.toString();
    const key = membershipId + "/" + partner.currency;
    const account = { accountCode: ACCOUNTS.PARTNER_BALANCE, membershipId, currency: partner.currency };
    compare(account, partner.balance, byPartner.get(key)?.ledgerBalance ?? 0);
    byPartner.delete(key);
  }

  return {
    companyId,
    checked: partners.length + 1,
    differences,
    unmatched: [...unmatched, ...byPartner.values()],
  };

  function compare(account, storedBalance, ledgerBalance) {
    const difference = storedBalance - ledgerBalance;
    // Allow a few floating-point rounding steps, never a whole monetary unit.
    const scale = Math.max(1, Math.abs(ledgerBalance), Math.abs(storedBalance));
    const tolerance = Math.min(1e-6, 4 * Number.EPSILON * scale);
    if (!Number.isFinite(difference) || Math.abs(difference) > tolerance) {
      differences.push({ ...account, storedBalance, ledgerBalance, difference });
    }
  }
}

const companyId = process.argv[2];
if (!process.env.MONGODB_URI || !mongoose.isObjectIdOrHexString(companyId)) {
  console.error("Set MONGODB_URI and run npm run check:ledger -- <companyId>");
  process.exitCode = 1;
} else {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { autoCreate: false, autoIndex: false });
    const report = await runTransaction((session) => checkBalances(companyId, session));
    console.log(JSON.stringify(report, null, 2));
    if (report.differences.length || report.unmatched.length) process.exitCode = 2;
  } catch (error) {
    console.error("Ledger check failed", error.name, error.code ?? "");
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}
