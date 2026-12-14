# Correspondent Workflow Field QA

Use this checklist to manually validate the Abdoulaye / Kalil / Kadidia / Kallo correspondent workflow before field use. Run it in a non-production environment with the `correspondent_collections`, `transfers`, and `exchange_rate` modules enabled.

## Actors

- Abdoulaye: manager.
- Kalil: partner/correspondent with GNF membership.
- Kadidia: beneficiary who needs FCFA.
- Kallo: beneficiary who later withdraws GNF from Kalil.

## Setup

- [ ] Confirm Abdoulaye, Kalil, Kadidia, and Kallo test identities are available.
- [ ] Confirm Kalil is an active partner/correspondent in the company.
- [ ] Confirm Kalil's correspondent currency is `GNF`.
- [ ] Confirm the company uses the correspondent workflow for this scenario.
- [ ] Start with zero held GNF for Kalil. Fund an isolated FCFA company through a cash deposit and verify both cash and its ledger show `50 000 000 FCFA`.
- [ ] Record the starting Kalil held balance and `Company.balance`.

## Happy Path Scenario

1. Abdoulaye sets the current rate.
   - [ ] Rate is `82 000 GNF / 5 000 FCFA`.

2. Kalil logs in as partner.
   - [ ] Sidebar shows `Correspondants`.
   - [ ] Legacy `Transactions` is not the primary workflow for a correspondent-only company.

3. Kalil configures a transaction PIN if missing.
   - [ ] Missing PIN shows the setup CTA.
   - [ ] PIN setup succeeds.

4. Kalil creates a transaction for Kadidia.
   - [ ] Beneficiary name is `Kadidia`.
   - [ ] Received amount is `328 000 000 GNF`.
   - [ ] Computed payout is `20 000 000 FCFA`.
   - [ ] Rate, payout amount, payout currency, and base-rate fields are not editable.
   - [ ] Transaction code is visible and easy to copy.

5. Verify transaction status.
   - [ ] Status is `En attente de paiement`.
   - [ ] Message says `Fonds reçus par le correspondant, bénéficiaire pas encore payé.`

6. Verify Kalil balance immediately increases.
   - [ ] Held balance increased by `328 000 000 GNF`.
   - [ ] `Company.balance` is unchanged.

7. Abdoulaye logs in as manager.
   - [ ] Dashboard uses correspondent metrics, not legacy transaction metrics.
   - [ ] Quick actions include `Payer par code`, `Faire un retrait`, `Voir transactions`, and `Voir retraits`.

8. Abdoulaye pays Kadidia by transaction code.
   - [ ] Pay-by-code lookup shows `Code transaction`, `Correspondant`, `Bénéficiaire`, `Montant à payer`, `Fonds détenus`, `Taux utilisé`, and `Statut`.
   - [ ] `Montant à payer` is the prominent amount: `20 000 000 FCFA`.
   - [ ] `Fonds détenus` is secondary: `328 000 000 GNF`.
   - [ ] Payment requires Abdoulaye's PIN.

9. Verify transaction status.
   - [ ] Status is `Payée`.
   - [ ] Message says `Bénéficiaire payé. Le solde du correspondant n’a pas été modifié à nouveau.`

10. Verify payment accounting (AT-27E-01).
    - [ ] Held balance is still increased only once by the original `328 000 000 GNF`.
    - [ ] `Company.balance` and the `COMPANY_CASH` ledger both fall from `50 000 000` to `30 000 000 FCFA`.
    - [ ] Exactly two new lines reference this collection. Debit `FX_POSITION` and credit `COMPANY_CASH` by `20 000 000 FCFA` each. No GNF line changes.
    - [ ] Retry the same code. Expect `CORRESPONDENT_COLLECTION_PAY_NOT_ALLOWED` and identical balances, payment metadata and ledger lines.

11. Abdoulaye creates a retrait for Kallo.
    - [ ] Correspondent is Kalil.
    - [ ] Beneficiary name is `Kallo`.
    - [ ] Amount is `326 000 000 GNF`.
    - [ ] Devise is fixed to Kalil's correspondent currency.
    - [ ] Rate and counter amount fields are not shown in the default retrait form.

12. Check that Kalil still holds `328 000 000 GNF`.
    - [ ] Creating the withdrawal did not change the balance, the journal or `Company.balance`.

13. Kalil confirms the retrait.
    - [ ] Partner button says `Confirmer le retrait`.
    - [ ] Confirmation requires Kalil's PIN.
    - [ ] Success message says `Retrait confirmé. Votre solde détenu pour l’entreprise a été diminué.`

14. Verify final Kalil balance.
    - [ ] Held balance is `2 000 000 GNF`.
    - [ ] `Company.balance` is unchanged.

## Negative Scenarios

- [ ] No rate configured: submit is disabled and shows `Aucun taux configuré. Contactez le manager avant de créer une transaction.`
- [ ] Invalid PIN: shows `PIN de transaction invalide.`
- [ ] Missing PIN: shows a transaction PIN setup CTA.
- [ ] FCFA partner tries to create transaction: shows `La création de transaction correspondant est disponible uniquement pour les correspondants en GNF pour le moment.`
- [ ] Wrong transaction code: shows `Code transaction introuvable.`
- [ ] Transaction already paid: no dangerous action is shown and the message says `Transaction déjà payée.`
- [ ] Transaction canceled: no dangerous action is shown and the message says `Transaction annulée. L’effet sur le solde correspondant a été reversé.`
- [ ] Insufficient correspondent balance for retrait: warning clearly states the available balance.
- [ ] Exact available balance retrait is allowed.
- [ ] Manager tries to confirm retrait: no confirmation action is shown.
- [ ] Another partner tries to view or confirm Kalil's retrait: access is denied with a friendly permission message.

## Terminology Checks

- [ ] Visible UI uses `Transaction`, `Transactions`, `Retrait`, `Retraits`, `Code transaction`, `Payer par code`, `Faire un retrait`, and `Confirmer le retrait`.
- [ ] Visible UI does not use `Collecte`, `Livraison`, `collection`, or `delivery`.
- [ ] Visible UI does not show raw field names such as `amount`, `currency`, `payoutAmount`, or `payoutCurrency`.
- [ ] Correspondent labels show names or emails, not raw membership IDs.

## Dashboard And Navigation Checks

- [ ] Manager dashboard shows `Fonds détenus par correspondants`, `Transactions en attente`, `Transactions payées`, `Retraits en attente`, and `Retraits confirmés`.
- [ ] Partner dashboard shows `Mon solde détenu pour l’entreprise`, `Mes transactions en attente`, `Mes transactions payées`, `Mes retraits en attente`, and `Mes retraits confirmés`.
- [ ] Dashboard links deep-link to the correct Correspondants tabs.
- [ ] Correspondent-only sidebar hides legacy `Transactions`.
- [ ] `/app/transactions` says `Les transactions de cette société sont gérées dans le module Correspondants.`
- [ ] `/app/transactions` does not offer `New Transaction` for correspondent-only companies.

## Data Consistency Checks

- [ ] Transaction creation increments Kalil's held balance immediately.
- [ ] Pay-by-code does not increment Kalil's held balance again.
- [ ] Pending transaction cancellation reverses the balance and ledger effect.
- [ ] Retrait creation requires sufficient funds but leaves the balance unchanged.
- [ ] Retrait confirmation debits the held balance once.
- [ ] Retrait cancellation leaves the balance unchanged.
- [ ] Only a successful beneficiary payment reduces company cash. Creation, pending cancellation and all retrait steps leave it unchanged.

## Phase 27E regression checks

Run `node --test backend/integration/correspondentPayment.mjs` from the repository root. The suite uses a temporary MongoDB replica set and the Express collection routes.

- [ ] Concurrent payment by code and ID for the same collection commits once, including when the available cash exactly covers the payout.
- [ ] With only `19 000 000 FCFA` available, a `20 000 000 FCFA` payment fails and stays pending.
- [ ] A company with GNF cash cannot pay out FCFA from that balance.
- [ ] A failed journal insert rolls back the status and cash debit. A subsequent retry completes exactly once.
- [ ] Another company's cash, collection, ledger and correspondent balance remain unchanged.

## Phase 27E.7 stale confirmations

Run `node --test --test-concurrency=1 backend/integration/correspondentCorrections.mjs backend/integration/correspondentPayment.mjs` against temporary replica sets.

- [ ] With a manager viewing a 20 M FCFA payout, approve a change to 25 M in a separate session. Submit the first form. Expect HTTP 409, a refreshed amount, an empty PIN and no additional posting or receipt.
- [ ] Repeat with a change of beneficiary from history and a 100 M to 150 M GNF withdrawal as the assigned partner. Check the balance remains unchanged until a new confirmation.
- [ ] Review the updated operation, enter the PIN again and confirm once. Verify cash, held funds and journal entries. Retrying must not post a second time.

## Phase 27E.5 receipts

Run `node --test backend/integration/correspondentPayment.mjs` against its temporary replica set.

- [ ] Pay by code, download the PDF, open the same payment in history and download again. Compare file hashes and check the print preview on A4.
- [ ] Verify the QR against the test API. A modified token must fail. Check that no personal details appear in the public response.
- [ ] Reprint without changing the journal, cash or held funds. Verify that a partner, a manager in another company and a pending operation cannot obtain a PDF.
- [ ] Check concurrent first editions of a historical payment and rollback on a simulated receipt write failure.

## Phase 27E.2 corrections

Run `node --test backend/integration/correspondentCorrections.mjs` on a temporary replica set. Use a fresh company for each scenario.

- [ ] Request a payout change to 25 M FCFA, pay 20 M FCFA, then try to approve the change. The approval fails with HTTP 409 and the payout stays at 20 M FCFA.
- [ ] Approving the same change before payment leaves cash unchanged until payment. Only the approved amount is paid.
- [ ] Reduce a 328 M GNF collection to 300 M GNF. Check the 28 M adjustment, then cancel and verify zero held funds and a zero partner ledger balance.
- [ ] Reduce a 100 M GNF delivery to 60 M GNF. Confirm it and verify that only 60 M GNF was debited. Increasing a delivery must respect available funds.
- [ ] Competing approvals must not apply stale values. Audit failures must roll back request creation and approval.
- [ ] Retry a company cash deposit with identical normalized values. Expect the original result. Changing amount, currency, method, reference or note with that key returns HTTP 409 `IDEMPOTENCY_KEY_CONFLICT`, including concurrent retries.

## Phase 27F

Run `node --test backend/integration/correspondentCorrections.mjs` on a temporary replica set.
- [ ] With 328 M GNF, reject 329 M, accept 200 M and 180 M separately. Race the confirmations. Only one succeeds. The other remains pending and can be canceled without a further movement.
- [ ] With 100,000 FCFA in a group, reject 100,001 and accept 80,000 and 70,000. Confirm concurrently. Retry the winner with the same key. Fund the group with 50,000 and retry the pending payout. Check a final zero balance.
- [ ] Both dashboards display one balance per currency or group. The pending count remains visible.
