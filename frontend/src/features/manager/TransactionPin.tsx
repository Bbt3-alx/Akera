import { useId, useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AppApiError } from '../../shared/api/types'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import { setupTransactionPin, changeTransactionPin } from '../security/api'
import { transactionPinKeys, useTransactionPinStatus } from '../security/hooks'
import { setupTransactionPinSchema, changeTransactionPinSchema } from '../security/viewModel'
import { ProfileDialog } from './ProfileEditors'

const pinInput = { autoComplete: 'off', maxLength: 6, pattern: '[0-9]{6}', inputMode: 'numeric' } as const

export function PinField({ label, name, busy }: { label: string; name: string; busy?: boolean }) {
  return (
    <label>
      {label}
      <input required readOnly={busy} type="password" name={name} {...pinInput} placeholder="6 chiffres" />
    </label>
  )
}

type Props = { userId?: string; companyId: string; onClose?: () => void }
type Problem = { field?: 'current' | 'confirm' | 'password'; message: string }

function feedback(error: unknown): Problem {
  if (error instanceof AppApiError) {
    if (error.statusCode === 429) return { message: 'Trop de tentatives. Patientez avant de réessayer.' }
    if (error.errorCode === 'INVALID_PASSWORD')
      return { field: 'password', message: 'Le mot de passe actuel est incorrect.' }
    if (error.errorCode === 'INVALID_CURRENT_PIN')
      return { field: 'current', message: 'Le PIN actuel est incorrect.' }
    if (error.statusCode === 409) return { message: 'Le statut du PIN a changé. Vérifiez-le avant de réessayer.' }
    if (error.statusCode === 403) return { message: 'Vous n’avez plus accès à ce réglage.' }
  }
  return { message: 'Modification non confirmée. Vérifiez votre connexion et le statut de votre PIN.' }
}

const fields = [
  ['current', 'PIN actuel'],
  ['next', 'Nouveau PIN'],
  ['confirm', 'Confirmer le PIN'],
  ['password', 'Mot de passe actuel'],
] as const

function PinDialogFields({ configured, busy, error }: {
  configured: boolean
  busy: boolean
  error?: Problem
}) {
  const id = useId()
  return (
    <>
      {fields.map(([name, label]) => {
        if (!configured && name === 'current') return null
        const invalid = error?.field === name
        const inputId = id + name
        return (
          <div key={name}>
            <label htmlFor={inputId}>{label}</label>
            <input
              id={inputId}
              type="password"
              name={name}
              required
              readOnly={busy}
              {...(name === 'password' ? { autoComplete: 'current-password' } : pinInput)}
              aria-invalid={invalid}
              aria-describedby={invalid ? id + 'error' : name === 'next' ? id + 'hint' : undefined}
            />
            {name === 'next' && <small id={id + 'hint'}>Le PIN doit contenir 6 chiffres.</small>}
            {invalid && <small id={id + 'error'} role="alert">{error.message}</small>}
          </div>
        )
      })}
      <p>Ce PIN est commun à toutes vos entreprises.</p>
      {error && !error.field && <p className="red" role="alert">{error.message}</p>}
    </>
  )
}

// The bookmarked settings page and the account dialog use the same personal PIN.
export function TransactionPin({ userId, companyId, onClose }: Props) {
  const client = useQueryClient()
  const active = useCompaniesStore((state) => state.activeCompanyId)
  const session = useAuthStore((state) => state.accessToken)
  const [initialSession] = useState(session)
  const enabled = !!userId && !!session && session === initialSession && active === companyId
  const status = useTransactionPinStatus(enabled, userId)
  const configured = status.data?.configured
  const [error, setError] = useState<Problem>()
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const close = () => {
    if (!sending.current) onClose?.()
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (
      sending.current ||
      !enabled ||
      typeof configured !== 'boolean' ||
      useCompaniesStore.getState().activeCompanyId !== companyId ||
      useAuthStore.getState().accessToken !== session
    )
      return
    const form = event.currentTarget
    const values = new FormData(form)
    const currentPassword = values.get('password')
    const next = values.get('next')
    const confirm = values.get('confirm')
    if (next !== confirm) {
      setError({ field: 'confirm', message: 'Les deux saisies du nouveau PIN doivent être identiques.' })
      form.querySelector<HTMLInputElement>('input[name="confirm"]')?.focus()
      return
    }
    sending.current = true
    setBusy(true)
    setError(undefined)
    setNotice('')
    try {
      // Send secrets directly, without storing them in the mutation cache.
      const options = { timeout: 15000 }
      let result
      if (configured) {
        const parsed = changeTransactionPinSchema.parse({
          currentPassword,
          currentTransactionPin: values.get('current'),
          newTransactionPin: next,
          confirmNewTransactionPin: confirm,
        })
        result = await changeTransactionPin(
          {
            currentPassword: parsed.currentPassword,
            currentTransactionPin: parsed.currentTransactionPin,
            newTransactionPin: parsed.newTransactionPin,
          },
          options,
        )
      } else {
        const parsed = setupTransactionPinSchema.parse({
          currentPassword,
          transactionPin: next,
          confirmTransactionPin: confirm,
        })
        result = await setupTransactionPin(
          { currentPassword: parsed.currentPassword, transactionPin: parsed.transactionPin },
          options,
        )
      }
      if (result?.configured !== true) throw Error()
      if (useAuthStore.getState().accessToken !== session) return
      const key = transactionPinKeys.status(companyId)
      client.setQueryData([...key, userId], { configured: true })
      void client.invalidateQueries({ queryKey: key })
      setNotice(configured ? 'PIN modifié.' : 'PIN créé.')
    } catch (e) {
      const issue = feedback(e)
      setError(issue)
      if (onClose && issue.field) form.querySelector<HTMLInputElement>(`input[name="${issue.field}"]`)?.focus()
      if (e instanceof AppApiError && e.statusCode === 409) void status.refetch()
    } finally {
      form.reset()
      sending.current = false
      setBusy(false)
    }
  }
  const retry = <button type="button" className="btn" onClick={() => void status.refetch()}>Réessayer</button>
  const content = !enabled ? (
    <p role="alert">Accès au PIN indisponible.</p>
  ) : notice && onClose ? (
    <>
      <p role="status">{notice}</p>
      <div className="personal-dialog-actions">
        <button type="button" className="btn primary" autoFocus onClick={close}>Terminer</button>
      </div>
    </>
  ) : status.error || status.isPaused || (status.isSuccess && typeof configured !== 'boolean') ? (
    <div className="stack">
      <p role="alert">Le statut du PIN est indisponible.</p>
      {onClose ? <div className="personal-dialog-actions">{retry}</div> : retry}
    </div>
  ) : !status.data ? (
    <p role="status">Vérification du PIN…</p>
  ) : (
    <form
      key={String(configured)}
      className={onClose ? 'akm-pin-form personal-credentials' : 'stack akm-form akm-pin-form'}
      aria-busy={busy}
      onSubmit={submit}
      onInput={() => {
        setError(undefined)
        setNotice('')
      }}
    >
      {onClose ? (
        <PinDialogFields configured={status.data.configured} busy={busy} error={error} />
      ) : (
        <>
          <p className="note">Ce PIN à 6 chiffres est commun à toutes vos entreprises.</p>
          {configured && <PinField label="PIN actuel" name="current" busy={busy} />}
          <div className="duo">
            <PinField label="Nouveau PIN" name="next" busy={busy} />
            <PinField label="Confirmer le PIN" name="confirm" busy={busy} />
          </div>
          <label>
            Mot de passe actuel
            <input type="password" name="password" required readOnly={busy} autoComplete="current-password" />
          </label>
          {error && <p className="notice warn" role="alert">{error.message}</p>}
          {notice && <p role="status">{notice}</p>}
        </>
      )}
      <div className={onClose ? 'personal-dialog-actions' : 'formfoot'}>
        {onClose && (
          <button type="button" className="btn" disabled={busy} onClick={close}>Annuler</button>
        )}
        <button type="submit" disabled={busy} className={onClose ? 'btn primary' : 'btn large primary'}>
          {busy ? 'Confirmation…' : configured ? 'Changer le PIN' : 'Créer mon PIN'}
        </button>
      </div>
    </form>
  )
  const formReady = enabled && status.isSuccess && !status.isPaused && typeof configured === 'boolean' && !notice
  const actionTitle = configured ? 'Modifier le PIN de transaction' : 'Créer le PIN de transaction'
  return onClose ? (
    <ProfileDialog
      title={formReady ? actionTitle : 'PIN de transaction'}
      busy={busy}
      onClose={close}
      focusReady={formReady}
    >
      {content}
    </ProfileDialog>
  ) : (
    <section className="stack akm-form">
      <h1>PIN de transaction</h1>
      {content}
    </section>
  )
}
