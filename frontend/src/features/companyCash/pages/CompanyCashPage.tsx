import { OfflineWorkspace } from '../../companies/connection.ts'
import { zodResolver } from '@hookform/resolvers/zod'
import { useContext, useEffect, useState, type ReactNode } from 'react'
import { useForm, type UseFormRegisterReturn } from 'react-hook-form'
import { Link } from 'react-router-dom'
import { z } from 'zod'

import { AppApiError } from '../../../shared/api/types.ts'
import { createIdempotencyKey } from '../../../shared/utils/idempotency.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import {
  useCompanyCash,
  useCreateCompanyCashDeposit,
} from '../hooks.ts'
import type {
  CompanyCashDepositResponse,
  CompanyCashCurrency,
} from '../types.ts'

const PIN_PATTERN = /^\d{6}$/
const methodOptions = ['cash', 'bank', 'mobile_money', 'other'] as const

const companyCashDepositSchema = z.object({
  amount: z
    .number({ error: 'Saisissez un montant.' })
    .refine(Number.isFinite, 'Saisissez un montant valide.')
    .positive('Le montant doit être supérieur à zéro.'),
  method: z.enum(methodOptions, { error: 'Sélectionnez un mode de dépôt.' }),
  reference: z
    .string()
    .trim()
    .max(100, 'La référence ne doit pas dépasser 100 caractères.')
    .optional(),
  note: z
    .string()
    .trim()
    .max(300, 'La note ne doit pas dépasser 300 caractères.')
    .optional(),
  transactionPin: z
    .string()
    .regex(PIN_PATTERN, 'Le PIN de transaction doit comporter 6 chiffres.'),
})

type CompanyCashDepositFormValues = z.infer<typeof companyCashDepositSchema>

export function CompanyCashPage() {
  const offline = useContext(OfflineWorkspace)
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const meQuery = useMe()
  const activeMembership = meQuery.data?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const isManager = activeMembership?.role === 'manager'
  const companyCashQuery = useCompanyCash(isManager)
  const isCheckingAccess = Boolean(activeCompanyId) && meQuery.isLoading

  if (isCheckingAccess) {
    return (
      <StateMessage title="Vérification des accès">
        Vérification de vos droits dans l’entreprise.
      </StateMessage>
    )
  }

  if (meQuery.isError) {
    return (
      <StateMessage title="Impossible de vérifier vos droits">
        {getErrorMessage(meQuery.error) ?? 'Actualisez la page et réessayez.'}
      </StateMessage>
    )
  }

  if (!activeCompanyId) {
    return (
      <StateMessage title="Aucune entreprise sélectionnée">
        Sélectionnez une entreprise pour gérer sa caisse.
      </StateMessage>
    )
  }

  if (!isManager) {
    return (
      <StateMessage title="Seuls les gestionnaires peuvent gérer la caisse.">
        Votre rôle ne permet pas d’enregistrer des dépôts.
      </StateMessage>
    )
  }

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-950">
          Caisse de l’entreprise
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Enregistrez les dépôts qui alimentent la caisse de paiement.
        </p>
      </div>

      {companyCashQuery.isLoading ? (
        <StateMessage title="Chargement de la caisse">
          Consultation du solde de caisse.
        </StateMessage>
      ) : null}

      {companyCashQuery.isError ? (
        <StateMessage title="Impossible de charger la caisse">
          {getErrorMessage(companyCashQuery.error) ??
            'Vérifiez votre connexion et réessayez.'}
        </StateMessage>
      ) : null}

      {!companyCashQuery.isLoading && !companyCashQuery.isError ? (
        <>
          {offline ? (
            <p role="status">Hors connexion. Solde masqué. Aucun dépôt ne peut être envoyé.</p>
          ) : (
            <CashSummary
              balance={companyCashQuery.data?.balance ?? 0}
              currency={companyCashQuery.data?.currency ?? null}
            />
          )}
          <DepositForm
            companyName={activeMembership.companyName}
            companyCurrency={companyCashQuery.data?.currency ?? null}
          />
        </>
      ) : null}
    </section>
  )
}

type CashSummaryProps = {
  balance: number
  currency: CompanyCashCurrency | null
}

function CashSummary({ balance, currency }: CashSummaryProps) {
  return (
    <div className="rounded border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-sm font-medium text-slate-500">Caisse de l’entreprise</p>
      <p className="mt-2 text-2xl font-semibold text-slate-950">
        {formatAmount(balance, currency)}
      </p>
    </div>
  )
}

type DepositFormProps = {
  companyName: string
  companyCurrency: CompanyCashCurrency | null
}

function DepositForm({ companyName, companyCurrency }: DepositFormProps) {
  const offline = useContext(OfflineWorkspace)
  const createDeposit = useCreateCompanyCashDeposit()
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [lastResult, setLastResult] =
    useState<CompanyCashDepositResponse | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    createIdempotencyKey('cash'),
  )
  const [lastSubmittedSignature, setLastSubmittedSignature] =
    useState<string | null>(null)
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<CompanyCashDepositFormValues>({
    resolver: zodResolver(companyCashDepositSchema),
    defaultValues: {
      amount: undefined,
      method: 'cash',
      reference: '',
      note: '',
      transactionPin: '',
    },
  })
  const isSaving = isSubmitting || createDeposit.isPending
  const isCurrencyReady = Boolean(companyCurrency)
  const depositError = getDepositErrorMessage(createDeposit.error)
  const pinNotConfigured =
    createDeposit.error instanceof AppApiError &&
    createDeposit.error.errorCode === 'PIN_NOT_CONFIGURED'

  useEffect(() => {
    reset((values) => ({
      ...values,
      transactionPin: '',
    }))
  }, [companyCurrency, reset])

  const onSubmit = handleSubmit(async (values) => {
    if (!companyCurrency) {
      return
    }

    setSuccessMessage(null)
    setLastResult(null)
    createDeposit.reset()

    const signature = createDepositSignature(values, companyCurrency)
    const submitKey =
      lastSubmittedSignature === signature
        ? idempotencyKey
        : createIdempotencyKey('cash')

    setIdempotencyKey(submitKey)
    setLastSubmittedSignature(signature)

    try {
      const result = await createDeposit.mutateAsync({
        amount: values.amount,
        currency: companyCurrency,
        method: values.method,
        reference: toOptionalString(values.reference),
        note: toOptionalString(values.note),
        transactionPin: values.transactionPin,
        idempotencyKey: submitKey,
      })

      setSuccessMessage('Dépôt enregistré.')
      setLastResult(result)
      setIdempotencyKey(createIdempotencyKey('cash'))
      setLastSubmittedSignature(null)

      reset({
        amount: undefined,
        method: 'cash',
        reference: '',
        note: '',
        transactionPin: '',
      })
    } catch {
      return
    } finally {
      setValue('transactionPin', '')
    }
  })

  const successBalance = getDepositBalance(lastResult)

  return (
    <form
      className="max-w-xl rounded border border-slate-200 bg-white p-4 shadow-sm"
      onSubmit={onSubmit}
    >
      <h2 className="text-lg font-semibold text-slate-950">Enregistrer un dépôt</h2>
      <p className="mt-3 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
        <strong className="break-words">{companyName}</strong> · Devise du dépôt{' '}
        <span className="font-medium text-slate-950">
          {companyCurrency ?? 'Chargement de la devise…'}
        </span>
      </p>
      {!isCurrencyReady ? (
        <p className="mt-2 text-sm text-slate-600">
          Attendez le chargement de la devise de la caisse pour enregistrer un dépôt.
        </p>
      ) : null}

      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <FormField
          error={errors.amount?.message}
          label="Montant"
          registration={register('amount', {
            setValueAs: toOptionalNumber,
          })}
          type="number"
        />
        <SelectField
          error={errors.method?.message}
          label="Mode de dépôt"
          options={methodOptions}
          registration={register('method')}
        />
        <FormField
          error={errors.reference?.message}
          label="Référence"
          registration={register('reference')}
        />
      </div>

      <div className="mt-4 space-y-4">
        <TextAreaField
          error={errors.note?.message}
          label="Note"
          registration={register('note')}
        />
        <FormField
          autoComplete="off"
          error={errors.transactionPin?.message}
          inputMode="numeric"
          label="PIN de transaction"
          registration={register('transactionPin')}
          type="password"
        />
      </div>

      {depositError ? (
        <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {depositError}
          {pinNotConfigured ? (
            <>
              {' '}
              <Link
                className="font-medium underline decoration-red-400 underline-offset-2 hover:text-red-900"
                to="/app/security/transaction-pin"
              >
                Configurer le PIN de transaction
              </Link>
            </>
          ) : null}
        </p>
      ) : null}

      {!offline && successMessage ? (
        <div className="mt-4 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          <p className="font-medium">{successMessage}</p>
          {successBalance ? (
            <dl className="mt-2 space-y-1">
              <BalanceDetail
                label="Solde précédent"
                value={formatAmount(
                  successBalance.previous,
                  successBalance.currency,
                )}
              />
              <BalanceDetail
                label="Solde actuel"
                value={formatAmount(
                  successBalance.current,
                  successBalance.currency,
                )}
              />
            </dl>
          ) : null}
        </div>
      ) : null}

      <button
        className="mt-6 h-10 rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        disabled={isSaving || !isCurrencyReady}
        type="submit"
      >
        {!isCurrencyReady
          ? 'Chargement de la devise'
          : isSaving
            ? 'Enregistrement…'
            : 'Enregistrer un dépôt'}
      </button>
    </form>
  )
}

type BalanceDetailProps = {
  label: string
  value: string
}

function BalanceDetail({ label, value }: BalanceDetailProps) {
  return (
    <div className="flex justify-between gap-4">
      <dt>{label}</dt>
      <dd className="font-medium text-emerald-950">{value}</dd>
    </div>
  )
}

type FormFieldProps = {
  autoComplete?: string
  error?: string
  inputMode?: 'numeric' | 'decimal'
  label: string
  registration: UseFormRegisterReturn
  type?: 'number' | 'password' | 'text'
}

function FormField({
  autoComplete,
  error,
  inputMode,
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
        autoComplete={autoComplete}
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        id={id}
        inputMode={inputMode}
        min={type === 'number' ? '0' : undefined}
        step={type === 'number' ? '0.01' : undefined}
        type={type}
        {...registration}
      />
      {error ? <p className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  )
}

type SelectFieldProps<T extends string> = {
  error?: string
  label: string
  options: readonly T[]
  registration: UseFormRegisterReturn
}

function SelectField<T extends string>({
  error,
  label,
  options,
  registration,
}: SelectFieldProps<T>) {
  const id = registration.name

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <select
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        id={id}
        {...registration}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {formatOptionLabel(option)}
          </option>
        ))}
      </select>
      {error ? <p className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  )
}

type TextAreaFieldProps = {
  error?: string
  label: string
  registration: UseFormRegisterReturn
}

function TextAreaField({ error, label, registration }: TextAreaFieldProps) {
  const id = registration.name

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <textarea
        className="mt-1 min-h-24 w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        id={id}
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
      <h1 className="text-sm font-semibold text-slate-950">{title}</h1>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

function createDepositSignature(
  values: CompanyCashDepositFormValues,
  currency: CompanyCashCurrency,
) {
  return JSON.stringify({
    amount: values.amount,
    currency,
    method: values.method,
    reference: toOptionalString(values.reference) ?? '',
    note: toOptionalString(values.note) ?? '',
  })
}

function toOptionalNumber(value: unknown) {
  if (value === '' || value === null || typeof value === 'undefined') {
    return undefined
  }

  return Number(value)
}

function toOptionalString(value: string | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function formatAmount(
  value: number,
  currency: CompanyCashCurrency | null | undefined,
) {
  if (!currency) {
    return 'Indisponible'
  }

  return `${new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(value)} ${currency}`
}

function formatOptionLabel(value: string) {
  return (
    {
      cash: 'Espèces',
      bank: 'Banque',
      mobile_money: 'Mobile money',
      other: 'Autre',
    }[value] ?? value
  )
}

function getDepositBalance(result: CompanyCashDepositResponse | null) {
  const balance = (result as Partial<CompanyCashDepositResponse> | null)?.balance

  if (
    typeof balance?.previous !== 'number' ||
    typeof balance.current !== 'number' ||
    (balance.currency !== 'FCFA' && balance.currency !== 'GNF')
  ) {
    return null
  }

  return balance
}

function getDepositErrorMessage(error: unknown): string | null {
  if (!error) {
    return null
  }

  if (error instanceof AppApiError) {
    if (error.errorCode === 'PIN_NOT_CONFIGURED') {
      return 'Le PIN de transaction n’est pas configuré.'
    }

    if (error.errorCode === 'INVALID_PIN') {
      return 'PIN de transaction invalide.'
    }
  }

  return getErrorMessage(error) ?? 'Échec du dépôt. Réessayez.'
}

function getErrorMessage(error: unknown): string | null {
  if (!error) {
    return null
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'Veuillez réessayer.'
}
