import { useRef, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import type { AuthUser } from '../auth/types'
import { useTransactionPinStatus } from '../security/hooks'
import {
  categories,
  conflict,
  noticeLabels,
  personalChanges,
  type Profile,
  type ProfileAccess,
} from './profileAccess'
import { EditLink, ImageEditor, ProfileDialog, ProfileLink } from './ProfileEditors'
import ProfileAvatar from './ProfileAvatar'
import ChangePassword from './ChangePassword'
import ChangeEmail from './ChangeEmail'
import LogoutDialog from './LogoutDialog'
import type { ManagerProps } from './types'
import './profile.css'

type Props = Pick<ManagerProps, 'go' | 'selected'> & {
  user: AuthUser
  initials: string
  access: ProfileAccess
  roleLabel?: string
  labels?: typeof noticeLabels
}
type Loaded = Props & { data: Profile }
const sections = [
  [undefined, 'Identité'],
  ['notifications', 'Notifications'],
  ['security', 'Sécurité'],
] as const

const contacts = [
  {
    key: 'preferredName',
    id: 'preferred-name',
    label: 'Nom d’usage',
    action: 'Modifier le nom d’usage',
    hint: 'Facultatif. Utilisé pour vous accueillir, sans changer le nom des reçus.',
  },
  {
    key: 'phone',
    id: 'contact-phone',
    label: 'Téléphone',
    action: 'Modifier le téléphone',
    hint: 'Contact facultatif, de 8 à 15 chiffres. Ce numéro ne sert pas à la connexion.',
  },
] as const

type Contact = (typeof contacts)[number]

function Identity({ data, user, initials, access, selected }: Loaded) {
  const [editor, setEditor] = useState<{ contact: Contact; original: string; value: string }>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const sending = useRef(false)
  const busy = access.saving || access.refreshing
  const stale = editor && editor.original !== data[editor.contact.key]
  function close() {
    setEditor(undefined)
    setError('')
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!editor || busy || sending.current || stale) return
    sending.current = true
    setError('')
    try {
      const changes = personalChanges(data, { ...data, [editor.contact.key]: editor.value })
      if (Object.keys(changes).length) await access.save(changes)
      close()
      setNotice(Object.keys(changes).length ? 'Profil enregistré.' : 'Aucune modification.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      sending.current = false
    }
  }
  if (selected) return null
  return (
    <>
      <div className="personal-identity">
        <div className="personal-row personal-photo">
          <span>Photo de profil</span>
          <ImageEditor
            kind="photo"
            name={user.firstName + ' ' + user.lastName}
            initials={initials}
            value={data.avatar}
            revision={data.revision}
            busy={busy}
            onSave={(avatar) => access.save({ avatar })}
            refresh={access.refresh}
          />
        </div>
        <div className="personal-row">
          <span>Adresse e-mail</span>
          <div className="personal-contact">
            <strong>{user.email}</strong>
            {user.isVerified && (
              <small className="verified">
                <Check size={14} aria-hidden /> Adresse vérifiée
              </small>
            )}
            <ChangeEmail key={user.email} email={user.email} access={access} />
          </div>
        </div>
        {contacts.map((contact) => (
          <div className="personal-row" key={contact.key}>
            <span>{contact.label}</span>
            <div className="personal-contact">
              {data[contact.key] ? <strong>{data[contact.key]}</strong> : <span className="muted">Non renseigné</span>}
              <EditLink
                label={contact.action}
                disabled={busy}
                onClick={() => {
                  setEditor({ contact, original: data[contact.key], value: data[contact.key] })
                  setNotice('')
                }}
              />
            </div>
          </div>
        ))}
        {notice && <p role="status" className="personal-status">{notice}</p>}
      </div>
      {editor && (
        <ProfileDialog title={editor.contact.action} busy={access.saving} onClose={close}>
          <form onSubmit={submit}>
            <div>
              <label htmlFor={editor.contact.id}>{editor.contact.label}</label>
              <input
                id={editor.contact.id}
                name={editor.contact.key}
                type={editor.contact.key === 'phone' ? 'tel' : 'text'}
                autoComplete={editor.contact.key === 'phone' ? 'tel' : 'nickname'}
                aria-describedby={error || stale ? 'personal-help personal-error' : 'personal-help'}
                placeholder={editor.contact.key === 'preferredName' ? user.firstName : undefined}
                readOnly={access.saving}
                value={editor.value}
                onChange={(event) => {
                  setEditor({ ...editor, value: event.target.value })
                  setError('')
                }}
              />
              <small id="personal-help">{editor.contact.hint}</small>
            </div>
            {(error || stale) && (
              <p id="personal-error" role="alert" className="red">{stale ? conflict : error}</p>
            )}
            <div className="personal-dialog-actions">
              <button type="button" className="btn" disabled={access.saving} onClick={close}>
                Annuler
              </button>
              {error || stale ? (
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={() => {
                    close()
                    void access.refresh()
                  }}
                >
                  Recharger le profil
                </button>
              ) : (
                <button type="submit" disabled={busy || editor.value === editor.original} className="btn primary">
                  {access.saving ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              )}
            </div>
          </form>
        </ProfileDialog>
      )}
    </>
  )
}

function NotificationPreferences({ data, access, labels = noticeLabels }: Pick<Loaded, 'data' | 'access' | 'labels'>) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const busy = access.saving || access.refreshing
  async function update(notifications: Profile['notifications']) {
    if (busy) return
    setMessage('')
    setError('')
    try {
      await access.save({ notifications })
      setMessage('Préférences de notification enregistrées.')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <>
      <section>
        <h2>Notifications dans Akera</h2>
        <p className="note">
          Choisissez les rappels de la cloche. Ils suivent le registre de l’entreprise active, à chaque
          actualisation.
        </p>
        {categories.map((key) => (
          <label className="personal-switch" key={key}>
            <span>
              {labels[key][0]}
              <small>{labels[key][1]}</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={data.notifications[key]}
              aria-disabled={busy}
              onChange={(e) => void update({ ...data.notifications, [key]: e.target.checked })}
            />
          </label>
        ))}
        <small>Les contrôles obligatoires et les e-mails de sécurité restent actifs.</small>
      </section>
      <p role="status">{access.saving ? 'Enregistrement…' : message}</p>
      {error && (
        <div className="stack">
          <p className="notice warn" role="alert">
            {error}
          </p>
          <button
            className="btn"
            disabled={busy}
            onClick={() => {
              setError('')
              void access.refresh()
            }}
          >
            Recharger le profil
          </button>
        </div>
      )}
    </>
  )
}

function CurrentSession() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <div className="personal-row personal-session">
        <span>Session actuelle</span>
        <div className="personal-contact">
          <ProfileLink onClick={() => setOpen(true)}>Se déconnecter</ProfileLink>
        </div>
      </div>
      {open && <LogoutDialog onClose={() => setOpen(false)} />}
    </>
  )
}

function Security({ data, go, access, user }: Loaded) {
  const pin = useTransactionPinStatus(true, data.userId)
  const configured = pin.data?.configured
  const time = data.lastLogin
    ? new Date(data.lastLogin).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })
    : null
  return (
    <section>
      <h2>Accès au compte</h2>
      <div className="personal-row">
        <span>Dernière connexion</span>
        {time ? <time dateTime={data.lastLogin!}>{time}</time> : <span>Non renseignée</span>}
      </div>
      <ChangePassword access={access} email={user.email} />
      <div className="personal-row">
        <span>PIN de transaction</span>
        <div>
          {pin.isError || pin.isPaused || (pin.isSuccess && typeof configured !== 'boolean') ? (
            <div>
              <p role="alert">Statut du PIN indisponible.</p>
              <button className="btn quiet" onClick={() => void pin.refetch()}>
                Réessayer
              </button>
            </div>
          ) : typeof configured === 'boolean' ? (
            <div className="personal-contact">
              <strong>{configured ? 'Configuré' : 'À configurer'}</strong>
              <ProfileLink
                label={configured ? 'Modifier le PIN de transaction' : 'Créer le PIN de transaction'}
                onClick={() => go('security')}
              >
                {configured ? 'Modifier' : 'Créer'}
              </ProfileLink>
            </div>
          ) : (
            <p role="status">Vérification du PIN…</p>
          )}
        </div>
      </div>
      <CurrentSession />
    </section>
  )
}

export default function ManagerProfile(props: Props) {
  const { access, go, user, initials } = props
  // Keep old preferences links usable and fall back to Identité for retired sections.
  const selected = props.selected === 'preferences'
    ? 'notifications'
    : sections.find(([key]) => key === props.selected)?.[0]
  const data = access.profile
  return (
    <div className="akm-personal">
      {data && !access.loading ? (
        <div className="personal-heading" role="group" aria-label="Mon profil">
          <ProfileAvatar avatar={data.avatar} initials={initials} />
          <div className="personal-name">
            <h1>
              {user.firstName} {user.lastName}
            </h1>
            <span className="personal-role">{props.roleLabel ?? 'Gestionnaire'}</span>
          </div>
        </div>
      ) : (
        <h1>Mon profil</h1>
      )}
      <div role="group" aria-label="Rubriques du profil" className="personal-nav">
        {sections.map(([key, label]) => (
          <button
            key={label}
            type="button"
            aria-pressed={selected === key}
            onClick={() => go('profile', key)}
          >
            {label}
          </button>
        ))}
      </div>
      {access.loading ? (
        <p role="status">Chargement du profil…</p>
      ) : !data ? (
        <div className="stack">
          <p role="alert">Votre profil est indisponible.</p>
          <button className="btn" onClick={() => void access.refresh()} disabled={access.refreshing}>
            Réessayer
          </button>
        </div>
      ) : (
        <>
          <Identity {...props} selected={selected} data={data} />
          {selected === 'notifications' && <NotificationPreferences access={access} data={data} labels={props.labels} />}
          {selected === 'security' && <Security {...props} data={data} />}
        </>
      )}
    </div>
  )
}
