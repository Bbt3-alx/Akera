import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { onlineManager } from '@tanstack/react-query'
import { useLocation, useSearchParams } from 'react-router-dom'
import { ArrowDownToLine, ArrowLeftRight, LayoutGrid, ListChecks, PenLine, ScanLine, Search, ShieldCheck } from 'lucide-react'
import { OperationReview, OperationStatus, SecondaryAction } from '../components/OperationReview.tsx'
import './correspondents.css'
import { ReceiptActions } from '../components/ReceiptActions.tsx'

import { FinancialIntentNotice } from '../../../shared/financial/FinancialIntentNotice.tsx'
import { isRateLimited, isReadBlocked } from '../../../shared/api/rateLimit.ts'
import { ReadFailure } from '../../../shared/components/ReadFailure.tsx'
import { AppApiError } from '../../../shared/api/types.ts'
import type { CompanyExchangeRate } from '../../exchangeRates/types.ts'
import type { Membership } from '../../auth/types.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { useCurrentExchangeRate } from '../../exchangeRates/hooks.ts'
import { TransactionPinSetupCard } from '../../security/components/TransactionPinSetupCard.tsx'
import { useTransactionPinStatus } from '../../security/hooks.ts'
import { getTransactionPinRequiredContent } from '../../security/viewModel.ts'
import {
  useApproveCorrespondentModificationRequest,
  useCancelCorrespondentTransaction,
  useCancelCorrespondentWithdrawal,
  useCancelCorrespondentWithdrawalById,
  useConfirmCorrespondentWithdrawal,
  useConfirmCorrespondentWithdrawalById,
  useCorrespondentModificationRequests,
  useCorrespondentTransaction,
  useCorrespondentTransactions,
  useCorrespondentWithdrawals,
  useCorrespondents,
  useCreateCorrespondentTransaction,
  useCreateCorrespondentWithdrawal,
  usePayCorrespondentTransactionByCode,
  usePayCorrespondentTransactionById,
  useRejectCorrespondentModificationRequest,
  useRequestCorrespondentTransactionModification,
  useRequestCorrespondentWithdrawalModification,
} from '../hooks.ts'
import type {
  CorrespondentModificationRequest,
  CorrespondentSummary,
  CorrespondentTransaction,
  CorrespondentTransactionStatus,
  CorrespondentWithdrawal,
} from '../types.ts'
import {
  CORRESPONDENT_MANAGER_TABS,
  CORRESPONDENT_PARTNER_TABS,
  CORRESPONDENT_AMOUNT_INTEGER_MESSAGE,
  CORRESPONDENT_GNF_ONLY_MESSAGE,
  CORRESPONDENT_RATE_MISSING_MESSAGE,
  CORRESPONDENT_UI_TEXT,
  buildCorrespondentOverview,
  calculateCorrespondentTransactionPreview,
  formatCorrespondentAmount,
  formatCorrespondentRate,
  getAutoSelectedCorrespondentId,
  getCorrespondentById,
  getCorrespondentErrorMessage,
  getCorrespondentLookupErrorMessage,
  getCorrespondentVisibleIdentity,
  correspondentLabel,
  filterCorrespondents,
  getTransactionStatusLabel,
  getPayoutAmountLabel,
  getTransactionStatusMessage,
  getWithdrawalReference,
  getWithdrawalStatusLabel,
  getWithdrawalWarning,
  parseCorrespondentAmountInput,
  resolveCorrespondentTab,
  type CorrespondentTab,
} from '../viewModel.ts'

const LIST_PARAMS = { page: 1, limit: 50 } as const
const EMPTY_CORRESPONDENTS: CorrespondentSummary[] = []
const EMPTY_TRANSACTIONS: CorrespondentTransaction[] = []
const EMPTY_WITHDRAWALS: CorrespondentWithdrawal[] = []
const EMPTY_MODIFICATION_REQUESTS: CorrespondentModificationRequest[] = []

type QuoteDraft = {
  amount: string
  inputCurrency: 'FCFA' | 'GNF'
  inputSide: 'account' | 'company'
  originalRate?: number
  originalVersion?: string
}
const EMPTY_QUOTE: QuoteDraft = { amount: '', inputCurrency: 'GNF', inputSide: 'account' }

type TransactionFilters = {
  correspondentMembershipId: string
  search: string
  status: '' | CorrespondentTransactionStatus
}

export function CorrespondentCollectionPage() {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const meQuery = useMe()
  const activeMembership = meQuery.data?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  if (meQuery.isLoading) {
    return <StateMessage title="Chargement">Préparation du module.</StateMessage>
  }
  if (activeMembership?.role !== 'manager' && activeMembership?.role !== 'partner') {
    return (
      <StateMessage title="Accès indisponible">
        Ce module est réservé aux gestionnaires et aux correspondants actifs.
      </StateMessage>
    )
  }

  const scope = JSON.stringify([meQuery.data?.user?.id, activeMembership.membershipId, activeMembership.role])
  return (
    <CorrespondentWorkspace
      key={JSON.stringify([activeCompanyId, scope])}
      activeMembership={activeMembership}
      scope={scope}
    />
  )
}

function CorrespondentWorkspace({ activeMembership, scope }: { activeMembership: Membership; scope: string }) {
  // Only amount options survive a tab change. The workspace is keyed by actor and company.
  const [draft, setDraft] = useState(EMPTY_QUOTE)
  const [isPinSetupOpen, setIsPinSetupOpen] = useState(false)
  const [transactionFilters, setTransactionFilters] = useState<TransactionFilters>({
    correspondentMembershipId: '', search: '', status: '',
  })
  const [search, setSearch] = useState('')
  useEffect(() => {
    if (search === transactionFilters.search) return
    const timer = setTimeout(() => setSearch(transactionFilters.search), 300)
    return () => clearTimeout(timer)
  }, [search, transactionFilters.search])

  const [searchParams, setSearchParams] = useSearchParams()
  const isManager = activeMembership.role === 'manager'
  const activeTab = resolveCorrespondentTab(activeMembership.role, searchParams.get('tab'))
  const overviewActive = activeTab === 'overview'
  const createActive = activeTab === 'create-transaction'
  const accountsActive = overviewActive || activeTab === 'transactions' || activeTab === 'create-withdrawal'
  const transactionsActive = overviewActive || activeTab === 'transactions' || activeTab === 'my-transactions'
  const withdrawalsActive = overviewActive || activeTab === 'withdrawals' || activeTab === 'my-withdrawals'
  const requestsActive = activeTab === 'modification-requests'
  const filtering = !overviewActive && search !== transactionFilters.search

  const correspondentsQuery = useCorrespondents(undefined, accountsActive, scope)
  const transactionsQuery = useCorrespondentTransactions(
    overviewActive ? undefined : {
      ...LIST_PARAMS,
      correspondentMembershipId: isManager && transactionFilters.correspondentMembershipId || undefined,
      search: search || undefined,
      status: transactionFilters.status || undefined,
    },
    transactionsActive && !filtering,
    overviewActive,
    scope,
  )
  const withdrawalsQuery = useCorrespondentWithdrawals(
    overviewActive ? undefined : LIST_PARAMS, withdrawalsActive, overviewActive, scope,
  )
  const modificationRequestsQuery = useCorrespondentModificationRequests(LIST_PARAMS, requestsActive, scope)
  const transactionPinStatusQuery = useTransactionPinStatus(createActive, scope)
  const exchangeRateQuery = useCurrentExchangeRate(createActive, scope)
  const correspondents = correspondentsQuery.data ?? EMPTY_CORRESPONDENTS
  const transactions = transactionsQuery.data?.data ?? EMPTY_TRANSACTIONS
  const withdrawals = withdrawalsQuery.data?.data ?? EMPTY_WITHDRAWALS
  const modificationRequests =
    modificationRequestsQuery.data?.data ?? EMPTY_MODIFICATION_REQUESTS
  const overview = useMemo(
    () =>
      buildCorrespondentOverview({
        correspondents,
        transactions,
        withdrawals,
      }),
    [correspondents, transactions, withdrawals],
  )
  const visibleReads = [
    { enabled: accountsActive, label: 'Correspondants indisponibles', query: correspondentsQuery },
    { enabled: transactionsActive && !filtering, label: 'Transactions indisponibles', query: transactionsQuery },
    { enabled: withdrawalsActive, label: 'Retraits indisponibles', query: withdrawalsQuery },
    { enabled: requestsActive, label: 'Demandes indisponibles', query: modificationRequestsQuery },
    { enabled: createActive, label: 'Statut du PIN indisponible', query: transactionPinStatusQuery },
  ].filter(read => read.enabled)
  const loading = visibleReads.some(({ query }) => query.isLoading)
  const incomplete = loading || visibleReads.some(({ query }) => query.error)
  const skipResults = filtering || transactionsQuery.isLoading || Boolean(transactionsQuery.error)

  const handleTabChange = (tab: CorrespondentTab) => {
    const nextSearchParams = new URLSearchParams(searchParams)
    nextSearchParams.set('tab', tab)
    setSearchParams(nextSearchParams)
  }

  return (
    <ConfirmationScope key={activeTab}>
      <header className="co-heading">
        <h1>{CORRESPONDENT_UI_TEXT.navLabel}</h1>
        <p>{CORRESPONDENT_UI_TEXT.pageTitle} · {activeMembership?.companyName}</p>
      </header>

      <TabList
        activeTab={activeTab}
        onTabChange={handleTabChange}
        tabs={isManager ? CORRESPONDENT_MANAGER_TABS : CORRESPONDENT_PARTNER_TABS}
      />

      {loading ? (
        <StateMessage title="Chargement">Données en cours de chargement.</StateMessage>
      ) : null}
      {visibleReads.map(({ label, query }) => query.error ? (
        <ReadFailure key={label} label={label} error={query.error} busy={query.isFetching}
          retry={() => query.refetch({ cancelRefetch: false })} fallback={getCorrespondentErrorMessage(query.error)} />
      ) : null)}

      {createActive && !transactionPinStatusQuery.data?.configured && exchangeRateQuery.error ? (
        <ReadFailure error={exchangeRateQuery.error} label="Taux indisponible" busy={exchangeRateQuery.isFetching}
          retry={() => exchangeRateQuery.refetch({ cancelRefetch: false })} />
      ) : null}
      {overviewActive && !incomplete ? <OverviewSection overview={overview} /> : null}
      {activeTab === 'pay-by-code' ? <PayByCodeSection scope={scope} /> : null}
      {transactionsActive && !overviewActive ? (
        <TransactionsSection
          correspondents={correspondentsQuery.error ? EMPTY_CORRESPONDENTS : correspondents}
          filters={transactionFilters}
          isManager={isManager}
          onFiltersChange={setTransactionFilters}
          transactions={transactions}
          skipResults={skipResults}
        />
      ) : null}
      {activeTab === 'create-withdrawal' ? (
        <CreateWithdrawalSection
          correspondents={correspondentsQuery.error ? EMPTY_CORRESPONDENTS : correspondents}
          refresh={incomplete ? undefined : () => void correspondentsQuery.refetch({ cancelRefetch: false })}
        />
      ) : null}
      {withdrawalsActive && !overviewActive && !incomplete ? (
        <WithdrawalsSection isManager={isManager} withdrawals={withdrawals} />
      ) : null}
      {requestsActive && !incomplete ? (
        <ModificationRequestsSection isManager={isManager} requests={modificationRequests} />
      ) : null}
      {createActive ? (
        <CreateTransactionSection
          draft={draft}
          setDraft={setDraft}
          membershipId={activeMembership.membershipId}
          companyId={activeMembership.companyId}
          rateQuery={exchangeRateQuery}
          isPinSetupOpen={isPinSetupOpen}
          onClosePinSetup={() => setIsPinSetupOpen(false)}
          onOpenPinSetup={() => setIsPinSetupOpen(true)}
          onPinConfigured={() => setIsPinSetupOpen(false)}
          pinConfigured={transactionPinStatusQuery.error ? undefined : transactionPinStatusQuery.data?.configured}
        />
      ) : null}
    </ConfirmationScope>
  )
}

// Keep the warning visible when refreshing replaces the version-keyed PIN form.
const ConfirmationNotice = createContext<(stale: boolean) => void>(() => {})

function ConfirmationScope({ children }: { children: ReactNode }) {
  const [stale, setStale] = useState(false)
  return (
    <ConfirmationNotice.Provider value={setStale}>
      <div className="co-module">
        {stale ? (
          <p role="alert" className="co-alert sticky z-10 rounded border border-amber-300 bg-amber-50 p-3 text-amber-950">
            Opération modifiée. Confirmation refusée. Vérifiez les informations actualisées avant de saisir à nouveau votre PIN.
          </p>
        ) : null}
        {children}
      </div>
    </ConfirmationNotice.Provider>
  )
}

function useConfirmationPin() {
  const [transactionPin, setTransactionPin] = useState('')
  const setStale = useContext(ConfirmationNotice)
  function resetPin(error?: unknown) {
    setTransactionPin('')
    if (error && typeof error === 'object' && 'errorCode' in error && error.errorCode === 'CONFIRMATION_STALE') {
      setStale(true)
    }
  }
  function enterPin(value: string) {
    setStale(false)
    setTransactionPin(value)
  }
  return { transactionPin, enterPin, resetPin }
}

function OverviewSection({ overview }: { overview: ReturnType<typeof buildCorrespondentOverview> }) {
  return (
    <section className="grid gap-3 md:grid-cols-3">
      <MetricCard label="Transactions en attente" value={overview.pendingTransactionCount} />
      <MetricCard label="Transactions payées" value={overview.paidTransactionCount} />
      <MetricCard label="Retraits en attente" value={overview.pendingWithdrawalCount} />
      <MetricCard label="Retraits confirmés" value={overview.confirmedWithdrawalCount} />
      {overview.heldBalances.map((balance) => (
        <MetricCard
          key={balance.currency}
          label={`Fonds détenus ${balance.currency}`}
          value={formatCorrespondentAmount(balance.balance, balance.currency)}
        />
      ))}
    </section>
  )
}

function validOffer(rate: CompanyExchangeRate | null | undefined, companyId: string): rate is CompanyExchangeRate {
  return !!rate && rate.company === companyId && rate.from === 'FCFA' && rate.to === 'GNF' &&
    typeof rate.updatedAt === 'string' && Number.isFinite(Date.parse(rate.updatedAt))
}

type QuoteDecision = {
  rate?: number
  version?: string
  previousRate?: number
  accepted?: string
  declined?: boolean
}

function CreateTransactionSection({
  companyId,
  draft,
  setDraft,
  membershipId,
  rateQuery,
  isPinSetupOpen,
  onClosePinSetup,
  onOpenPinSetup,
  onPinConfigured,
  pinConfigured,
}: {
  draft: QuoteDraft
  setDraft: (next: QuoteDraft) => void
  membershipId: string
  companyId: string
  rateQuery: ReturnType<typeof useCurrentExchangeRate>
  isPinSetupOpen: boolean
  onClosePinSetup: () => void
  onOpenPinSetup: () => void
  onPinConfigured: () => void
  pinConfigured?: boolean
}) {
  const [form, setForm] = useState({
    beneficiaryName: '', beneficiaryPhone: '', note: '', transactionPin: '',
  })
  const [formError, setFormError] = useState<string | null>(null)
  const [probeError, setProbeError] = useState<unknown>()
  const checking = useRef(false)
  const [verifying, setVerifying] = useState(false)
  const offer = validOffer(rateQuery.data, companyId) ? rateQuery.data : null
  const current = offer?.rate
  const version = offer?.updatedAt
  const [decision, setDecision] = useState<QuoteDecision>({
    rate: draft.originalRate ?? current, version: draft.originalVersion ?? version,
  })
  // A previous quote is only for comparison. A pending or failed read cannot authorise a creation.
  const exchangeRate = rateQuery.error || rateQuery.isFetching ? null : offer
  const terms = JSON.stringify([companyId, current, version, draft.amount, draft.inputCurrency, draft.inputSide])
  const review = decision.previousRate !== undefined && decision.accepted !== terms
  const changed = offer && (current !== decision.rate || version !== decision.version)
  if (changed) {
    setDecision({ rate: current, version, previousRate: decision.previousRate && review ? decision.previousRate : decision.rate })
  }
  if (form.transactionPin && (rateQuery.error || !pinConfigured || !offer || changed)) {
    setForm({ ...form, transactionPin: '' })
  }
  function updateQuote(patch: Partial<QuoteDraft>) {
    setDraft({ ...draft, ...patch, originalRate: draft.originalRate ?? current, originalVersion: draft.originalVersion ?? version })
    setForm(previous => ({ ...previous, transactionPin: '' }))
  }
  useEffect(() => {
    const unsubscribe = onlineManager.subscribe(online => {
      if (!online) checking.current = false
    })
    return () => {
      checking.current = false
      unsubscribe()
    }
  }, [])
  const parsedAmount = parseCorrespondentAmountInput(draft.amount)
  const transactionPreview = calculateCorrespondentTransactionPreview({
    inputAmount: parsedAmount.amount,
    inputCurrency: draft.inputCurrency,
    inputSide: draft.inputSide,
    rateValue: exchangeRate?.rate,
  })
  const previousPreview = review && calculateCorrespondentTransactionPreview({
    inputAmount: parsedAmount.amount,
    inputCurrency: draft.inputCurrency,
    inputSide: draft.inputSide,
    rateValue: decision.previousRate,
  })
  const rateMissing = !rateQuery.error && !rateQuery.isFetching && !rateQuery.isLoading && !exchangeRate
  const { intent, mutation } = useCreateCorrespondentTransaction(() => {
    setDraft(EMPTY_QUOTE)
    setForm({ beneficiaryName: '', beneficiaryPhone: '', note: '', transactionPin: '' })
    setFormError(null)
    setDecision({ rate: current, version })
  })
  const pinRequiredContent = getTransactionPinRequiredContent()

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (intent.unresolved && !form.transactionPin) {
      setFormError('Ressaisissez les données initiales et votre PIN ou vérifiez le statut.')
      return
    }
    if (intent.blocked || intent.busy || checking.current || verifying || !form.transactionPin ||
        !pinConfigured || !exchangeRate || review) return
    setForm(current => ({ ...current, transactionPin: '' }))
    setFormError(null)
    mutation.reset()

    if (parsedAmount.error || !parsedAmount.amount || !transactionPreview) {
      setFormError(parsedAmount.error ?? CORRESPONDENT_AMOUNT_INTEGER_MESSAGE)
      return
    }

    if (!onlineManager.isOnline() || navigator.onLine === false) {
      setFormError('Hors connexion. Vérifiez le taux après reconnexion et validez à nouveau.')
      return
    }
    if (isReadBlocked(probeError)) {
      setFormError('Vérification indisponible. Patientez avant de réessayer.')
      return
    }
    checking.current = true
    setVerifying(true)
    try {
      const recorded = intent.unresolved && await intent.hasRecordedResult()
      if (!checking.current) return
      if (!recorded) {
        const latest = await rateQuery.refetch({ cancelRefetch: false })
        if (!checking.current || latest.error || !validOffer(latest.data, companyId) ||
            latest.data.rate !== exchangeRate.rate || latest.data.updatedAt !== exchangeRate.updatedAt) return
      }
    } catch (error) {
      setProbeError(error)
      setFormError('Vérification indisponible. Conservez cette intention et vérifiez son statut.')
      return
    } finally {
      checking.current = false
      setVerifying(false)
    }

    const fields = {
      amount: parsedAmount.amount,
      beneficiaryName: form.beneficiaryName.trim(),
      beneficiaryPhone: optionalString(form.beneficiaryPhone),
      correspondentMembershipId: membershipId,
      inputAmount: parsedAmount.amount,
      inputCurrency: draft.inputCurrency,
      inputSide: draft.inputSide,
      note: optionalString(form.note),
    }
    // Approval gates a new write. A re-read of the original result keeps the same business fingerprint.
    const approval = {
      companyId, rate: exchangeRate.rate, rateUpdatedAt: exchangeRate.updatedAt, inputSide: draft.inputSide,
      amount: transactionPreview.amount, currency: transactionPreview.currency,
      payoutAmount: transactionPreview.payoutAmount, payoutCurrency: transactionPreview.payoutCurrency,
      conversionDirection: transactionPreview.conversionDirection,
    }
    await intent.submit(fields, async idempotencyKey => {
      try {
        return await mutation.mutateAsync({ ...fields, approval, idempotencyKey, transactionPin: form.transactionPin })
      } catch (error) {
        if (error instanceof AppApiError && error.errorCode === 'FINANCIAL_TERMS_CHANGED') {
          setDecision({ rate: current, version, previousRate: current })
          await rateQuery.refetch({ cancelRefetch: false })
        }
        throw error
      }
    })
  }

  return (
    <section className="space-y-4">
      <PanelTitle>{CORRESPONDENT_UI_TEXT.createTransaction}</PanelTitle>
      {pinConfigured === false ? (
        <>
          <TransactionPinRequiredCard
            actionLabel={pinRequiredContent.actionLabel}
            description={pinRequiredContent.description}
            onConfigure={onOpenPinSetup}
            title={pinRequiredContent.title}
          />
          {isPinSetupOpen ? (
            <TransactionPinSetupCard
              onCancel={onClosePinSetup}
              onConfigured={onPinConfigured}
            />
          ) : null}
        </>
      ) : null}
      <FinancialIntentNotice
        intent={intent}
        rejectionMessage={mutation.error ? getCorrespondentErrorMessage(mutation.error) : null}
      />
      {intent.result ? <TransactionSuccessCard transaction={intent.result} /> : null}
      {pinConfigured && intent.status !== 'confirmed' ? (
        <form className="grid gap-4 md:grid-cols-2" inert={intent.busy || intent.blocked || verifying} onSubmit={onSubmit}>
        <FieldSlot column="primary" desktopClassName="md:col-start-1 md:row-start-1">
          <TextField
            label="Nom du bénéficiaire"
            onChange={(value) => setForm((current) => ({ ...current, beneficiaryName: value }))}
            required
            value={form.beneficiaryName}
          />
        </FieldSlot>
        <FieldSlot column="secondary" desktopClassName="md:col-start-2 md:row-start-2">
          <TextField
            label="Téléphone du bénéficiaire"
            onChange={(value) => setForm((current) => ({ ...current, beneficiaryPhone: value }))}
            value={form.beneficiaryPhone}
          />
        </FieldSlot>
        <FieldSlot column="primary" desktopClassName="md:col-start-1 md:row-start-2">
          <TextField
            inputMode="numeric"
            label="Montant saisi"
            onChange={(amount) => updateQuote({ amount })}
            required
            value={draft.amount}
          />
        </FieldSlot>
        <FieldSlot column="secondary" desktopClassName="md:col-start-2 md:row-start-1">
          <SegmentedChoice
            label="Nature du montant"
            onChange={value => updateQuote({ inputSide: value as QuoteDraft['inputSide'] })}
            options={[
              { label: 'Devise compte', value: 'account' },
              { label: 'Devise entreprise', value: 'company' },
            ]}
            value={draft.inputSide}
          />
        </FieldSlot>
        <FieldSlot column="primary" desktopClassName="md:col-start-1 md:row-start-3">
          <ReadOnlyField
            label="Aperçu de conversion"
            value={
              transactionPreview
                ? `${formatCorrespondentAmount(
                    transactionPreview.amount,
                    transactionPreview.currency,
                  )} détenus · ${formatCorrespondentAmount(
                    transactionPreview.payoutAmount,
                    transactionPreview.payoutCurrency,
                  )} à payer`
                : !exchangeRate ? 'Conversion indisponible' : CORRESPONDENT_GNF_ONLY_MESSAGE
            }
          />
        </FieldSlot>
        <FieldSlot column="secondary" desktopClassName="md:col-start-2 md:row-start-3">
          <ReadOnlyField
            label="Taux actuel"
            value={
              exchangeRate
                ? transactionPreview?.formula ??
                  formatCorrespondentRate({ rateValue: exchangeRate.rate })
                : rateQuery.isFetching || rateQuery.isLoading
                  ? 'Chargement du taux'
                  : rateQuery.error ? 'Taux non confirmé' : CORRESPONDENT_RATE_MISSING_MESSAGE
            }
          />
          {rateQuery.error ? (
            <ReadFailure error={rateQuery.error} label="Taux indisponible" busy={rateQuery.isFetching}
              fallback="Taux indisponible. Vérifiez votre connexion."
              retry={() => rateQuery.refetch({ cancelRefetch: false })} />
          ) : (
            <button type="button" disabled={rateQuery.isFetching || verifying}
              className="min-h-11 text-sm underline disabled:opacity-60"
              onClick={() => {
                setForm(current => ({ ...current, transactionPin: '' }))
                void rateQuery.refetch({ cancelRefetch: false })
              }}>
              Actualiser le taux
            </button>
          )}
          {exchangeRate && review ? (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100">
              <p role="alert" className="font-medium">
                {decision.declined ? 'Offre refusée. Votre saisie est conservée.' :
                  decision.previousRate === current ? 'Le taux a été republié. Vérifiez la nouvelle offre.' :
                    'Le taux a changé. Vérifiez les montants avant de saisir à nouveau votre PIN.'}
              </p>
              {previousPreview && transactionPreview && <dl className="space-y-2 tabular-nums">
                <div><dt>Ancienne offre</dt><dd>{previousPreview.formula}</dd></div>
                <div><dt>Nouvelle offre</dt><dd className="font-semibold">{transactionPreview.formula}</dd></div>
              </dl>}
              {decision.declined ? (
                <button type="button" className="min-h-11 font-medium underline"
                  onClick={() => setDecision({ ...decision, declined: false })}>Revoir cette offre</button>
              ) : (
                <div className="flex flex-wrap gap-x-4">
                  <button type="button" className="min-h-11 font-semibold underline disabled:opacity-60"
                    disabled={!transactionPreview} onClick={() => {
                      setDecision({ ...decision, accepted: terms })
                      setDraft({ ...draft, originalRate: current, originalVersion: version })
                      setForm(old => ({ ...old, transactionPin: '' }))
                      mutation.reset()
                    }}>Accepter le nouveau taux</button>
                  <button type="button" className="min-h-11 underline" onClick={() => {
                    setDecision({ ...decision, accepted: undefined, declined: true })
                    setForm(old => ({ ...old, transactionPin: '' }))
                  }}>Renoncer à cette offre</button>
                </div>
              )}
            </div>
          ) : null}
        </FieldSlot>
        <FieldSlot column="secondary" desktopClassName="md:col-start-2 md:row-start-4">
          <TextField
            label="Note"
            onChange={(value) => setForm((current) => ({ ...current, note: value }))}
            value={form.note}
          />
        </FieldSlot>
        <FieldSlot column="primary" desktopClassName="md:col-start-1 md:row-start-4">
          <PinField
            disabled={!exchangeRate || review}
            onChange={(value) => setForm((current) => ({ ...current, transactionPin: value }))}
            value={form.transactionPin}
          />
        </FieldSlot>
        <FieldSlot column="secondary" desktopClassName="md:col-start-2 md:row-start-5">
          <SegmentedChoice
            label="Devise saisie"
            onChange={value => updateQuote({ inputCurrency: value as QuoteDraft['inputCurrency'] })}
            options={[
              { label: 'GNF', value: 'GNF' },
              { label: 'FCFA', value: 'FCFA' },
            ]}
            value={draft.inputCurrency}
          />
        </FieldSlot>
        <FormFeedback
          error={formError ?? (rateMissing && rateQuery.data ? 'Offre indisponible. Actualisez le taux de cette entreprise.' :
            rateMissing ? CORRESPONDENT_RATE_MISSING_MESSAGE : null)}
        />
        <SubmitButton disabled={intent.blocked || intent.busy || verifying || !exchangeRate || review || (!form.transactionPin && !intent.unresolved)}>
          {intent.busy || verifying ? 'Traitement en cours…' : intent.unresolved
            ? 'Réessayer avec la même intention' : CORRESPONDENT_UI_TEXT.createTransaction}
        </SubmitButton>
      </form>
      ) : null}
    </section>
  )
}

function paymentIdentity(tx: CorrespondentTransaction) {
  return JSON.stringify([tx.id, tx.confirmationVersion, tx.transactionCode, tx.beneficiaryName, tx.beneficiaryPhone,
    tx.payoutAmount, tx.payoutCurrency, tx.status])
}

function PayByCodeSection({ scope }: { scope: string }) {
  const { state } = useLocation()
  const initialCode: string = typeof state?.lookupCode === 'string' ? state.lookupCode : ''
  const [codeInput, setCodeInput] = useState(initialCode)
  const [lookupCode, setLookupCode] = useState(initialCode)
  const transactionQuery = useCorrespondentTransaction(lookupCode, Boolean(lookupCode), scope)
  const { error, isFetching } = transactionQuery
  // A fresh verification must not keep a cached payment or its PIN on screen.
  const transaction = error || isFetching ? undefined : transactionQuery.data

  const onLookup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const code = codeInput.trim()
    if (!code || isFetching || (code === lookupCode && isRateLimited(error))) return
    if (code === lookupCode) {
      void transactionQuery.refetch({ cancelRefetch: false })
    } else {
      setLookupCode(code)
    }
  }

  return (
    <section className="space-y-4">
      <form className="co-panel co-lookup" onSubmit={onLookup}>
        <div className="co-intro">
          <span><ScanLine size={22} /></span>
          <div>
            <PanelTitle>Payer par code</PanelTitle>
            <p>Recherchez une transaction pour la régler ou retrouver son reçu.</p>
          </div>
        </div>
        <TextField
          inputId="code-de-transaction"
          label={CORRESPONDENT_UI_TEXT.transactionCode}
          onChange={(code) => {
            setCodeInput(code)
            setLookupCode('')
          }}
          required
          value={codeInput}
        />
        <SubmitButton disabled={!codeInput.trim() || isFetching || isRateLimited(error)}>
          <Search size={17} />
          {isFetching ? 'Recherche…' : lookupCode ? 'Rechercher à nouveau' : 'Rechercher'}
        </SubmitButton>
      </form>
      <span role="status" className="sr-only">{isFetching ? 'Recherche en cours…' : transaction ? 'Transaction trouvée.' : ''}</span>
      {isRateLimited(error) ? (
        <ReadFailure error={error} label="Recherche indisponible" busy={isFetching}
          retry={() => transactionQuery.refetch({ cancelRefetch: false })} />
      ) : !isFetching && error && <FormFeedback error={getCorrespondentLookupErrorMessage(error)} />}
      {transaction && lookupCode && codeInput.trim() === lookupCode ? (
        <PaymentResult key={paymentIdentity(transaction)} transaction={transaction} />
      ) : null}
    </section>
  )
}

export function PaymentResult({ transaction }: { transaction: CorrespondentTransaction }) {
  const { transactionPin, enterPin, resetPin } = useConfirmationPin()
  const { confirmationVersion } = transaction
  const [success, setSuccess] = useState<string | null>(null)
  const payTransaction = usePayCorrespondentTransactionByCode()

  const onPay = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    if (transaction.status !== 'pending' || !confirmationVersion || !transactionPin || payTransaction.isPending) {
      return
    }

    payTransaction.reset()
    setSuccess(null)

    try {
      await payTransaction.mutateAsync({
        code: transaction.transactionCode,
        payload: { transactionPin, confirmationVersion },
      })
      resetPin()
      setSuccess(CORRESPONDENT_UI_TEXT.paidByCode)
    } catch (error) {
      resetPin(error)
    }
  }

  return (
    <OperationReview
      transaction={transaction}
      authorization={
        <form className="grid gap-4" onSubmit={onPay}>
          <p className="co-hint">Vérifiez le nom du bénéficiaire et le montant avant de saisir votre PIN.</p>
          <PinField onChange={enterPin} value={transactionPin} />
          <SubmitButton disabled={!confirmationVersion || payTransaction.isPending || !transactionPin}>
            <ShieldCheck size={18} />
            {payTransaction.isPending ? 'Paiement en cours…' : 'Confirmer le paiement'}
          </SubmitButton>
          <FormFeedback error={payTransaction.error} success={success} />
        </form>
      }
    >
      <Detail label="Bénéficiaire" value={transaction.beneficiaryName} />
      <Detail label="Correspondant" value={correspondentLabel(transaction)} />
      <Detail label="Fonds détenus" value={formatCorrespondentAmount(transaction.amount, transaction.currency)} />
      {getTransactionRateLabel(transaction) ? (
        <Detail label="Taux utilisé" value={getTransactionRateLabel(transaction)} />
      ) : null}
      <Detail label="Créée le" value={formatDateTime(transaction.createdAt)} />
      {transaction.paidAt && <Detail label="Payée le" value={formatDateTime(transaction.paidAt)} />}
      {transaction.cancelReason && <Detail label="Motif d’annulation" value={transaction.cancelReason} />}
    </OperationReview>
  )
}

export function TransactionsSection({
  correspondents,
  filters,
  isManager,
  onFiltersChange,
  skipResults,
  transactions,
}: {
  correspondents: CorrespondentSummary[]
  filters: TransactionFilters
  isManager: boolean
  onFiltersChange: (filters: TransactionFilters) => void
  skipResults?: boolean
  transactions: CorrespondentTransaction[]
}) {
  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(
    transactions[0]?.id ?? null,
  )
  function showDetails(id: string) {
    setSelectedTransactionId(id)
    requestAnimationFrame(() => {
      const panel = document.getElementById('transaction-detail')
      panel?.focus({ preventScroll: true })
      panel?.scrollIntoView?.({ block: 'start' })
    })
  }
  const selectedTransaction =
    transactions.find((transaction) => transaction.id === selectedTransactionId) ??
    transactions[0] ??
    null

  return (
    <section className="space-y-4">
      <div className={`co-panel co-filters grid gap-3 ${isManager ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
        <TextField
          label="Rechercher par code ou bénéficiaire"
          onChange={(search) => onFiltersChange({ ...filters, search })}
          value={filters.search}
        />
        <TransactionStatusSelect
          onChange={(status) => onFiltersChange({ ...filters, status })}
          value={filters.status}
        />
        {isManager ? (
          <TransactionCorrespondentFilter
            correspondents={correspondents}
            onChange={(correspondentMembershipId) =>
              onFiltersChange({ ...filters, correspondentMembershipId })
            }
            value={filters.correspondentMembershipId}
          />
        ) : null}
      </div>

      {skipResults ? null : transactions.length === 0 ? (
        <StateMessage title="Aucune transaction">Aucun élément à afficher.</StateMessage>
      ) : (
        <div
          className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(320px,380px)]"
          data-transaction-list="true"
        >
          <div className="self-start overflow-hidden rounded border border-slate-200 bg-white">
            {transactions.map((transaction) => {
              const isSelected = transaction.id === selectedTransaction?.id

              return (
                <article
                  className={`border-b border-slate-100 last:border-b-0 ${
                    isSelected ? 'bg-slate-50' : 'bg-white'
                  }`}
                  data-transaction-card="true"
                  key={transaction.id}
                >
                  <div className="flex items-stretch gap-2 p-3 sm:p-4">
                    <button
                      aria-pressed={isSelected}
                      className="grid min-w-0 flex-1 gap-3 text-left sm:grid-cols-[105px_minmax(0,1fr)_auto] sm:items-center"
                      onClick={() => showDetails(transaction.id)}
                      type="button"
                    >
                      <span className="text-xs text-slate-500">
                        {formatDateTime(transaction.createdAt)}
                      </span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-950">
                          {transaction.beneficiaryName}
                        </span>
                        <span className="block text-xs text-slate-600">
                          {transaction.transactionCode} ·{' '}
                          {correspondentLabel(transaction)}
                        </span>
                      </span>
                      <span className="sm:text-right">
                        <span className="block text-sm font-semibold text-slate-950">
                          {formatCorrespondentAmount(
                            transaction.payoutAmount,
                            transaction.payoutCurrency,
                          )}
                        </span>
                        <span className="mt-1 inline-flex">
                          <OperationStatus status={transaction.status}>
                            {getTransactionStatusLabel(transaction.status)}
                          </OperationStatus>
                        </span>
                      </span>
                    </button>
                    {isManager && transaction.status === 'pending' ? (
                      <button
                        className="self-center rounded border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                        onClick={() => showDetails(transaction.id)}
                        type="button"
                      >
                        Payer
                      </button>
                    ) : null}
                  </div>
                </article>
              )
            })}
          </div>

          {selectedTransaction ? (
            <TransactionDetailPanel
              key={paymentIdentity(selectedTransaction)}
              isManager={isManager}
              transaction={selectedTransaction}
            />
          ) : null}
        </div>
      )}
    </section>
  )
}

function TransactionStatusSelect({
  onChange,
  value,
}: {
  onChange: (value: TransactionFilters['status']) => void
  value: TransactionFilters['status']
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      Statut
      <select
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900"
        onChange={(event) =>
          onChange(event.target.value as TransactionFilters['status'])
        }
        value={value}
      >
        <option value="">Tous les statuts</option>
        <option value="pending">En attente de paiement</option>
        <option value="paid">Bénéficiaire payé</option>
        <option value="canceled">Annulée</option>
      </select>
    </label>
  )
}

function TransactionCorrespondentFilter({
  correspondents,
  onChange,
  value,
}: {
  correspondents: CorrespondentSummary[]
  onChange: (value: string) => void
  value: string
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      Filtrer par correspondant
      <select
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        <option value="">Tous les correspondants</option>
        {correspondents.map((correspondent) => (
          <option key={correspondent.membershipId} value={correspondent.membershipId}>
            {correspondentLabel(correspondent)}
          </option>
        ))}
      </select>
    </label>
  )
}

function TransactionDetailPanel({
  isManager,
  transaction,
}: {
  isManager: boolean
  transaction: CorrespondentTransaction
}) {
  return (
    <aside
      className="space-y-5 border-t border-slate-200 pt-5 xl:sticky xl:top-4 xl:self-start xl:border-l xl:border-t-0 xl:pl-5 xl:pt-0"
      id="transaction-detail"
      tabIndex={-1}
      data-transaction-detail="true"
    >
      <div>
        <p className="text-xs font-semibold uppercase text-slate-500">
          Détails de la transaction
        </p>
        <h2 className="mt-1 text-lg font-semibold text-slate-950">
          {transaction.transactionCode}
        </h2>
        <div className="mt-2">
          <OperationStatus status={transaction.status}>{getTransactionStatusLabel(transaction.status)}</OperationStatus>
        </div>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-1">
        <Detail label="Bénéficiaire" value={transaction.beneficiaryName} />
        <Detail
          label="Correspondant"
          value={correspondentLabel(transaction)}
        />
        <Detail
          label={getPayoutAmountLabel(transaction.status)}
          value={formatCorrespondentAmount(
            transaction.payoutAmount,
            transaction.payoutCurrency,
          )}
        />
        <Detail
          label="Fonds détenus"
          value={formatCorrespondentAmount(transaction.amount, transaction.currency)}
        />
        <Detail
          label="Taux appliqué"
          value={getTransactionRateLabel(transaction) ?? 'Non renseigné'}
        />
        <Detail label="Créée le" value={formatDateTime(transaction.createdAt)} />
        {transaction.createdByName ? (
          <Detail label="Créée par" value={transaction.createdByName} />
        ) : null}
        {transaction.paidAt ? (
          <Detail label="Payée le" value={formatDateTime(transaction.paidAt)} />
        ) : null}
        {transaction.paidByName ? (
          <Detail label="Payée par" value={transaction.paidByName} />
        ) : null}
        {transaction.canceledAt ? (
          <Detail label="Annulée le" value={formatDateTime(transaction.canceledAt)} />
        ) : null}
        {transaction.note ? <Detail label="Note" value={transaction.note} /> : null}
        {transaction.cancelReason ? (
          <Detail label="Motif d’annulation" value={transaction.cancelReason} />
        ) : null}
      </dl>

      <p className="text-sm text-slate-600">
        {getTransactionStatusMessage(transaction.status)}
      </p>

      {isManager ? <ReceiptActions transaction={transaction} /> : null}
      {transaction.status === 'pending' ? (
        <div className="grid gap-3">
          {isManager ? <PayTransactionForm transaction={transaction} /> : null}
          <SecondaryAction label="Demander une modification">
            <RequestTransactionModificationForm transaction={transaction} />
          </SecondaryAction>
          <SecondaryAction label="Annuler la transaction" danger>
            <CancelTransactionForm transaction={transaction} />
          </SecondaryAction>
        </div>
      ) : null}
    </aside>
  )
}

function PayTransactionForm({
  transaction,
}: {
  transaction: CorrespondentTransaction
}) {
  const payById = usePayCorrespondentTransactionById()
  const { transactionPin, enterPin, resetPin } = useConfirmationPin()
  const { confirmationVersion } = transaction
  const [success, setSuccess] = useState<string | null>(null)

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!confirmationVersion || !transactionPin || payById.isPending) return
    payById.reset()
    setSuccess(null)

    try {
      await payById.mutateAsync({
        id: transaction.id,
        payload: { transactionPin, confirmationVersion },
      })
      resetPin()
      setSuccess('Bénéficiaire payé.')
    } catch (error) {
      resetPin(error)
    }
  }

  return (
    <form className="grid gap-3 rounded border border-slate-100 bg-slate-50 p-3" onSubmit={onSubmit}>
      <p className="text-sm font-semibold text-slate-900">Paiement de la transaction</p>
      <PinField onChange={enterPin} value={transactionPin} />
      <SubmitButton disabled={!confirmationVersion || payById.isPending || !transactionPin}>
        Confirmer le paiement
      </SubmitButton>
      <FormFeedback error={payById.error} success={success} />
    </form>
  )
}

function CancelTransactionForm({
  transaction,
}: {
  transaction: CorrespondentTransaction
}) {
  const cancelTransaction = useCancelCorrespondentTransaction()
  const [reason, setReason] = useState('')
  const [transactionPin, setTransactionPin] = useState('')
  const [success, setSuccess] = useState<string | null>(null)

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    cancelTransaction.reset()
    setSuccess(null)

    try {
      const payload = {
        reason: optionalString(reason),
        transactionPin,
      }
      await cancelTransaction.mutateAsync({
        code: transaction.transactionCode,
        payload,
      })
      setReason('')
      setTransactionPin('')
      setSuccess('Transaction annulée.')
    } catch {
      setTransactionPin('')
    }
  }

  return (
    <form className="grid gap-3 rounded border border-slate-100 bg-slate-50 p-3" onSubmit={onSubmit}>
      <p className="text-sm font-semibold text-slate-900">Annulation de la transaction</p>
      <TextField label="Motif" onChange={setReason} value={reason} />
      <PinField onChange={setTransactionPin} value={transactionPin} />
      <SubmitButton disabled={cancelTransaction.isPending || !transactionPin}>
        Confirmer l’annulation
      </SubmitButton>
      <FormFeedback error={cancelTransaction.error} success={success} />
    </form>
  )
}

function RequestTransactionModificationForm({
  transaction,
}: {
  transaction: CorrespondentTransaction
}) {
  const requestModification = useRequestCorrespondentTransactionModification()
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [success, setSuccess] = useState<string | null>(null)
  const parsedAmount = parseCorrespondentAmountInput(amount)

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    requestModification.reset()
    setSuccess(null)

    if (!parsedAmount.amount) {
      return
    }

    try {
      await requestModification.mutateAsync({
        id: transaction.id,
        payload: {
          requestedValues: { payoutAmount: parsedAmount.amount },
          reason: optionalString(reason),
        },
      })
      setAmount('')
      setReason('')
      setSuccess('Demande de modification envoyée.')
    } catch {
      // Mutation feedback is rendered below.
    }
  }

  return (
    <form className="grid gap-3 rounded border border-slate-100 bg-slate-50 p-3" onSubmit={onSubmit}>
      <p className="text-sm font-semibold text-slate-900">Demande de modification</p>
      <TextField
        error={amount && !parsedAmount.amount ? CORRESPONDENT_AMOUNT_INTEGER_MESSAGE : null}
        inputMode="numeric"
        label="Nouveau montant à payer"
        onChange={setAmount}
        required
        value={amount}
      />
      <TextField label="Motif" onChange={setReason} required value={reason} />
      <SubmitButton
        disabled={requestModification.isPending || !parsedAmount.amount || !reason.trim()}
      >
        Envoyer la demande
      </SubmitButton>
      <FormFeedback error={requestModification.error} success={success} />
    </form>
  )
}

function CreateWithdrawalSection({
  correspondents,
  refresh,
}: {
  correspondents: CorrespondentSummary[]
  refresh?: () => void
}) {
  const [search, setSearch] = useState('')
  const [choice, setChoice] = useState<string | null>(null)
  const [form, setForm] = useState({
    amount: '',
    beneficiaryName: '',
    beneficiaryPhone: '',
    note: '',
    transactionPin: '',
  })
  const [amountTouched, setAmountTouched] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const { intent, mutation } = useCreateCorrespondentWithdrawal(() => {
    setForm({ amount: '', beneficiaryName: '', beneficiaryPhone: '', note: '', transactionPin: '' })
    setAmountTouched(false)
    setSubmitted(false)
  })
  // Only auto-select an initially unique account. Filtering or a refresh must
  // never silently replace the destination on a partially completed form.
  const matches = filterCorrespondents(correspondents, search)
  const selected = choice ?? getAutoSelectedCorrespondentId({ correspondents })
  const candidate = getCorrespondentById(matches, selected)
  // Never authorize an ambiguous legacy choice or a duplicate public reference.
  const ambiguous = candidate && correspondents.some(other =>
    other.membershipId !== candidate.membershipId &&
    (candidate.partnerReference
      ? candidate.partnerReference === other.partnerReference
      : correspondentLabel(candidate) === correspondentLabel(other)),
  )
  const correspondent = ambiguous ? null : candidate
  const choose = (id: string) => {
    setChoice(id)
    setForm(current => ({ ...current, transactionPin: '' }))
  }
  const parsedAmount = parseCorrespondentAmountInput(form.amount)
  const warning = getWithdrawalWarning({
    amount: parsedAmount.amount,
    correspondent,
  })
  const showAmountError = amountTouched || submitted
  const visibleAmountError = showAmountError ? parsedAmount.error : null

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (intent.blocked || intent.busy || !form.transactionPin) return
    setForm(current => ({ ...current, transactionPin: '' }))
    setSubmitted(true)
    mutation.reset()

    if (!correspondent) {
      return
    }

    if (parsedAmount.error || !parsedAmount.amount) {
      return
    }

    const fields = {
      amount: parsedAmount.amount,
      beneficiaryName: form.beneficiaryName.trim(),
      beneficiaryPhone: optionalString(form.beneficiaryPhone),
      correspondentMembershipId: correspondent.membershipId,
      currency: correspondent.currency,
      note: optionalString(form.note),
    }
    await intent.submit(fields, idempotencyKey =>
      mutation.mutateAsync({ ...fields, idempotencyKey, transactionPin: form.transactionPin }),
    )
  }

  return (
    <section className="co-panel co-request space-y-4">
      <PanelTitle>{CORRESPONDENT_UI_TEXT.makeWithdrawal}</PanelTitle>
      <p className="co-hint">Le correspondant confirme le retrait avant la remise des fonds. La demande ne bloque aucun montant.</p>
      <FinancialIntentNotice
        intent={intent}
        rejectionMessage={mutation.error ? getCorrespondentErrorMessage(mutation.error) : null}
      />
      {intent.result ? (
        <WithdrawalSuccessCard
          correspondent={getCorrespondentById(correspondents, intent.result.correspondentMembership)}
          withdrawal={intent.result}
        />
      ) : null}
      {intent.status !== 'confirmed' ? (
      <form
        className="grid gap-4 md:grid-cols-2"
        inert={intent.busy || intent.blocked}
        onChangeCapture={() => { if (choice === null) setChoice(selected) }}
        onSubmit={onSubmit}
      >
        <label className="block text-sm font-medium text-slate-700">
          Rechercher un correspondant
          <input
            type="search"
            autoComplete="off"
            className="mt-1 h-11 w-full px-3"
            placeholder="Nom ou référence PT"
            value={search}
            onChange={event => {
              setSearch(event.target.value)
              choose('')
            }}
          />
        </label>
        <CorrespondentSelect
          correspondents={matches}
          onChange={choose}
          value={candidate?.membershipId ?? ''}
        />
        {refresh && matches.length === 0 && <p role="status">Aucun correspondant trouvé.</p>}
        {ambiguous && <p role="alert">Compte ambigu. Faites vérifier la référence avant de continuer.</p>}
        {mutation.isError && refresh && (
          <button type="button" className="min-h-11 text-left text-sm underline"
            onClick={() => { choose(''); refresh() }}>
            Actualiser les correspondants
          </button>
        )}
        {correspondent ? (
          <ReadOnlyField
            label={`Disponible chez ${correspondentLabel(correspondent)}`}
            value={formatCorrespondentAmount(
              correspondent.balance,
              correspondent.currency,
            )}
          />
        ) : null}
        <TextField
          error={visibleAmountError}
          inputMode="numeric"
          label="Montant à retirer"
          onBlur={() => setAmountTouched(true)}
          onChange={(value) => {
            setAmountTouched(true)
            setForm((current) => ({ ...current, amount: value }))
          }}
          required
          value={form.amount}
        />
        <TextField
          label="Bénéficiaire"
          onChange={(value) => setForm((current) => ({ ...current, beneficiaryName: value }))}
          required
          value={form.beneficiaryName}
        />
        <TextField
          label="Téléphone du bénéficiaire"
          onChange={(value) => setForm((current) => ({ ...current, beneficiaryPhone: value }))}
          value={form.beneficiaryPhone}
        />
        <TextField
          label="Note"
          onChange={(value) => setForm((current) => ({ ...current, note: value }))}
          value={form.note}
        />
        <PinField
          onChange={(value) => setForm((current) => ({ ...current, transactionPin: value }))}
          value={form.transactionPin}
        />
        <FormFeedback error={warning} />
        <SubmitButton
          disabled={
            intent.blocked || intent.busy ||
            !correspondent ||
            !parsedAmount.amount ||
            !form.transactionPin
          }
        >
          {intent.busy ? 'Traitement en cours…' : intent.unresolved
            ? 'Réessayer avec la même intention' : CORRESPONDENT_UI_TEXT.makeWithdrawal}
        </SubmitButton>
      </form>
      ) : null}
    </section>
  )
}

function WithdrawalsSection({
  isManager,
  withdrawals,
}: {
  isManager: boolean
  withdrawals: CorrespondentWithdrawal[]
}) {
  if (withdrawals.length === 0) {
    return <StateMessage title="Aucun retrait">Aucun élément à afficher.</StateMessage>
  }

  return (
    <section className="co-withdrawals grid gap-3">
      {withdrawals.map((withdrawal) => (
        <article
          className="rounded border border-slate-200 bg-white p-4 shadow-sm"
          key={withdrawal.id}
        >
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-950">
                {getWithdrawalReference(withdrawal) || 'Référence indisponible'}
              </p>
              <p className="text-sm text-slate-600">
                Demandé le {formatDateTime(withdrawal.createdAt)}
                {withdrawal.createdByName && ' par ' + withdrawal.createdByName}
              </p>
              <p className="text-sm text-slate-600">
                {withdrawal.beneficiaryName} ·{' '}
                {correspondentLabel(withdrawal)}
              </p>
            </div>
            <div className="text-left md:text-right">
              <p className="text-sm font-medium text-slate-950">
                {formatCorrespondentAmount(withdrawal.amount, withdrawal.currency)}
              </p>
              <OperationStatus status={withdrawal.status}>{getWithdrawalStatusLabel(withdrawal.status)}</OperationStatus>
            </div>
          </div>
          {withdrawal.status === 'pending' && isManager ? (
            <SecondaryAction label="Annuler le retrait" danger>
              <CancelWithdrawalForm withdrawal={withdrawal} />
            </SecondaryAction>
          ) : null}
          {withdrawal.status === 'pending' && !isManager ? (
            <ConfirmWithdrawalForm
              key={withdrawal.confirmationVersion}
              withdrawal={withdrawal}
            />
          ) : null}
          {withdrawal.status === 'pending' ? (
            <SecondaryAction label="Demander une modification">
              <RequestWithdrawalModificationForm withdrawal={withdrawal} />
            </SecondaryAction>
          ) : null}
        </article>
      ))}
    </section>
  )
}

function ConfirmWithdrawalForm({
  withdrawal,
}: {
  withdrawal: CorrespondentWithdrawal
}) {
  const confirmWithdrawal = useConfirmCorrespondentWithdrawal()
  const confirmWithdrawalById = useConfirmCorrespondentWithdrawalById()
  const { transactionPin, enterPin, resetPin } = useConfirmationPin()
  const { confirmationVersion } = withdrawal
  const [success, setSuccess] = useState<string | null>(null)

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!confirmationVersion || !transactionPin || confirmWithdrawal.isPending || confirmWithdrawalById.isPending) return
    confirmWithdrawal.reset()
    confirmWithdrawalById.reset()
    setSuccess(null)

    try {
      if (withdrawal.deliveryCode) {
        await confirmWithdrawal.mutateAsync({
          code: withdrawal.deliveryCode,
          payload: { transactionPin, confirmationVersion },
        })
      } else {
        await confirmWithdrawalById.mutateAsync({
          id: withdrawal.id,
          payload: { transactionPin, confirmationVersion },
        })
      }
      resetPin()
      setSuccess(CORRESPONDENT_UI_TEXT.withdrawalConfirmed)
    } catch (error) {
      resetPin(error)
    }
  }

  return (
    <form className="mt-4 grid gap-3 md:grid-cols-3" onSubmit={onSubmit}>
      <p className="text-sm text-slate-700 md:col-span-3">Attendez la confirmation du retrait avant de remettre les fonds.</p>
      <PinField onChange={enterPin} value={transactionPin} />
      <SubmitButton
        disabled={
          !confirmationVersion ||
          confirmWithdrawal.isPending ||
          confirmWithdrawalById.isPending ||
          !transactionPin
        }
      >
        {CORRESPONDENT_UI_TEXT.confirmWithdrawal}
      </SubmitButton>
      <FormFeedback
        error={confirmWithdrawal.error ?? confirmWithdrawalById.error}
        success={success}
      />
    </form>
  )
}

function CancelWithdrawalForm({
  withdrawal,
}: {
  withdrawal: CorrespondentWithdrawal
}) {
  const cancelWithdrawal = useCancelCorrespondentWithdrawal()
  const cancelWithdrawalById = useCancelCorrespondentWithdrawalById()
  const [reason, setReason] = useState('')
  const [transactionPin, setTransactionPin] = useState('')
  const [success, setSuccess] = useState<string | null>(null)

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    cancelWithdrawal.reset()
    cancelWithdrawalById.reset()
    setSuccess(null)

    try {
      const payload = {
        reason: optionalString(reason),
        transactionPin,
      }
      if (withdrawal.deliveryCode) {
        await cancelWithdrawal.mutateAsync({
          code: withdrawal.deliveryCode,
          payload,
        })
      } else {
        await cancelWithdrawalById.mutateAsync({
          id: withdrawal.id,
          payload,
        })
      }
      setReason('')
      setTransactionPin('')
      setSuccess('Retrait annulé.')
    } catch {
      setTransactionPin('')
    }
  }

  return (
    <form className="mt-4 grid gap-3 md:grid-cols-3" onSubmit={onSubmit}>
      <TextField label="Motif" onChange={setReason} value={reason} />
      <PinField onChange={setTransactionPin} value={transactionPin} />
      <SubmitButton
        disabled={
          cancelWithdrawal.isPending ||
          cancelWithdrawalById.isPending ||
          !transactionPin
        }
      >
        Confirmer l’annulation
      </SubmitButton>
      <FormFeedback
        error={cancelWithdrawal.error ?? cancelWithdrawalById.error}
        success={success}
      />
    </form>
  )
}

function RequestWithdrawalModificationForm({
  withdrawal,
}: {
  withdrawal: CorrespondentWithdrawal
}) {
  const requestModification = useRequestCorrespondentWithdrawalModification()
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [success, setSuccess] = useState<string | null>(null)
  const parsedAmount = parseCorrespondentAmountInput(amount)

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    requestModification.reset()
    setSuccess(null)

    if (!parsedAmount.amount) {
      return
    }

    try {
      await requestModification.mutateAsync({
        id: withdrawal.id,
        payload: {
          requestedValues: { amount: parsedAmount.amount },
          reason: optionalString(reason),
        },
      })
      setAmount('')
      setReason('')
      setSuccess('Demande de modification envoyée.')
    } catch {
      // Mutation feedback is rendered below.
    }
  }

  return (
    <form className="mt-4 grid gap-3 rounded border border-slate-100 bg-slate-50 p-3 md:grid-cols-3" onSubmit={onSubmit}>
      <p className="text-sm font-semibold text-slate-900 md:col-span-3">
        Demande de modification
      </p>
      <TextField
        error={amount && !parsedAmount.amount ? CORRESPONDENT_AMOUNT_INTEGER_MESSAGE : null}
        inputMode="numeric"
        label="Nouveau montant"
        onChange={setAmount}
        required
        value={amount}
      />
      <TextField label="Motif" onChange={setReason} required value={reason} />
      <SubmitButton
        disabled={requestModification.isPending || !parsedAmount.amount || !reason.trim()}
      >
        Envoyer la demande
      </SubmitButton>
      <FormFeedback error={requestModification.error} success={success} />
    </form>
  )
}

function ModificationRequestsSection({
  isManager,
  requests,
}: {
  isManager: boolean
  requests: CorrespondentModificationRequest[]
}) {
  if (requests.length === 0) {
    return (
      <StateMessage title="Aucune modification">
        Aucune demande de modification à afficher.
      </StateMessage>
    )
  }

  return (
    <section className="grid gap-3">
      {requests.map((request) => (
        <article
          className="rounded border border-slate-200 bg-white p-4 shadow-sm"
          key={request.id}
        >
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <p className="text-sm font-semibold text-slate-950">
                {request.targetType === 'collection' ? 'Transaction' : 'Retrait'} ·{' '}
                {getModificationStatusLabel(request.status)}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Demandé par {request.initiatedByName ?? 'Utilisateur'} le{' '}
                {formatDateTime(request.createdAt)}
              </p>
            </div>
            <OperationStatus status={request.status}>{getModificationStatusLabel(request.status)}</OperationStatus>
          </div>
          <dl className="mt-4 grid gap-3 text-sm md:grid-cols-2">
            <Detail
              label="Anciennes valeurs"
              value={formatModificationValues(request.oldValues)}
            />
            <Detail
              label="Valeurs demandées"
              value={formatModificationValues(request.requestedValues)}
            />
            <Detail label="Motif" value={request.reason ?? 'Non renseigné'} />
            <Detail label="Cible" value={request.targetId} />
            {request.decisionReason ? (
              <Detail label="Décision" value={request.decisionReason} />
            ) : null}
          </dl>
          {isManager && request.status === 'pending' ? (
            <ModificationDecisionForm request={request} />
          ) : null}
        </article>
      ))}
    </section>
  )
}

function ModificationDecisionForm({
  request,
}: {
  request: CorrespondentModificationRequest
}) {
  const approveRequest = useApproveCorrespondentModificationRequest()
  const rejectRequest = useRejectCorrespondentModificationRequest()
  const [transactionPin, setTransactionPin] = useState('')
  const [reason, setReason] = useState('')
  const [success, setSuccess] = useState<string | null>(null)

  const decide = async (decision: 'approve' | 'reject') => {
    const mutation = decision === 'approve' ? approveRequest : rejectRequest
    approveRequest.reset()
    rejectRequest.reset()
    setSuccess(null)

    try {
      await mutation.mutateAsync({
        id: request.id,
        payload: {
          transactionPin,
          reason: optionalString(reason),
        },
      })
      setTransactionPin('')
      setReason('')
      setSuccess(
        decision === 'approve'
          ? 'Modification approuvée.'
          : 'Modification rejetée.',
      )
    } catch {
      setTransactionPin('')
    }
  }

  return (
    <div className="mt-4 grid gap-3 rounded border border-slate-100 bg-slate-50 p-3 md:grid-cols-3">
      <TextField label="Motif de la décision" onChange={setReason} value={reason} />
      <PinField onChange={setTransactionPin} value={transactionPin} />
      <div className="flex flex-col gap-2 sm:flex-row md:self-end">
        <button
          className="h-10 rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={approveRequest.isPending || rejectRequest.isPending || !transactionPin}
          onClick={() => void decide('approve')}
          type="button"
        >
          Approuver
        </button>
        <button
          className="h-10 rounded border border-red-200 px-4 text-sm font-medium text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={approveRequest.isPending || rejectRequest.isPending || !transactionPin}
          onClick={() => void decide('reject')}
          type="button"
        >
          Rejeter
        </button>
      </div>
      <FormFeedback
        error={approveRequest.error ?? rejectRequest.error}
        success={success}
      />
    </div>
  )
}

export function WithdrawalSuccessCard({
  correspondent,
  withdrawal,
}: {
  correspondent: CorrespondentSummary | null
  withdrawal: CorrespondentWithdrawal
}) {
  return (
    <section role="status" className="rounded border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
      <p className="font-semibold">
        {withdrawal.status === 'pending'
          ? 'Demande de retrait enregistrée. Le solde sera vérifié de nouveau et débité à la confirmation.'
          : getWithdrawalStatusLabel(withdrawal.status)}
      </p>
      <dl className="mt-3 grid gap-2 md:grid-cols-2">
        <Detail
          label="Référence du retrait"
          value={getWithdrawalReference(withdrawal) || 'Référence indisponible'}
        />
        <Detail
          label="Correspondant"
          value={correspondentLabel(correspondent ?? withdrawal)}
        />
        <Detail label="Bénéficiaire" value={withdrawal.beneficiaryName} />
        <Detail
          label="Montant à retirer"
          value={formatCorrespondentAmount(withdrawal.amount, withdrawal.currency)}
        />
        <Detail label="Statut" value={getWithdrawalStatusLabel(withdrawal.status)} />
      </dl>
    </section>
  )
}

function TransactionSuccessCard({
  transaction,
}: {
  transaction: CorrespondentTransaction
}) {
  const copyCode = async () => {
    await navigator.clipboard?.writeText(transaction.transactionCode)
  }

  return (
    <section role="status" className="rounded border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
      <p className="font-semibold">Transaction créée</p>
      <dl className="mt-3 grid gap-2 md:grid-cols-2">
        <Detail
          label={CORRESPONDENT_UI_TEXT.transactionCode}
          value={transaction.transactionCode}
        />
        <Detail label="Bénéficiaire" value={transaction.beneficiaryName} />
        <Detail label={getPayoutAmountLabel(transaction.status)} value={formatCorrespondentAmount(transaction.payoutAmount, transaction.payoutCurrency)} />
        <Detail label="Fonds détenus" value={formatCorrespondentAmount(transaction.amount, transaction.currency)} />
        <Detail label="Statut" value={getTransactionStatusLabel(transaction.status)} />
      </dl>
      <p className="mt-3">{getTransactionStatusMessage(transaction.status)}</p>
      <button
        className="mt-3 h-9 rounded border border-emerald-300 px-3 text-sm font-medium text-emerald-900 transition hover:bg-emerald-100"
        onClick={() => void copyCode()}
        type="button"
      >
        Copier le code
      </button>
    </section>
  )
}

function TransactionPinRequiredCard({
  actionLabel,
  description,
  onConfigure,
  title,
}: {
  actionLabel: string
  description: string
  onConfigure: () => void
  title: string
}) {
  return (
    <section className="rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-2">{description}</p>
      <button
        className="mt-3 h-9 rounded bg-amber-900 px-3 text-sm font-medium text-white transition hover:bg-amber-800"
        onClick={onConfigure}
        type="button"
      >
        {actionLabel}
      </button>
    </section>
  )
}

function CorrespondentSelect({
  correspondents,
  onChange,
  value,
}: {
  correspondents: CorrespondentSummary[]
  onChange: (value: string) => void
  value: string
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      Correspondant
      <select
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        <option value="">Sélectionner</option>
        {correspondents.map((correspondent) => {
          const identity = getCorrespondentVisibleIdentity(correspondent)

          return (
            <option key={correspondent.membershipId} value={correspondent.membershipId}>
              {identity.secondary && identity.secondary + ' · '}{correspondent.currency} · {identity.primary}
            </option>
          )
        })}
      </select>
    </label>
  )
}

function TabList({
  activeTab,
  onTabChange,
  tabs,
}: {
  activeTab: CorrespondentTab
  onTabChange: (tab: CorrespondentTab) => void
  tabs: readonly { label: string; value: CorrespondentTab }[]
}) {
  const icons = {
    overview: LayoutGrid,
    'pay-by-code': ScanLine,
    transactions: ArrowLeftRight,
    'my-transactions': ArrowLeftRight,
    'create-withdrawal': ArrowDownToLine,
    withdrawals: ListChecks,
    'my-withdrawals': ListChecks,
    'create-transaction': ArrowLeftRight,
    'modification-requests': PenLine,
  }
  return (
    <nav className="co-tabs" aria-label="Opérations des correspondants">
      {tabs.map(({ label, value }) => {
        const Icon = icons[value]
        return (
          <button
            key={value}
            aria-pressed={activeTab === value}
            onClick={() => onTabChange(value)}
            type="button"
          >
            <Icon size={16} />{label}
          </button>
        )
      })}
    </nav>
  )
}

function MetricCard({ label, value }: { label: string; value: ReactNode }) {
  return (
    <section className="rounded border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-2 text-xl font-semibold text-slate-950">{value}</p>
    </section>
  )
}

function PanelTitle({ children }: { children: ReactNode }) {
  return <h2 className="text-lg font-semibold text-slate-950">{children}</h2>
}

function FieldSlot({
  children,
  column,
  desktopClassName,
}: {
  children: ReactNode
  column: 'primary' | 'secondary'
  desktopClassName: string
}) {
  return (
    <div
      className={desktopClassName}
      data-correspondent-form-column={column}
    >
      {children}
    </div>
  )
}

function TextField({
  inputId,
  error,
  inputMode,
  label,
  onBlur,
  onChange,
  required,
  value,
}: {
  inputId?: string
  error?: string | null
  inputMode?: 'numeric'
  label: string
  onBlur?: () => void
  onChange: (value: string) => void
  required?: boolean
  value: string
}) {
  const uniqueId = useId()
  const id = inputId ?? uniqueId
  const errorId = `${id}-error`

  return (
    <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
      {label}
      <input
        aria-describedby={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        id={id}
        inputMode={inputMode}
        onBlur={onBlur}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        type="text"
        value={value}
      />
      {error ? (
        <span className="mt-1 block text-xs font-medium text-red-700" id={errorId}>
          {error}
        </span>
      ) : null}
    </label>
  )
}

function PinField({
  disabled,
  onChange,
  value,
}: {
  disabled?: boolean
  onChange: (value: string) => void
  value: string
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      PIN de transaction
      <input
        autoComplete="off"
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        inputMode="numeric"
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        placeholder="6 chiffres"
        pattern="[0-9]{6}"
        type="password"
        value={value}
      />
    </label>
  )
}

function ReadOnlyField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <p className="mt-1 flex min-h-10 items-center rounded border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900">
        {value}
      </p>
    </div>
  )
}

function SegmentedChoice({
  label,
  onChange,
  options,
  value,
}: {
  label: string
  onChange: (value: string) => void
  options: Array<{ label: string; value: string }>
  value: string
}) {
  return (
    <div>
      <p className="text-sm font-medium text-slate-700">{label}</p>
      <div className="mt-1 grid grid-cols-2 gap-1 rounded border border-slate-200 bg-slate-50 p-1">
        {options.map((option) => {
          const isSelected = option.value === value

          return (
            <button
              className={
                isSelected
                  ? 'h-8 rounded bg-slate-950 px-2 text-xs font-medium text-white'
                  : 'h-8 rounded px-2 text-xs font-medium text-slate-700 hover:bg-white'
              }
              key={option.value}
              onClick={() => onChange(option.value)}
              type="button"
            >
              {option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function SubmitButton({
  children,
  disabled,
}: {
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <button
      className="co-submit h-10 self-end rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
      disabled={disabled}
      type="submit"
    >
      {children}
    </button>
  )
}

function FormFeedback({
  error,
  success,
}: {
  error?: unknown
  success?: string | null
}) {
  if (error) {
    const message =
      typeof error === 'string' ? error : getCorrespondentErrorMessage(error)

    return (
      <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 md:col-span-2">
        {message}
      </p>
    )
  }

  if (success) {
    return (
      <p role="status" className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 md:col-span-2">
        {success}
      </p>
    )
  }

  return null
}

function StateMessage({
  children,
  title,
}: {
  children: ReactNode
  title: string
}) {
  return (
    <section className="rounded border border-slate-200 bg-white p-4 text-sm text-slate-600 shadow-sm">
      <h2 className="text-base font-semibold text-slate-950">{title}</h2>
      <p className="mt-2">{children}</p>
    </section>
  )
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm text-slate-950">{value}</dd>
    </div>
  )
}

function getModificationStatusLabel(status: CorrespondentModificationRequest['status']) {
  if (status === 'approved') {
    return 'Approuvée'
  }

  if (status === 'rejected') {
    return 'Rejetée'
  }

  return 'En attente'
}

function formatModificationValues(values: Record<string, unknown>) {
  const entries = Object.entries(values)

  if (entries.length === 0) {
    return 'Aucune valeur'
  }

  return entries
    .map(([key, value]) => `${formatModificationKey(key)}: ${formatModificationValue(value)}`)
    .join(' · ')
}

function formatModificationKey(key: string) {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (firstLetter) => firstLetter.toUpperCase())
}

function formatModificationValue(value: unknown) {
  if (value === null || value === undefined || value === '') {
    return 'Non renseigné'
  }

  if (typeof value === 'object') {
    return JSON.stringify(value)
  }

  return String(value)
}

function formatDateTime(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return value
  }

  return date.toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
}

function optionalString(value: string): string | undefined {
  const trimmed = value.trim()

  return trimmed || undefined
}

function getTransactionRateLabel(
  transaction: CorrespondentTransaction,
): string | null {
  if (
    typeof transaction.rateValue !== 'number' ||
    !Number.isFinite(transaction.rateValue)
  ) {
    return null
  }

  return formatCorrespondentRate({
    rateBaseAmount:
      typeof transaction.rateBaseAmount === 'number' &&
      Number.isFinite(transaction.rateBaseAmount)
        ? transaction.rateBaseAmount
        : undefined,
    rateValue: transaction.rateValue,
  })
}
