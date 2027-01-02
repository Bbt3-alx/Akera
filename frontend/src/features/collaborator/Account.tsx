import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import ChangePassword from '../manager/ChangePassword'
import LogoutDialog from '../manager/LogoutDialog'
import { EditLink, ProfileDialog, ProfileLink } from '../manager/ProfileEditors'
import { PinField } from '../manager/TransactionPin'
import { personalChanges, type Theme } from '../manager/profileAccess'
import type { TransactionPinStatus } from '../security/types'
import { labels } from './accessData'
import { notifyPinChange, pinPath, useLocalPin, useLocalProfile } from './localProfile'

type Props = {
  companyId: string
  memberId: string
  permissions: string[]
  onPinReady?: () => void
}

function PinForm({
  companyId,
  memberId,
  configured,
  onPinReady,
  close,
}: Omit<Props, 'permissions'> & {
  configured: boolean
  close: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const client = useQueryClient()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending.current) return
    const form = event.currentTarget
    const data = new FormData(form)
    const next = data.get('next')
    if (next !== data.get('confirmation')) {
      setError('Les deux saisies du PIN doivent être identiques.')
      form.querySelector<HTMLInputElement>('[name="confirmation"]')?.focus()
      return
    }
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const status = await http.request<unknown, TransactionPinStatus>({
        url: pinPath(companyId, memberId),
        method: configured ? 'PATCH' : 'POST',
        timeout: 15000,
        data: {
          currentPassword: data.get('password'),
          ...(configured
            ? { currentTransactionPin: data.get('current'), newTransactionPin: next }
            : { transactionPin: next }),
        },
      })
      if (!status.configured) throw Error()
      notifyPinChange()
      await client.invalidateQueries({ queryKey: ['localPin'] })
      void client.invalidateQueries({ queryKey: ['security', 'transactionPin'] })
      if (form.isConnected) onPinReady?.()
    } catch (e) {
      if (e instanceof AppApiError && e.errorCode === 'INVALID_CURRENT_PIN')
        setError('PIN actuel incorrect.')
      else if (e instanceof AppApiError && e.errorCode === 'INVALID_PASSWORD')
        setError('Mot de passe actuel incorrect.')
      else if (e instanceof AppApiError && e.statusCode === 429)
        setError('Trop de tentatives. Patientez avant de réessayer.')
      else {
        setError('Modification non confirmée. Vérifiez le statut de votre PIN.')
        void client.invalidateQueries({ queryKey: ['localPin'] })
      }
    } finally {
      form.reset()
      sending.current = false
      setBusy(false)
    }
  }
  return (
    <ProfileDialog
      title={configured ? 'Changer mon PIN' : 'Créer mon PIN'}
      busy={busy}
      onClose={close}
    >
      <form className="personal-credentials" onSubmit={submit} aria-busy={busy}>
        <p>Ce PIN personnel à six chiffres s’applique à tous vos espaces.</p>
        {configured && <PinField name="current" label="PIN actuel" busy={busy} />}
        <PinField name="next" label="Nouveau PIN" busy={busy} />
        <PinField name="confirmation" label="Confirmer le PIN" busy={busy} />
        <label>
          Mot de passe actuel
          <input
            name="password"
            type="password"
            autoComplete="current-password"
            required
            readOnly={busy}
          />
        </label>
        {error && (
          <p className="red" role="alert">
            {error}
          </p>
        )}
        <div className="personal-dialog-actions">
          <button className="btn" type="button" disabled={busy} onClick={close}>
            Annuler
          </button>
          <button className="btn primary" type="submit" disabled={busy}>
            {busy ? 'Enregistrement…' : 'Enregistrer le PIN'}
          </button>
        </div>
      </form>
    </ProfileDialog>
  )
}

export default function Account({ companyId, memberId, permissions, onPinReady }: Props) {
  const access = useLocalProfile(companyId, memberId)
  const { user, profile, saving } = access
  const pin = useLocalPin(companyId, memberId)
  const configured = pin.data?.configured
  const [dialog, setDialog] = useState<'pin' | 'profile' | 'logout'>()
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const close = () => {
    setDialog(undefined)
    setError('')
  }
  const saved = (text: string) => {
    close()
    setNotice(text)
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile || saving) return
    const data = new FormData(event.currentTarget)
    try {
      const patch = personalChanges(profile, {
        ...profile,
        phone: String(data.get('phone')),
        preferredName: String(data.get('preferredName')),
      })
      if (Object.keys(patch).length) await access.save(patch)
      saved('Profil enregistré.')
    } catch (e) {
      setError((e as Error).message)
    }
  }

  return (
    <div className="akm-personal">
      <h1>Mon compte</h1>
      <section>
        <h2>Mes autorisations</h2>
        <ul>
          {permissions.map((key) => (
            <li key={key}>{labels[key]}</li>
          ))}
        </ul>
      </section>
      {notice && <p role="status">{notice}</p>}
      {access.loading ? (
        <p role="status">Chargement du profil…</p>
      ) : !user || !profile ? (
        <div>
          <p role="alert">Profil indisponible.</p>
          <button className="btn" onClick={() => void access.refresh()}>
            Réessayer
          </button>
        </div>
      ) : (
        <section>
          <h2>Profil et sécurité</h2>
          <div className="personal-row">
            <span>Identité</span>
            <div className="personal-contact">
              <strong>{profile.preferredName || user.firstName + ' ' + user.lastName}</strong>
              <span>{user.email}</span>
              {profile.phone && <span>{profile.phone}</span>}
              <EditLink
                label="Modifier mon profil"
                disabled={saving}
                onClick={() => setDialog('profile')}
              />
            </div>
          </div>
          <div className="personal-row">
            <span>PIN de transaction</span>
            <div className="personal-contact">
              {pin.isError || pin.isPaused ? (
                <>
                  <p role="alert">Statut du PIN indisponible.</p>
                  <button className="btn" onClick={() => void pin.refetch()}>
                    Réessayer
                  </button>
                </>
              ) : typeof configured === 'boolean' ? (
                <ProfileLink onClick={() => setDialog('pin')}>
                  {configured ? 'Changer mon PIN' : 'Créer mon PIN'}
                </ProfileLink>
              ) : (
                <p role="status">Vérification du PIN…</p>
              )}
            </div>
          </div>
          <ChangePassword access={access} email={user.email} />
          <div className="personal-row">
            <label htmlFor="local-theme">Apparence</label>
            <select
              id="local-theme"
              disabled={saving || access.refreshing}
              value={access.selectedTheme}
              onChange={(event) => {
                setError('')
                void access.save({ theme: event.target.value as Theme }).then(
                  () => setNotice('Apparence enregistrée.'),
                  (e) => setError(e.message),
                )
              }}
            >
              <option value="system">Système</option>
              <option value="light">Clair</option>
              <option value="dark">Sombre</option>
            </select>
          </div>
          {dialog === 'profile' && (
            <ProfileDialog title="Modifier mon profil" busy={saving} onClose={close}>
              <form onSubmit={saveProfile} className="personal-credentials">
                <label>
                  Nom d’usage
                  <input
                    name="preferredName"
                    defaultValue={profile.preferredName}
                    autoComplete="nickname"
                    maxLength={40}
                    readOnly={saving}
                  />
                </label>
                <label>
                  Téléphone
                  <input
                    name="phone"
                    type="tel"
                    defaultValue={profile.phone}
                    autoComplete="tel"
                    readOnly={saving}
                  />
                </label>
                {error && (
                  <p role="alert" className="red">
                    {error}
                  </p>
                )}
                <div className="personal-dialog-actions">
                  <button type="button" className="btn" disabled={saving} onClick={close}>
                    Annuler
                  </button>
                  <button type="submit" className="btn primary" disabled={saving}>
                    {saving ? 'Enregistrement…' : 'Enregistrer'}
                  </button>
                </div>
              </form>
            </ProfileDialog>
          )}
        </section>
      )}
      {error && !dialog && (
        <p role="alert" className="red">
          {error}
        </p>
      )}
      <div className="personal-row">
        <Link to="/select-company">Mes espaces</Link>
        <ProfileLink onClick={() => setDialog('logout')}>Se déconnecter</ProfileLink>
      </div>
      {dialog === 'pin' && typeof configured === 'boolean' && (
        <PinForm
          companyId={companyId}
          memberId={memberId}
          configured={configured}
          close={close}
          onPinReady={() => {
            saved('PIN enregistré.')
            onPinReady?.()
          }}
        />
      )}
      {dialog === 'logout' && <LogoutDialog onClose={close} />}
    </div>
  )
}
