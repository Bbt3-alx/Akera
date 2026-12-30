import { useState, useRef, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { ManagerProps } from './types'

export function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="line">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

export function Item({
  name,
  meta,
  children,
  onClick,
}: {
  name: string
  meta?: string
  children?: ReactNode
  onClick: () => void
}) {
  return (
    <button type="button" className="tr-row" onClick={onClick}>
      <span>
        {name}
        <small>{meta}</small>
      </span>
      <span>{children}</span>
      <ChevronRight size={16} aria-hidden />
    </button>
  )
}

export function NumberField({
  name = 'amount',
  label,
  onValue,
  max,
  zero = false,
}: {
  name?: string
  label: string
  onValue?: (n: number) => void
  max?: number
  zero?: boolean
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        required
        type="number"
        inputMode="numeric"
        step={1}
        min={zero ? 0 : 1}
        max={max ?? Number.MAX_SAFE_INTEGER}
        onChange={(e) => onValue?.(Number(e.target.value))}
      />
    </label>
  )
}

export function Reason() {
  return (
    <label>
      Motif
      <input required name="reason" maxLength={300} />
    </label>
  )
}

export function Command({
  api,
  action,
  params,
  submit,
  children,
  onDone,
}: {
  api: ManagerProps
  action: string
  params?: Record<string, unknown>
  submit: string
  children: ReactNode
  onDone: (id?: string) => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const message = useRef<HTMLParagraphElement>(null)
  const [revision] = useState(api.state.revision)
  const stale = revision !== api.state.revision
  return (
    <form
      className="stack tr-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (api.pending || busy || stale) return
        const form = e.currentTarget
        const payload: Record<string, unknown> = { ...params }
        const data = new FormData(form)
        data.forEach((value, name) => (payload[name] = value))
        for (const box of form.querySelectorAll<HTMLInputElement>('input[type=checkbox]'))
          payload[box.name] = box.checked
        const pin = form.elements.namedItem('pin') as HTMLInputElement
        pin.value = ''
        setError('')
        setBusy(true)
        try {
          const result = await api.run(action, payload)
          onDone(typeof result?.id === 'string' ? result.id : undefined)
        } catch (ex) {
          setError(ex instanceof Error ? ex.message : 'Impossible de confirmer cette opération.')
          requestAnimationFrame(() => message.current?.focus())
        } finally {
          setBusy(false)
        }
      }}
    >
      {children}
      <label>
        PIN de transaction
        <input
          type="password"
          name="pin"
          inputMode="numeric"
          maxLength={6}
          pattern="[0-9]{6}"
          required
          autoComplete="off"
        />
      </label>
      <p ref={message} tabIndex={-1} role="alert">
        {stale ? 'Les soldes ont changé. Fermez ce volet et vérifiez-les avant de confirmer.' : error}
      </p>
      <button className="btn primary large" disabled={api.pending || busy || stale}>
        {busy ? 'Confirmation…' : submit}
      </button>
    </form>
  )
}

export function Filter({
  search,
  setSearch,
  status,
  setStatus,
  options,
  label,
}: {
  search: string
  setSearch: (v: string) => void
  status: string
  setStatus: (v: string) => void
  options: Record<string, string>
  label: string
}) {
  return (
    <div className="duo">
      <label>
        {label}
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <label>
        État
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Tous les états</option>
          {Object.entries(options).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
