import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Clipboard, FileText, X } from 'lucide-react'
import { PinField } from '../manager/TransactionPin'
import type { OperationProps } from './types'

export function FormTitle({ context, title }: { context: OperationProps; title: string }) {
  return (
    <div className="titlebar">
      <h1>{title}</h1>
      <button
        type="button"
        className="icon"
        aria-label="Quitter la saisie"
        onClick={context.close}
        disabled={context.pending}
      >
        <X size={19} aria-hidden />
      </button>
    </div>
  )
}

// The PIN lives only in the field until submission. Never keep it in state,
// including when validation fails or when the current page is unmounted.
export function Confirmation({
  context,
  label,
  disabled,
  action,
  payload,
  done,
  children,
}: {
  context: OperationProps
  label: string
  disabled?: boolean
  action:
    | 'saveClient'
    | 'collectTransfer'
    | 'requestChange'
    | 'reportDefault'
    | 'repayAdvance'
    | 'revealCode'
  payload: Record<string, unknown>
  done: (result: Record<string, unknown>) => void
  children?: ReactNode
}) {
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const locked = useRef(false)
  const busy = sending || context.pending
  const needsPin = action !== 'saveClient'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked.current || busy || disabled) return
    const input = event.currentTarget.querySelector<HTMLInputElement>('input[name=pin]')
    const pin = input?.value ?? ''
    if (needsPin && !/^[0-9]{6}$/.test(pin)) return
    if (input) input.value = ''
    locked.current = true
    setSending(true)
    setError('')
    try {
      const result = await context.run(action, needsPin ? { ...payload, pin } : payload)
      done(result)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Confirmation impossible. Vérifiez votre connexion.',
      )
      input?.focus()
    } finally {
      setSending(false)
      locked.current = false
    }
  }

  return (
    <form className="stack akc-operation" onSubmit={submit} onChange={() => setError('')}>
      <fieldset disabled={busy}>
        {children}
        {needsPin && <PinField name="pin" label="PIN de transaction" busy={busy} />}
        {error && (
          <p role="alert" className="notice warn">
            {error}
          </p>
        )}
        <button type="submit" className="btn primary large" disabled={busy || disabled}>
          {busy ? 'Vérification…' : label}
        </button>
      </fieldset>
    </form>
  )
}

export function ReceiptButton({
  context,
  id,
  label,
}: {
  context: OperationProps
  id: string
  label: string
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function open() {
    setBusy(true)
    setError('')
    try {
      await context.receipt(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible d’ouvrir le justificatif.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="stacked">
      <button type="button" className="btn akc-pdf" onClick={open} disabled={busy}>
        <FileText size={16} aria-hidden />
        {busy ? 'Ouverture…' : label}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function WithdrawalCode({ code }: { code: string }) {
  const [message, setMessage] = useState('')
  async function copy() {
    try {
      await navigator.clipboard.writeText(code)
      setMessage('Code copié.')
    } catch {
      setMessage('Sélectionnez le code pour le copier.')
    }
  }
  return (
    <section className="stacked akc-code" aria-label="Code de retrait">
      <p className="meta">Code de retrait</p>
      <p className="value selectable">{code}</p>
      <button className="btn" type="button" onClick={copy} autoFocus>
        <Clipboard size={16} aria-hidden />
        Copier le code
      </button>
      <p className="note">
        Remettez ce code uniquement au client. Il ne figure pas sur le justificatif.
      </p>
      {message && <p role="status">{message}</p>}
    </section>
  )
}
