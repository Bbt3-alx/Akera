import { useRef, useState, type FormEvent } from 'react'
import { logout } from '../auth/api'
import { ProfileDialog } from './ProfileEditors'

export default function LogoutDialog({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState<'confirm' | 'pending' | 'failed'>('confirm')
  const pending = state === 'pending'
  const sending = useRef(false)

  function close() {
    if (!sending.current) onClose()
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (sending.current) return
    sending.current = true
    setState('pending')
    try {
      await logout()
      onClose()
    } catch {
      setState('failed')
    } finally {
      sending.current = false
    }
  }

  return (
    <ProfileDialog title="Se déconnecter ?" busy={pending} onClose={close}>
      <form className="personal-credentials" aria-busy={pending} onSubmit={confirm}>
        <p>Vous devrez vous reconnecter pour accéder à Akera dans ce navigateur.</p>
        {state === 'failed' && <p className="red" role="alert">Déconnexion impossible. Réessayez.</p>}
        <div className="personal-dialog-actions">
          <button type="button" className="btn" data-initial-focus disabled={pending} onClick={close}>
            Annuler
          </button>
          <button type="submit" className="btn primary" disabled={pending}>
            {pending ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
        </div>
      </form>
    </ProfileDialog>
  )
}
