import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Building2, ChevronRight, FileUp, Trash2 } from 'lucide-react'
import Dialog from './Dialog'
import ProfileAvatar from './ProfileAvatar'
import { readProfileImage } from './profileImage'
import type { CompanyLogoAccess } from './companyLogoAccess'
import './profile.css'

type LinkAction = {
  onClick: () => void
  disabled?: boolean
}

export function EditLink(props: LinkAction & { label: string }) {
  return <ProfileLink {...props}>Modifier</ProfileLink>
}

export function ProfileLink({ label, children, onClick, disabled }: LinkAction & { label?: string; children: string }) {
  return (
    <button
      type="button"
      className="link personal-edit"
      aria-label={label}
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={(event) => {
        event.currentTarget.focus({ preventScroll: true })
        onClick()
      }}
    >
      {children} <ChevronRight size={14} aria-hidden />
    </button>
  )
}

export function ProfileDialog({ title, busy, onClose, children, focusReady = true }: {
  title: string
  busy: boolean
  onClose: () => void
  children: ReactNode
  focusReady?: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!focusReady) return
    container.current?.querySelector<HTMLElement>('[data-initial-focus], input:not([hidden]), textarea, .personal-upload')?.focus()
  }, [focusReady])
  return (
    <div className="personal-editor" ref={container}>
      <Dialog wide title={title} closeDisabled={busy} onClose={() => { if (!busy) onClose() }}>
        {children}
      </Dialog>
    </div>
  )
}

export function CompanyMark({ logo }: { logo?: string }) {
  return (
    <span className="personal-company-mark" aria-hidden>
      {logo ? <ProfileAvatar avatar={logo} initials="" /> : <Building2 size={20} />}
    </span>
  )
}

type ImageProps = {
  kind: 'photo' | 'logo'
  initials?: string
  name: string
  value: string
  busy: boolean
  revision: number
  onSave: (image: string, revision: number) => Promise<void>
  refresh: () => Promise<void>
}

export function ImageEditor(props: ImageProps) {
  const { name, initials, value, kind, busy, revision, onSave, refresh } = props
  const [editing, setEditing] = useState<{ value: string; revision: number }>()
  const [message, setMessage] = useState('')
  const isLogo = kind === 'logo'
  const title = isLogo ? 'Modifier le logo de l’entreprise' : 'Modifier la photo de profil'
  const portrait = (image: string) => isLogo
    ? <CompanyMark logo={image} />
    : <ProfileAvatar avatar={image} initials={initials ?? ''} />
  return (
    <div className="personal-contact">
      {portrait(value)}
      <EditLink label={title} disabled={busy} onClick={() => {
        setEditing({ value, revision })
        setMessage('')
      }} />
      {message && <small role="status">{message}</small>}
      {editing && (
        <ImageDialog
          title={title}
          isLogo={isLogo}
          name={name}
          portrait={portrait}
          original={editing.value}
          changed={editing.revision !== revision}
          busy={busy}
          close={() => setEditing(undefined)}
          reload={() => {
            setEditing(undefined)
            void refresh()
          }}
          save={async (image) => {
            await onSave(image, editing.revision)
            setEditing(undefined)
            setMessage(isLogo ? (image ? 'Logo enregistré.' : 'Logo retiré.') :
              (image ? 'Photo enregistrée.' : 'Photo retirée.'))
          }}
        />
      )}
    </div>
  )
}

export function CompanyLogoEditor({ access, name }: { access: CompanyLogoAccess; name: string }) {
  if (access.loading) return <span role="status">Chargement du logo…</span>
  if (!access.data)
    return (
      <div>
        <p role="alert">Logo indisponible.</p>
        <button type="button" className="link" disabled={access.refreshing} onClick={() => void access.refresh()}>
          Réessayer
        </button>
      </div>
    )
  return (
    <ImageEditor
      key={access.data.companyId + '/' + access.data.userId}
      kind="logo"
      name={name}
      value={access.data.logo}
      revision={access.data.revision}
      busy={access.saving || access.refreshing}
      onSave={access.save}
      refresh={access.refresh}
    />
  )
}

function ImageDialog({ title, isLogo, name, portrait, original, changed, busy, close, reload, save }: {
  title: string
  isLogo: boolean
  name: string
  portrait: (image: string) => ReactNode
  original: string
  changed: boolean
  busy: boolean
  close: () => void
  reload: () => void
  save: (image: string) => Promise<void>
}) {
  const file = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState(original)
  const [dragging, setDragging] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [failed, setFailed] = useState(false)
  const lock = useRef(false)
  const blocked = busy || processing || changed || failed
  const reloadLabel = isLogo ? 'Recharger le logo' : 'Recharger le profil'
  const subject = isLogo ? 'le logo' : 'la photo'
  async function choose(files: FileList | null) {
    if (lock.current || blocked || !files?.length) return
    if (files.length !== 1) return setError('Sélectionnez une seule image.')
    lock.current = true
    setProcessing(true)
    setError('')
    try {
      setPreview(await readProfileImage(files[0], isLogo ? 'contain' : 'cover'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Image illisible.')
    } finally {
      setProcessing(false)
      lock.current = false
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (lock.current || blocked || preview === original || error) return
    lock.current = true
    try {
      await save(preview)
    } catch (e) {
      setFailed(true)
      setError((e as Error).message)
    } finally {
      lock.current = false
    }
  }
  return (
    <ProfileDialog title={title} onClose={close} busy={busy}>
      <form onSubmit={submit} onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
        <p className="note">
          {isLogo
            ? 'Le logo s’affiche à côté du nom de l’entreprise dans Akera. Ses proportions sont conservées.'
            : 'Votre photo s’affiche dans votre profil et le menu Mon compte. Elle sera recadrée au centre.'}
        </p>
        <div className="personal-preview">
          {portrait(preview)}
          <span>{name}</span>
          {preview && (
            <button
              type="button"
              className="btn personal-remove"
              disabled={blocked}
              aria-label={'Retirer ' + subject}
              onClick={() => {
                setPreview('')
                setError('')
              }}
            >
              <Trash2 size={15} aria-hidden /> Retirer
            </button>
          )}
        </div>
        <input
          ref={file}
          type="file"
          hidden
          accept="image/jpeg,image/png"
          aria-label={isLogo ? 'Logo de l’entreprise' : 'Photo de profil'}
          disabled={blocked}
          onChange={(event) => {
            void choose(event.currentTarget.files)
            event.currentTarget.value = ''
          }}
        />
        <div>
          <p className="personal-upload-label">
            {isLogo ? 'Choisir un nouveau logo' : 'Choisir une nouvelle photo'}
          </p>
          <button
            type="button"
            className="personal-upload"
            data-dragging={dragging || undefined}
            disabled={blocked}
            onClick={() => file.current?.click()}
            onDragOver={(event) => {
              event.preventDefault()
              if (!blocked) setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault()
              setDragging(false)
              void choose(event.dataTransfer.files)
            }}
          >
            <FileUp size={24} aria-hidden />
            <span>Glissez-déposez une image ici ou cliquez pour la choisir.
              <small>JPEG ou PNG, 5 Mio maximum.</small>
            </span>
          </button>
        </div>
        {processing && <p role="status">Préparation de l’image…</p>}
        {!preview && original && !processing && (
          <p role="status">Enregistrez pour retirer {subject}.</p>
        )}
        {(error || changed) && (
          <p className="red" role="alert">
            {changed ? 'Les données ont changé. Rechargez-les avant de continuer.' : error}
          </p>
        )}
        <div className="personal-dialog-actions">
          <button type="button" className="btn" onClick={close} disabled={busy}>Annuler</button>
          {changed || failed ? (
            <button type="button" className="btn primary" disabled={busy} onClick={reload}>
              {reloadLabel}
            </button>
          ) : (
            <button className="btn primary" type="submit" disabled={blocked || !!error || preview === original}>
              {busy ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          )}
        </div>
      </form>
    </ProfileDialog>
  )
}
