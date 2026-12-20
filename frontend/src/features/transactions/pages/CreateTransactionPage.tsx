import { isRateLimited } from '../../../shared/api/rateLimit.ts'
import { ReadFailure } from '../../../shared/components/ReadFailure.tsx'
import { ReturnToTransactions } from '../components/ReturnToTransactions.tsx'
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { exchangeAmount, isValidRate } from '../../../../../shared/exchange.js'
import { slotFor, snapshot as readIntent, useSnapshot } from '../../../shared/financial/intentStore.ts'
import { useAuthStore } from '../../auth/store.ts'
import { discardDraft, rememberDraft, useSessionDraft } from '../sessionDraft.ts'
import { useForm, useWatch, type UseFormRegisterReturn } from 'react-hook-form'
import { Link, useLocation } from 'react-router-dom'
import { z } from 'zod'

import { formatExchangeRate } from '../../exchangeRates/formatExchangeRate.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { exchangeRateKeys, useCurrentExchangeRate } from '../../exchangeRates/hooks.ts'
import type { CompanyExchangeRate } from '../../exchangeRates/types.ts'
import { AppApiError } from '../../../shared/api/types.ts'
import { FinancialIntentNotice } from '../../../shared/financial/FinancialIntentNotice.tsx'
import { useFinancialIntent } from '../../../shared/financial/useFinancialIntent.ts'
import { invalidateCompanyDashboard } from '../../dashboard/hooks.ts'
import { transactionKeys, useCreateTransaction } from '../hooks.ts'
import type {
  CreateTransactionPayload,
  DebitApproval,
  Transaction,
  TransactionCurrency,
} from '../types.ts'

const CURRENCIES = ['FCFA', 'GNF'] as const

const createTransactionSchema = z.object({
  inputAmount: z
    .number({ error: 'Saisissez le montant.' })
    .positive('Le montant doit être supérieur à zéro.'),
  inputCurrency: z.enum(CURRENCIES, { error: 'Sélectionnez une devise.' }),
  beneficiaryName: z
    .string()
    .trim()
    .min(3, 'Le nom du bénéficiaire doit comporter au moins 3 caractères.'),
  description: z
    .string()
    .trim()
    .max(255, 'La description ne doit pas dépasser 255 caractères.')
    .optional(),
})

type CreateTransactionFormValues = z.infer<typeof createTransactionSchema>
type CreateTransactionRequest = Omit<CreateTransactionPayload, 'idempotencyKey' | 'approval'>
type Review = {
  payload: CreateTransactionRequest
  approval: DebitApproval
  scope: string
  snapshot: string | null
}
const DEFAULT_FORM_VALUES = {
  inputCurrency: 'FCFA' as TransactionCurrency,
  beneficiaryName: '',
  description: '',
}

const EXCHANGE_RATE_NOT_CONFIGURED_MESSAGE =
  'Demandez à un gestionnaire de configurer le taux de change de l’entreprise.'

export function CreateTransactionPage() {
  const { state } = useLocation()
  const detailState = state?.historyEntry ? { historyEntry: state.historyEntry, viaListChild: true } : undefined
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const meQuery = useMe()
  const createTransactionMutation = useCreateTransaction()
  const queryClient = useQueryClient()
  const activeMembership = meQuery.data?.memberships.find(
    (membership) => membership.companyId === activeCompanyId,
  )
  const canCreateTransaction =
    activeMembership?.role === 'partner' && activeMembership.status === 'active'
  const exchangeRateQuery = useCurrentExchangeRate(canCreateTransaction)
  const currentExchangeRate = exchangeRateQuery.data ?? null
  const [review, setReview] = useState<Review>()
  const scope = slotFor({
    company: activeCompanyId ?? '', user: meQuery.data?.user.id ?? '', kind: 'transaction',
  })
  const snapshot = useSnapshot(scope)
  const rate = currentExchangeRate?.rate
  const currency = currentExchangeRate?.partnerCurrency
  const validRate = !!currentExchangeRate && currentExchangeRate.company === activeCompanyId &&
    currentExchangeRate.from === 'FCFA' && currentExchangeRate.to === 'GNF' &&
    isValidRate(rate) && (currency === 'FCFA' || currency === 'GNF')
  const isCheckingAccess = Boolean(activeCompanyId) && meQuery.isLoading
  const isCheckingExchangeRate =
    canCreateTransaction && exchangeRateQuery.isLoading
  const isExchangeRateMissing =
    canCreateTransaction &&
    !isCheckingExchangeRate &&
    !exchangeRateQuery.isError &&
    currentExchangeRate === null
  const {
    formState: { errors, isSubmitting },
    control,
    getValues,
    handleSubmit,
    register,
    reset,
  } = useForm<CreateTransactionFormValues>({
    resolver: zodResolver(createTransactionSchema),
    defaultValues: DEFAULT_FORM_VALUES,
  })
  const user = meQuery.data?.user.id
  const draft = useSessionDraft(user, activeMembership)
  useLayoutEffect(() => useAuthStore.subscribe((next, previous) => {
    if (next.notice !== 'expired' || !previous.accessToken || !user || !activeMembership ||
        activeCompanyId !== useCompaniesStore.getState().activeCompanyId) return
    rememberDraft(user, activeMembership, getValues('inputAmount'), getValues('inputCurrency'))
  }), [activeCompanyId, activeMembership, getValues, user])

  const intent = useFinancialIntent<Transaction>('transaction', {
    reference: value => value.transactionCode,
    onConfirmed: (_, source) => {
      setReview(undefined)
      reset(DEFAULT_FORM_VALUES)
      if (source === 'verify' && activeCompanyId) {
        void queryClient.invalidateQueries({ queryKey: transactionKeys.lists(activeCompanyId) })
        void invalidateCompanyDashboard(queryClient, activeCompanyId)
      }
    },
  })
  const isPending = isSubmitting || intent.busy
  const unavailable = !validRate || exchangeRateQuery.isError || isCheckingExchangeRate
  const isSubmitDisabled = !!draft || isPending || intent.blocked || unavailable || exchangeRateQuery.isFetching
  const [amount, from] = useWatch({ control, name: ['inputAmount', 'inputCurrency'] })
  const estimate = validRate && !unavailable ? debit(amount, from, currency, rate) : null
  const changed = createTransactionMutation.error instanceof AppApiError &&
    createTransactionMutation.error.errorCode === 'FINANCIAL_TERMS_CHANGED'

  const onSubmit = handleSubmit(values => {
    if (review?.scope === scope || isSubmitDisabled || !canCreateTransaction || !validRate) return
    const payload = toCreateTransactionRequest(values)
    const approval = debit(payload.inputAmount, payload.inputCurrency, currency, rate)
    if (approval) setReview({ payload, approval, scope, snapshot })
  })

  // Freeze the values the partner has read. Never silently reprice an open confirmation.
  const stale = review && (unavailable || review.scope !== scope || review.snapshot !== snapshot ||
    review.approval.rate !== rate || review.approval.partnerCurrency !== currency)
  async function confirm() {
    if (!review || isSubmitDisabled || stale || !canCreateTransaction) return
    setReview(undefined)
    const { payload, approval } = review
    await intent.submit(payload, async idempotencyKey => {
      try {
        return await createTransactionMutation.mutateAsync({ ...payload, approval, idempotencyKey })
      } catch (error) {
        if (error instanceof AppApiError &&
            ['FINANCIAL_TERMS_CHANGED', 'INVALID_RATE', 'EXCHANGE_RATE_NOT_CONFIGURED'].includes(error.errorCode ?? '')) {
          void queryClient.invalidateQueries({ queryKey: exchangeRateKeys.current(activeCompanyId) })
        }
        throw error
      }
    })
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">
            Nouvelle transaction
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Créez une transaction pour <strong>{activeMembership?.companyName ?? 'l’entreprise sélectionnée'}</strong>.
          </p>
        </div>

        <ReturnToTransactions />
      </div>

      {isCheckingAccess ? (
        <StateMessage title="Vérification des accès">
          Vérification de vos droits dans l’entreprise.
        </StateMessage>
      ) : null}

      {!isCheckingAccess && meQuery.isError ? (
        <StateMessage title="Impossible de vérifier vos droits">
          {getErrorMessage(meQuery.error) ??
            'Actualisez la page et réessayez.'}
        </StateMessage>
      ) : null}

      {!isCheckingAccess && !meQuery.isError && !canCreateTransaction ? (
        <StateMessage title="Seuls les partenaires peuvent créer des transactions.">
          Votre rôle ne permet pas de créer une transaction.
        </StateMessage>
      ) : null}

      {!isCheckingAccess && !meQuery.isError && canCreateTransaction ? (
        <>
          {isRateLimited(exchangeRateQuery.error) ? (
            <ReadFailure label="Taux indisponible" error={exchangeRateQuery.error}
              retry={() => exchangeRateQuery.refetch()} busy={exchangeRateQuery.isFetching} />
          ) : <ExchangeRateCard
            exchangeRate={validRate ? currentExchangeRate : null}
            isError={exchangeRateQuery.isError || (!!currentExchangeRate && !validRate)}
            isFetching={exchangeRateQuery.isFetching}
            isLoading={exchangeRateQuery.isLoading}
            onRefresh={() => void exchangeRateQuery.refetch()}
          />}

          <FinancialIntentNotice
            intent={intent}
            rejectionMessage={getErrorMessage(createTransactionMutation.error)}
          />
          {changed && intent.unresolved && (
            <p role="alert" className="font-medium text-amber-900">
              Le taux ou le débit a changé. Vérifiez l’envoi précédent avant toute nouvelle confirmation.
            </p>
          )}
          {intent.result ? (
            <Link state={detailState}
              className="inline-flex min-h-10 items-center rounded bg-emerald-700 px-3 text-sm font-medium text-white"
              to={`/app/transactions/${encodeURIComponent(intent.result.transactionCode)}`}
            >
              Voir les détails
            </Link>
          ) : (
            <>
              {draft && (
                <section className="max-w-2xl space-y-3 rounded border border-slate-300 bg-white p-4" aria-label="Saisie interrompue">
                  <h2 className="font-semibold">Saisie non envoyée pour {activeMembership.companyName}</h2>
                  <p className="text-sm">
                    Reprendre le montant et la devise dans cette entreprise ?
                    Ressaisissez le bénéficiaire et vérifiez le taux et le débit avant de confirmer.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button type="button" disabled={unavailable || exchangeRateQuery.isFetching}
                      className="min-h-10 rounded bg-slate-950 px-4 text-sm font-semibold text-white disabled:opacity-60"
                      onClick={() => {
                        if (readIntent(scope) !== null || activeCompanyId !== useCompaniesStore.getState().activeCompanyId) return
                        reset({ ...DEFAULT_FORM_VALUES, inputAmount: draft.inputAmount, inputCurrency: draft.inputCurrency })
                        discardDraft()
                      }}>
                      Reprendre la saisie
                    </button>
                    <button type="button" className="min-h-10 rounded border border-slate-300 px-4 text-sm" onClick={discardDraft}>
                      Abandonner le brouillon
                    </button>
                  </div>
                </section>
              )}
              {review && review.scope === scope && (
                <ConfirmDebit
                  review={review}
                  company={activeMembership?.companyName ?? ''}
                  uncertain={intent.unresolved}
                  stale={!!stale}
                  disabled={isSubmitDisabled}
                  dismiss={() => setReview(undefined)}
                  confirm={() => void confirm()}
                />
              )}
              <form
                hidden={!!draft || review?.scope === scope}
                className="max-w-2xl rounded border border-slate-200 bg-white p-4 shadow-sm"
                onSubmit={onSubmit}
              >
                <div className="space-y-4">
                  <FormField
                    error={errors.inputAmount?.message}
                    label="Montant saisi"
                    registration={register('inputAmount', {
                      setValueAs: toOptionalNumber,
                    })}
                    type="number"
                  />

                  <div>
                    <label
                      className="block text-sm font-medium text-slate-700"
                      htmlFor="inputCurrency"
                    >
                      Devise de saisie
                    </label>
                    <select
                      className="mt-1 h-10 w-full rounded border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
                      id="inputCurrency"
                      {...register('inputCurrency')}
                    >
                      {CURRENCIES.map((currency) => (
                        <option key={currency} value={currency}>
                          {currency}
                        </option>
                      ))}
                    </select>
                    {errors.inputCurrency ? (
                      <p className="mt-1 text-sm text-red-600">
                        {errors.inputCurrency.message}
                      </p>
                    ) : null}
                  </div>

                  <FormField
                    error={errors.beneficiaryName?.message}
                    label="Nom du bénéficiaire"
                    registration={register('beneficiaryName')}
                  />

                  <div>
                    <label
                      className="block text-sm font-medium text-slate-700"
                      htmlFor="description"
                    >
                      Description
                    </label>
                    <textarea
                      className="mt-1 min-h-24 w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
                      id="description"
                      maxLength={255}
                      {...register('description')}
                    />
                    {errors.description ? (
                      <p className="mt-1 text-sm text-red-600">
                        {errors.description.message}
                      </p>
                    ) : null}
                  </div>
                </div>

                {estimate && (
                  <p role="status" className="mt-4 rounded bg-slate-50 px-3 py-3 text-sm">
                    Débit du compte <strong>{money(estimate.partnerAmount, estimate.partnerCurrency)}</strong>
                  </p>
                )}
                {amount > 0 && !unavailable && !estimate && (
                  <p role="alert" className="mt-4 text-sm text-red-800">
                    Montant hors limites ou arrondi à zéro. Vérifiez le montant saisi.
                  </p>
                )}
                {isExchangeRateMissing ? (
                  <p className="mt-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                    {EXCHANGE_RATE_NOT_CONFIGURED_MESSAGE}
                  </p>
                ) : null}

                <button
                  className="mt-6 h-10 rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                  disabled={isSubmitDisabled || (amount > 0 && !estimate)}
                  type="submit"
                >
                  {isPending ? 'Création…' : intent.unresolved
                    ? 'Réessayer avec la même intention' : 'Créer une transaction'}
                </button>
              </form>
            </>
          )}
        </>
      ) : null}
    </section>
  )
}

function debit(amount: number, from: TransactionCurrency, partnerCurrency: TransactionCurrency, rate: number): DebitApproval | null {
  if (!Number.isFinite(amount) || amount <= 0 || amount > Number.MAX_SAFE_INTEGER) return null
  const partnerAmount = from === partnerCurrency ? amount : exchangeAmount(amount, from, rate, 'half-up')
  return partnerAmount === null ? null : { rate, partnerCurrency, partnerAmount }
}

function money(amount: number, currency: TransactionCurrency) {
  return new Intl.NumberFormat('fr-FR', { maximumSignificantDigits: 17 }).format(amount) + ' ' + currency
}

function ConfirmDebit({ review, company, uncertain, stale, disabled, dismiss, confirm }: {
  review: Review
  company: string
  uncertain: boolean
  stale: boolean
  disabled: boolean
  dismiss: () => void
  confirm: () => void
}) {
  const { payload, approval } = review
  const title = useRef<HTMLHeadingElement>(null)
  const titleId = useId()
  useLayoutEffect(() => { title.current?.focus() }, [])
  return (
    <div role="dialog" aria-labelledby={titleId} onKeyDown={event => {
      if (event.key === 'Escape') dismiss()
    }} className="max-w-2xl space-y-4 rounded border border-slate-300 bg-white p-4 shadow-sm">
      <h2 ref={title} tabIndex={-1} id={titleId} className="text-lg font-semibold text-slate-950">
        Confirmer la transaction
      </h2>
      <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
        <div><dt className="text-slate-600">Entreprise</dt><dd className="break-words font-medium">{company}</dd></div>
        <div><dt className="text-slate-600">Bénéficiaire</dt><dd className="break-words font-medium">{payload.beneficiaryName}</dd></div>
        <div><dt className="text-slate-600">Montant saisi</dt><dd>{money(payload.inputAmount, payload.inputCurrency)}</dd></div>
        <div><dt className="text-slate-600">Taux présenté</dt><dd>5 000 FCFA = {money(approval.rate, 'GNF')}</dd></div>
        <div className="rounded bg-slate-50 px-3 py-3 sm:col-span-2">
          <dt className="text-slate-600">Débit du compte</dt>
          <dd className="text-xl font-semibold">{money(approval.partnerAmount, approval.partnerCurrency)}</dd>
        </div>
      </dl>
      {uncertain && (
        <p className="text-sm text-amber-900">
          Si l’envoi précédent a été enregistré, vous retrouverez son montant et son taux d’origine, sans nouveau débit.
        </p>
      )}
      {stale && (
        <p role="alert" className="text-sm text-amber-900">
          Les conditions ont changé ou sont indisponibles. Revoyez votre saisie avant de confirmer.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded border border-slate-300 px-4 font-medium" onClick={dismiss}>
          Revoir la saisie
        </button>
        <button type="button" disabled={disabled || stale} onClick={confirm}
          className="min-h-11 rounded bg-slate-950 px-4 font-medium text-white disabled:opacity-60">
          Confirmer le débit
        </button>
      </div>
    </div>
  )
}

type ExchangeRateCardProps = {
  exchangeRate: CompanyExchangeRate | null
  isError: boolean
  isFetching: boolean
  isLoading: boolean
  onRefresh: () => void
}

function ExchangeRateCard({
  exchangeRate,
  isError,
  isFetching,
  isLoading,
  onRefresh,
}: ExchangeRateCardProps) {
  return (
    <div className="max-w-2xl rounded border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">
            Taux en vigueur
          </p>

          {isLoading ? (
            <p className="mt-2 text-sm text-slate-600">
              Chargement du taux de change.
            </p>
          ) : null}

          {isError ? (
            <p className="mt-2 text-sm text-red-700">
              Impossible de charger le taux de change.
            </p>
          ) : null}

          {!isLoading && !isError && exchangeRate ? (
            <>
              <p className="mt-2 text-xl font-semibold text-slate-950">
                5000 FCFA = {formatExchangeRate(exchangeRate.rate)} GNF
              </p>
              <p className="mt-1 text-sm text-slate-600">
                Dernière mise à jour {formatDate(exchangeRate.updatedAt)}
              </p>
            </>
          ) : null}

          {!isLoading && !isError && !exchangeRate ? (
            <p className="mt-2 text-sm text-amber-800">
              {EXCHANGE_RATE_NOT_CONFIGURED_MESSAGE}
            </p>
          ) : null}
        </div>

        <button
          className="h-9 rounded border border-slate-300 px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isFetching}
          onClick={onRefresh}
          type="button"
        >
          {isFetching ? 'Actualisation…' : 'Actualiser le taux'}
        </button>
      </div>
    </div>
  )
}

type FormFieldProps = {
  error?: string
  label: string
  registration: UseFormRegisterReturn
  type?: 'number' | 'text'
}

function FormField({
  error,
  label,
  registration,
  type = 'text',
}: FormFieldProps) {
  const id = registration.name

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <input
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        id={id}
        min={type === 'number' ? '0' : undefined}
        step={type === 'number' ? '0.01' : undefined}
        type={type}
        {...registration}
      />
      {error ? <p className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  )
}

type StateMessageProps = {
  children: ReactNode
  title: string
}

function StateMessage({ children, title }: StateMessageProps) {
  return (
    <div className="rounded border border-slate-200 bg-white px-4 py-12 text-center shadow-sm">
      <h2 className="text-sm font-semibold text-slate-950">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

function toCreateTransactionRequest(
  values: CreateTransactionFormValues,
): CreateTransactionRequest {
  const description = values.description?.trim()
  const payload: CreateTransactionRequest = {
    inputAmount: values.inputAmount,
    inputCurrency: values.inputCurrency,
    beneficiaryName: values.beneficiaryName.trim(),
  }

  if (description) {
    payload.description = description
  }

  return payload
}

function toOptionalNumber(value: unknown) {
  if (value === '' || value === null || typeof value === 'undefined') {
    return undefined
  }

  return Number(value)
}

function getErrorMessage(error: unknown): string | null {
  if (!error) {
    return null
  }

  if (
    error instanceof AppApiError &&
    error.errorCode === 'EXCHANGE_RATE_NOT_CONFIGURED'
  ) {
    return EXCHANGE_RATE_NOT_CONFIGURED_MESSAGE
  }

  if (error instanceof AppApiError && error.errorCode === 'FINANCIAL_TERMS_CHANGED') {
    return 'Le taux ou le débit a changé. Aucun débit effectué. Vérifiez le nouveau montant et confirmez à nouveau.'
  }
  if (error instanceof AppApiError && error.errorCode === 'INVALID_RATE') {
    return 'Taux invalide. Aucun débit effectué.'
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'Impossible de créer la transaction. Réessayez.'
}

function formatDate(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}
