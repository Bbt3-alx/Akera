import { useRef, useState, type FormEvent } from 'react'
import { AppApiError } from '../../shared/api/types'
import { EditLink, ProfileDialog } from './ProfileEditors'
import type { PasswordChange, ProfileAccess } from './profileAccess'

const title = 'Modifier le mot de passe'
type Props = { access: ProfileAccess; email: string }
const fields = [
  ['currentPassword', 'Mot de passe actuel'],
  ['newPassword', 'Nouveau mot de passe'],
  ['confirmPassword', 'Confirmer le nouveau mot de passe'],
] as const
type Problem = { field?: keyof PasswordChange; message: string }
const reused: Problem = {
  field: 'newPassword',
  message: 'Choisissez un mot de passe différent de l’actuel.',
}
const mismatch: Problem = {
  field: 'confirmPassword',
  message: 'Les deux mots de passe ne correspondent pas.',
}

function validate({ currentPassword, newPassword, confirmPassword }: PasswordChange): Problem | undefined {
  if (!currentPassword) return { field: 'currentPassword', message: 'Saisissez votre mot de passe actuel.' }
  if (!newPassword.trim() || [...newPassword].length < 8)
    return { field: 'newPassword', message: 'Utilisez au moins 8 caractères, pas uniquement des espaces.' }
  // Akera escapes angle brackets before comparing the password at sign-in.
  const encoded = newPassword.replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  if (new TextEncoder().encode(encoded).length > 72)
    return { field: 'newPassword', message: 'Raccourcissez le mot de passe. Certains caractères comptent pour plusieurs octets.' }
  if (newPassword === currentPassword) return reused
  if (newPassword !== confirmPassword) return mismatch
}

function feedback(error: unknown): Problem {
  if (error instanceof AppApiError) {
    if (error.statusCode === 429)
      return { message: 'Trop de tentatives. Patientez avant de réessayer.' }
    if (error.errorCode === 'CURRENT_PASSWORD_INVALID')
      return { field: 'currentPassword', message: 'Le mot de passe actuel est incorrect.' }
    if (error.errorCode === 'PASSWORD_REUSED') return reused
    if (error.errorCode === 'PASSWORD_MISMATCH') return mismatch
    if (error.statusCode === 422 || error.statusCode === 400 || error.statusCode === 413)
      return { message: 'Vérifiez les trois champs avant de réessayer.' }
  }
  return { message: 'Modification non confirmée. Vérifiez votre connexion avant de réessayer.' }
}

export default function ChangePassword({ access, email }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="personal-row">
        <span>Mot de passe</span>
        <div className="personal-contact">
          <strong aria-hidden="true">••••••••</strong>
          <EditLink
            label={title}
            disabled={access.saving || access.refreshing}
            onClick={() => setOpen(true)}
          />
        </div>
      </div>
      {open && <PasswordDialog access={access} email={email} close={() => setOpen(false)} />}
    </>
  )
}

function PasswordDialog({ access, email, close }: Props & { close: () => void }) {
  const [problem, setProblem] = useState<Problem>()
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  const busy = pending || access.saving

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending.current || busy) return
    const form = event.currentTarget
    const input = (key: keyof PasswordChange) => form.elements.namedItem(key) as HTMLInputElement
    const values = {
      currentPassword: input('currentPassword').value,
      newPassword: input('newPassword').value,
      confirmPassword: input('confirmPassword').value,
    }
    const issue = validate(values)
    setProblem(issue)
    if (issue?.field) return input(issue.field).focus()
    sending.current = true
    setPending(true)
    try {
      await access.changePassword(values)
      form.reset()
    } catch (error) {
      if (!form.isConnected) return
      const issue = feedback(error)
      setProblem(issue)
      if (issue.field === 'currentPassword') input(issue.field).value = ''
      if (issue.field) input(issue.field).focus()
    } finally {
      sending.current = false
      setPending(false)
    }
  }

  return (
    <ProfileDialog title={title} busy={busy} onClose={close}>
      <form
        id="change-password"
        className="personal-credentials"
        aria-busy={busy}
        noValidate
        onSubmit={submit}
        onInput={() => setProblem(undefined)}
      >
        <input type="hidden" hidden name="username" autoComplete="username" value={email} />
        {fields.map(([key, label]) => {
          const invalid = problem?.field === key
          return (
            <div key={key}>
              <label htmlFor={key}>{label}</label>
              <input
                id={key}
                type="password"
                name={key}
                required
                readOnly={busy}
                autoComplete={key === 'currentPassword' ? 'current-password' : 'new-password'}
                aria-invalid={invalid}
                aria-describedby={invalid ? 'password-error' : key === 'newPassword' ? 'password-hint' : undefined}
              />
              {key === 'newPassword' && (
                <small id="password-hint">Au moins 8 caractères, 72 octets maximum.</small>
              )}
              {invalid && <small id="password-error" role="alert">{problem.message}</small>}
            </div>
          )
        })}
        <p>Ce changement concerne toutes vos entreprises. Vous devrez vous reconnecter sur tous vos appareils.</p>
        {problem && !problem.field && <p className="red" role="alert">{problem.message}</p>}
        <div className="personal-dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={close}>
            Annuler
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            {pending ? 'Modification…' : 'Enregistrer le mot de passe'}
          </button>
        </div>
      </form>
    </ProfileDialog>
  )
}
