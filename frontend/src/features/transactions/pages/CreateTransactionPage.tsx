import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useForm, type UseFormRegisterReturn } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'

import { formatExchangeRate } from '../../exchangeRates/formatExchangeRate.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { useCurrentExchangeRate } from '../../exchangeRates/hooks.ts'
import type { CompanyExchangeRate } from '../../exchangeRates/types.ts'
import { AppApiError } from '../../../shared/api/types.ts'
import { createIdempotencyKey } from '../../../shared/utils/idempotency.ts'
import { useCreateTransaction } from '../hooks.ts'
import type {
  CreateTransactionPayload,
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
type CreateTransactionRequest = Omit<CreateTransactionPayload, 'idempotencyKey'>
type SubmissionIdentity = {
  fingerprint: string
  idempotencyKey: string
}

const DEFAULT_FORM_VALUES = {
  inputCurrency: 'FCFA' as TransactionCurrency,
  beneficiaryName: '',
  description: '',
}

const EXCHANGE_RATE_NOT_CONFIGURED_MESSAGE =
  'Demandez à un gestionnaire de configurer le taux de change de l’entreprise.'

export function CreateTransactionPage() {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const meQuery = useMe()
  const createTransactionMutation = useCreateTransaction()
  const [submissionIdentity, setSubmissionIdentity] =
    useState<SubmissionIdentity | null>(null)
  const [createdTransaction, setCreatedTransaction] =
    useState<Transaction | null>(null)
  const activeMembership = meQuery.data?.memberships.find(
    (membership) => membership.companyId === activeCompanyId,
  )
  const canCreateTransaction =
    activeMembership?.role === 'partner' && activeMembership.status === 'active'
  const exchangeRateQuery = useCurrentExchangeRate(canCreateTransaction)
  const currentExchangeRate = exchangeRateQuery.data ?? null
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
    handleSubmit,
    register,
    reset,
  } = useForm<CreateTransactionFormValues>({
    resolver: zodResolver(createTransactionSchema),
    defaultValues: DEFAULT_FORM_VALUES,
  })
  const errorMessage = getErrorMessage(createTransactionMutation.error)
  const isPending = isSubmitting || createTransactionMutation.isPending
  const isSubmitDisabled =
    isPending || isCheckingExchangeRate || isExchangeRateMissing

  const onSubmit = handleSubmit(async (values) => {
    if (isExchangeRateMissing || isCheckingExchangeRate) {
      return
    }

    const payload = toCreateTransactionRequest(values)
    const fingerprint = getSubmissionFingerprint(payload)
    const nextSubmissionIdentity =
      submissionIdentity?.fingerprint === fingerprint
        ? submissionIdentity
        : {
            fingerprint,
            idempotencyKey: createIdempotencyKey('txn'),
          }

    setCreatedTransaction(null)
    setSubmissionIdentity(nextSubmissionIdentity)

    try {
      const transaction = await createTransactionMutation.mutateAsync({
        ...payload,
        idempotencyKey: nextSubmissionIdentity.idempotencyKey,
      })

      setCreatedTransaction(transaction)
      setSubmissionIdentity(null)
      reset(DEFAULT_FORM_VALUES)
    } catch {
      return
    }
  })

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

        <Link
          className="inline-flex h-10 items-center rounded border border-slate-300 px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
          to="/app/transactions"
        >
          Retour à la liste
        </Link>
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
          <ExchangeRateCard
            exchangeRate={currentExchangeRate}
            isError={exchangeRateQuery.isError}
            isFetching={exchangeRateQuery.isFetching}
            isLoading={exchangeRateQuery.isLoading}
            onRefresh={() => void exchangeRateQuery.refetch()}
          />

          <form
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

            {isExchangeRateMissing ? (
              <p className="mt-4 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {EXCHANGE_RATE_NOT_CONFIGURED_MESSAGE}
              </p>
            ) : null}

            {errorMessage ? (
              <p className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                {errorMessage}
              </p>
            ) : null}

            {createdTransaction ? (
              <div className="mt-4 rounded border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-800">
                <p className="font-medium">
                  Transaction {createdTransaction.transactionCode} créée.
                </p>
                <Link
                  className="mt-2 inline-flex h-9 items-center rounded bg-emerald-700 px-3 text-sm font-medium text-white transition hover:bg-emerald-800"
                  to={`/app/transactions/${encodeURIComponent(
                    createdTransaction.transactionCode,
                  )}`}
                >
                  Voir les détails
                </Link>
              </div>
            ) : null}

            <button
              className="mt-6 h-10 rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isSubmitDisabled}
              type="submit"
            >
              {isPending ? 'Création…' : 'Créer une transaction'}
            </button>
          </form>
        </>
      ) : null}
    </section>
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

function getSubmissionFingerprint(payload: CreateTransactionRequest) {
  return JSON.stringify([
    payload.inputAmount,
    payload.inputCurrency,
    payload.beneficiaryName,
    payload.description ?? '',
  ])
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
