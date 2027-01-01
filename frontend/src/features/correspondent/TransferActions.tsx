import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Clipboard, FileText, MessageCircle, MessageSquareText } from 'lucide-react'
import { PinField } from '../manager/TransactionPin'
import type { Props } from './types'
import './transfers.css'

export function DetailLine({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="line">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

export function PinAction({
  context,
  submit,
  done,
  label,
  disabled,
  children,
  needsPin = true,
}: {
  context: Props
  submit: (pin: string) => Promise<Record<string, unknown>>
  done: (result: Record<string, unknown>) => void
  label: string
  disabled?: boolean
  needsPin?: boolean
  children?: ReactNode
}) {
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const locked = useRef(false)
  const [start] = useState(context.state)
  const { state, pending } = context
  const busy = pending || sending
  const stale =
    start.revision !== state.revision ||
    start.privateRevision !== state.privateRevision ||
    start.companyId !== state.companyId ||
    start.memberId !== state.memberId
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (stale || busy || disabled || locked.current) return
    const form = event.currentTarget
    const input = form.elements.namedItem('pin') as HTMLInputElement | null
    const pin = input?.value ?? ''
    if (needsPin && !/^[0-9]{6}$/.test(pin)) return
    if (input) input.value = ''
    locked.current = true
    setSending(true)
    setError('')
    try {
      const result = await submit(pin)
      done(result)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Confirmation impossible. Vérifiez votre connexion.')
      input?.focus()
    } finally {
      setSending(false)
      locked.current = false
    }
  }

  if (stale && !sending)
    return (
      <p className="notice warn" role="alert">
        Les données ont changé. Revenez au dossier et vérifiez les montants avant de confirmer.
      </p>
    )
  return (
    <form className="stack akc-operation" onSubmit={send}>
      {children}
      {needsPin && <PinField label="PIN de transaction" name="pin" busy={busy} />}
      {error && <p role="alert">{error}</p>}
      <button className="btn primary large" disabled={busy || disabled}>
        {busy ? 'Vérification…' : label}
      </button>
    </form>
  )
}

export function ReceiptLink({
  context,
  reference,
  label,
}: {
  context: Props
  reference: string
  label: string
}) {
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  async function open() {
    setError('')
    setPending(true)
    try {
      await context.receipt(reference)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Document indisponible. Réessayez dans un instant.')
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="stacked">
      <button type="button" className="btn akc-pdf" onClick={open} disabled={pending}>
        <FileText size={16} aria-hidden />
        {pending ? 'Ouverture…' : label}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function ShareCode({ code, focusCopy = false }: { code: string; focusCopy?: boolean }) {
  const [feedback, setFeedback] = useState('')
  const message = encodeURIComponent(
    'Votre code de retrait Akera est ' +
      code +
      '. Présentez-le avec votre pièce d’identité à chaque retrait.',
  )
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setFeedback('Code copié.')
    } catch {
      setFeedback('Sélectionnez et copiez le code affiché ci-dessus.')
    }
  }
  return (
    <section className="stacked akc-code" aria-label="Code de retrait">
      <p className="meta">Code de retrait</p>
      <p className="value selectable">{code}</p>
      <div className="row">
        <button type="button" className="btn" onClick={copy} autoFocus={focusCopy}>
          <Clipboard size={16} aria-hidden /> Copier
        </button>
        <a className="btn" target="_blank" rel="noreferrer" href={'https://wa.me/?text=' + message}>
          <MessageCircle size={16} aria-hidden /> WhatsApp
        </a>
        <a className="btn" href={'sms:?body=' + message}>
          <MessageSquareText size={16} aria-hidden /> SMS
        </a>
      </div>
      <p className="meta">
        Vérifiez le destinataire avant l’envoi. Le code ne figure pas sur le justificatif.
      </p>
      {feedback && <p role="status">{feedback}</p>}
    </section>
  )
}
