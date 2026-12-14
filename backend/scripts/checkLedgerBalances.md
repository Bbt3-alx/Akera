# Ledger balance checks

Run `npm run test:ledger` from the repository root to exercise posting, rollback,
legacy attribution and reconciliation on a disposable MongoDB replica set.

## Check one company

Set `MONGODB_URI` in the process environment to a transaction-capable database
with read access. The check does not load a default database or a local .env file.
Run `npm run --silent check:ledger -- <companyId>` with the company's MongoDB ID.
It reads the full journal and stored balances in a single transaction. It does
not update balances, backfill entries or create indexes.

| Exit code | Meaning |
| --- | --- |
| 0 | All checked balances agree and there are no unmatched groups. |
| 1 | The check could not run. Check the company ID, database URI and permissions. |
| 2 | Review the JSON fields `differences` and `unmatched`. |

`checked` counts the company cash balance and each partner membership.
`difference` is the stored balance minus the corresponding journal balance.
Cash uses debits minus credits in the company base currency. Partner liabilities
use credits minus debits in the membership currency. Pending withdrawals have no financial effect. Remote agent groups have separate accounts and are
outside this check.

`unmatched` includes cash in unexpected currencies and partner entries with
no matching membership and currency. Older entries are attributed only when
a single linked transaction or account operation identifies a partner in the
same company and currency. An unresolved group can affect individual differences.
Review its source records before drawing conclusions.

New nonzero partner openings debit `OPENING_BALANCE` and credit
`PARTNER_BALANCE` when an invitation is accepted. An older opening may exist
only in the stored balance. Verify it against the original supporting records
before considering any adjustment.
