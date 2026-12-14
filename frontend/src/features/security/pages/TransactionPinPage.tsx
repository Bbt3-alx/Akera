import { zodResolver } from '@hookform/resolvers/zod'
import { useState, type ReactNode } from 'react'
import { useForm, type UseFormRegisterReturn } from 'react-hook-form'
import { z } from 'zod'

import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import {
  useChangeTransactionPin,
  useSetupTransactionPin,
  useTransactionPinStatus,
} from '../hooks.ts'
import {
  canUseTransactionPinSelfService,
  changeTransactionPinSchema,
  setupTransactionPinSchema,
} from '../viewModel.ts'

type SetupTransactionPinFormValues = z.infer<
  typeof setupTransactionPinSchema
>

type ChangeTransactionPinFormValues = z.infer<
  typeof changeTransactionPinSchema
>

export function TransactionPinPage() {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const meQuery = useMe()
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const activeMembership = meQuery.data?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const canUseSelfService = canUseTransactionPinSelfService(
    activeMembership?.role,
  )
  const transactionPinStatusQuery = useTransactionPinStatus(canUseSelfService)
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
        Sélectionnez une entreprise pour configurer votre PIN.
      </StateMessage>
    )
  }

  if (!activeMembership || !canUseSelfService) {
    return (
      <StateMessage title="PIN de transaction indisponible">
        Votre rôle ne permet pas de configurer un PIN.
      </StateMessage>
    )
  }

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-950">
          PIN de transaction
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Configurez le PIN qui protège vos opérations sensibles.
        </p>
      </div>

      {successMessage ? (
        <p className="max-w-xl rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          {successMessage}
        </p>
      ) : null}

      {transactionPinStatusQuery.isLoading ? (
        <StateMessage title="Chargement du statut du PIN">
          Vérification de la configuration du PIN.
        </StateMessage>
      ) : null}

      {transactionPinStatusQuery.isError ? (
        <StateMessage title="Impossible de vérifier le statut du PIN">
          {getErrorMessage(transactionPinStatusQuery.error) ??
            'Vérifiez votre connexion et réessayez.'}
        </StateMessage>
      ) : null}

      {!transactionPinStatusQuery.isLoading &&
      !transactionPinStatusQuery.isError ? (
        transactionPinStatusQuery.data?.configured ? (
          <ChangeTransactionPinForm onSuccess={setSuccessMessage} />
        ) : (
          <SetupTransactionPinForm onSuccess={setSuccessMessage} />
        )
      ) : null}
    </section>
  )
}

type TransactionPinFormProps = {
  onSuccess: (message: string) => void
}

function SetupTransactionPinForm({ onSuccess }: TransactionPinFormProps) {
  const setupTransactionPin = useSetupTransactionPin()
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
  } = useForm<SetupTransactionPinFormValues>({
    resolver: zodResolver(setupTransactionPinSchema),
    defaultValues: {
      transactionPin: '',
      confirmTransactionPin: '',
      currentPassword: '',
    },
  })
  const isSaving = isSubmitting || setupTransactionPin.isPending
  const errorMessage = getErrorMessage(setupTransactionPin.error)

  const onSubmit = handleSubmit(async (values) => {
    onSuccess('')
    setupTransactionPin.reset()

    try {
      await setupTransactionPin.mutateAsync({
        transactionPin: values.transactionPin,
        currentPassword: values.currentPassword,
      })
      onSuccess('PIN de transaction configuré.')
    } catch {
      return
    } finally {
      reset({
        transactionPin: '',
        confirmTransactionPin: '',
        currentPassword: '',
      })
    }
  })

  return (
    <TransactionPinFormCard
      description="Créez un PIN à six chiffres pour autoriser les opérations sensibles."
      title="Configurer le PIN de transaction"
    >
      <form className="mt-6 space-y-4" onSubmit={onSubmit}>
        <PinField
          error={errors.transactionPin?.message}
          label="PIN de transaction"
          registration={register('transactionPin')}
        />
        <PinField
          error={errors.confirmTransactionPin?.message}
          label="Confirmer le PIN"
          registration={register('confirmTransactionPin')}
        />
        <PasswordField
          error={errors.currentPassword?.message}
          label="Mot de passe actuel"
          registration={register('currentPassword')}
        />

        <FormErrorMessage errorMessage={errorMessage} />

        <SubmitButton disabled={isSaving}>
          {isSaving ? 'Configuration…' : 'Configurer le PIN'}
        </SubmitButton>
      </form>
    </TransactionPinFormCard>
  )
}

function ChangeTransactionPinForm({ onSuccess }: TransactionPinFormProps) {
  const changeTransactionPin = useChangeTransactionPin()
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
  } = useForm<ChangeTransactionPinFormValues>({
    resolver: zodResolver(changeTransactionPinSchema),
    defaultValues: {
      currentTransactionPin: '',
      newTransactionPin: '',
      confirmNewTransactionPin: '',
      currentPassword: '',
    },
  })
  const isSaving = isSubmitting || changeTransactionPin.isPending
  const errorMessage = getErrorMessage(changeTransactionPin.error)

  const onSubmit = handleSubmit(async (values) => {
    onSuccess('')
    changeTransactionPin.reset()

    try {
      await changeTransactionPin.mutateAsync({
        currentTransactionPin: values.currentTransactionPin,
        newTransactionPin: values.newTransactionPin,
        currentPassword: values.currentPassword,
      })
      onSuccess('PIN de transaction modifié.')
    } catch {
      return
    } finally {
      reset({
        currentTransactionPin: '',
        newTransactionPin: '',
        confirmNewTransactionPin: '',
        currentPassword: '',
      })
    }
  })

  return (
    <TransactionPinFormCard
      description="Modifiez le PIN qui protège vos opérations sensibles."
      title="Modifier le PIN de transaction"
    >
      <form className="mt-6 space-y-4" onSubmit={onSubmit}>
        <PinField
          error={errors.currentTransactionPin?.message}
          label="PIN actuel"
          registration={register('currentTransactionPin')}
        />
        <PinField
          error={errors.newTransactionPin?.message}
          label="Nouveau PIN"
          registration={register('newTransactionPin')}
        />
        <PinField
          error={errors.confirmNewTransactionPin?.message}
          label="Confirmer le nouveau PIN"
          registration={register('confirmNewTransactionPin')}
        />
        <PasswordField
          error={errors.currentPassword?.message}
          label="Mot de passe actuel"
          registration={register('currentPassword')}
        />

        <FormErrorMessage errorMessage={errorMessage} />

        <SubmitButton disabled={isSaving}>
          {isSaving ? 'Modification…' : 'Modifier le PIN'}
        </SubmitButton>
      </form>
    </TransactionPinFormCard>
  )
}

type TransactionPinFormCardProps = {
  children: ReactNode
  description: string
  title: string
}

function TransactionPinFormCard({
  children,
  description,
  title,
}: TransactionPinFormCardProps) {
  return (
    <div className="max-w-xl rounded border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-950">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{description}</p>
      {children}
    </div>
  )
}

type FormFieldProps = {
  error?: string
  label: string
  registration: UseFormRegisterReturn
  type?: 'password' | 'text'
}

function PinField({ error, label, registration }: FormFieldProps) {
  return (
    <FormField
      autoComplete="off"
      error={error}
      inputMode="numeric"
      label={label}
      registration={registration}
      type="password"
    />
  )
}

function PasswordField({ error, label, registration }: FormFieldProps) {
  return (
    <FormField
      autoComplete="current-password"
      error={error}
      label={label}
      registration={registration}
      type="password"
    />
  )
}

type SharedFormFieldProps = FormFieldProps & {
  autoComplete?: string
  inputMode?: 'numeric'
}

function FormField({
  autoComplete,
  error,
  inputMode,
  label,
  registration,
  type = 'text',
}: SharedFormFieldProps) {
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
        type={type}
        {...registration}
      />
      {error ? <p className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  )
}

type FormErrorMessageProps = {
  errorMessage: string | null
}

function FormErrorMessage({ errorMessage }: FormErrorMessageProps) {
  return errorMessage ? (
    <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
      {errorMessage}
    </p>
  ) : null
}

type SubmitButtonProps = {
  children: ReactNode
  disabled: boolean
}

function SubmitButton({ children, disabled }: SubmitButtonProps) {
  return (
    <button
      className="h-10 rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
      disabled={disabled}
      type="submit"
    >
      {children}
    </button>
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

function getErrorMessage(error: unknown): string | null {
  if (!error) {
    return null
  }

  if (error instanceof Error) {
    return error.message
  }

  return 'Veuillez réessayer.'
}
