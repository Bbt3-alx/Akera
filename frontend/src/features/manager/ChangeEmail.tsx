import { useEffect, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { AppApiError } from '../../shared/api/types'
import { EditLink, ProfileDialog } from './ProfileEditors'
import type { EmailChallenge, ProfileAccess } from './profileAccess'

const title = 'Modifier l’adresse e-mail'
type Props = { email: string; access: ProfileAccess }

export default function ChangeEmail({ email, access }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <EditLink
        label={title}
        disabled={access.saving || access.refreshing}
        onClick={() => setOpen(true)}
      />
      {open && <EmailDialog email={email} access={access} close={() => setOpen(false)} />}
    </>
  )
}

function EmailDialog({ email, access, close }: Props & { close: () => void }) {
  const [address, setAddress] = useState('')
  const [challenge, setChallenge] = useState<EmailChallenge>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  const form = useRef<HTMLFormElement>(null)
  const busy = pending || access.saving
  const field = (name: string) => form.current?.elements.namedItem(name) as HTMLInputElement | null
  useEffect(() => {
    if (challenge) field('verificationCode')?.focus()
    else field('newEmail')?.focus()
  }, [challenge])

  function problem(message: string, target?: string) {
    setError(message)
    if (target) field(target)?.focus()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || sending.current) return
    const password = field('currentPassword')
    const code = field('verificationCode')
    const normalized = address.trim().toLowerCase()
    if (!challenge) {
      if (!z.email().max(254).safeParse(normalized).success)
        return problem('Saisissez une adresse e-mail valide.', 'newEmail')
      if (normalized === email.trim().toLowerCase())
        return problem('Choisissez une adresse différente de l’adresse actuelle.', 'newEmail')
      if (!password?.value) return problem('Saisissez votre mot de passe actuel.', 'currentPassword')
    } else if (!code || !/^\d{6}$/.test(code.value.trim())) {
      return problem('Saisissez les six chiffres du code.', 'verificationCode')
    }
    setError('')
    sending.current = true
    setPending(true)
    try {
      if (!challenge && password) {
        const request = await access.requestEmailChange(normalized, password.value)
        setAddress(normalized)
        setChallenge(request)
      } else if (challenge && code) {
        await access.confirmEmailChange(challenge.challengeId, code.value.trim())
      }
    } catch (e) {
      if (e instanceof AppApiError) {
        if (e.errorCode === 'CURRENT_PASSWORD_INVALID')
          return problem('Mot de passe actuel incorrect.', 'currentPassword')
        if (e.errorCode === 'EMAIL_COOLDOWN')
          return problem('Patientez une minute après le dernier envoi avant de redemander un code.')
        if (e.statusCode === 429) return problem('Trop de tentatives. Réessayez dans quelques minutes.')
        if (e.statusCode === 409) {
          setChallenge(undefined)
          return problem('Cette adresse est indisponible. Choisissez une autre adresse.')
        }
        if (challenge && e.statusCode === 400)
          return problem('Code incorrect ou expiré. Vérifiez-le ou demandez un nouveau code.', 'verificationCode')
        if (e.statusCode === 422)
          return problem('Vérifiez votre nouvelle adresse e-mail.', 'newEmail')
      }
      problem(challenge
        ? 'Changement non confirmé. Vérifiez votre connexion avant de réessayer.'
        : 'Envoi du code non confirmé. Vérifiez votre connexion et réessayez.')
    } finally {
      if (password) password.value = ''
      if (code) code.value = ''
      sending.current = false
      setPending(false)
    }
  }

  return (
    <ProfileDialog title={challenge ? 'Vérifier la nouvelle adresse' : title} busy={busy} onClose={close}>
      <form ref={form} noValidate onSubmit={submit}>
        {challenge ? (
          <>
            <p role="status">
              {challenge.delivery === 'console'
                ? 'Mode test. Consultez le journal local du serveur pour obtenir le code destiné à '
                : 'Un code à six chiffres a été envoyé à '}
              <strong>{address}</strong>.
            </p>
            <div key="code">
              <label htmlFor="email-code">Code de vérification</label>
              <input
                className="personal-email-code"
                id="email-code"
                name="verificationCode"
                inputMode="numeric"
                maxLength={6}
                autoComplete="one-time-code"
                aria-describedby="email-help"
                readOnly={busy}
                required
              />
              <small id="email-help">
                Le code expire après 10 minutes. Une fois le changement validé, reconnectez-vous avec cette adresse.
              </small>
            </div>
            <button
              type="button"
              className="link personal-retry-email"
              disabled={busy}
              onClick={() => {
                setError('')
                setChallenge(undefined)
              }}
            >
              Corriger l’adresse ou redemander un code
            </button>
          </>
        ) : (
          <>
            <p>
              Votre adresse de connexion reste <strong>{email}</strong> jusqu’à la vérification
              de la nouvelle adresse. Ce changement concerne toutes vos entreprises Akera.
            </p>
            <div key="address">
              <label htmlFor="new-email">Nouvelle adresse e-mail</label>
              <input
                id="new-email"
                type="email"
                name="newEmail"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                value={address}
                onChange={(event) => { setAddress(event.target.value); setError('') }}
                readOnly={busy}
                required
              />
            </div>
            <div>
              <label htmlFor="email-password">Mot de passe actuel</label>
              <input
                id="email-password"
                type="password"
                name="currentPassword"
                autoComplete="current-password"
                readOnly={busy}
                required
              />
            </div>
          </>
        )}
        {error && <p role="alert" className="red">{error}</p>}
        <div className="personal-dialog-actions">
          <button type="button" className="btn" onClick={close} disabled={busy}>Annuler</button>
          <button type="submit" className="btn primary" disabled={busy}>
            {challenge ? (busy ? 'Vérification…' : 'Valider le changement') : (busy ? 'Envoi…' : 'Envoyer le code')}
          </button>
        </div>
      </form>
    </ProfileDialog>
  )
}
