import { X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'

type SurfaceProps = {
  title: string
  children: ReactNode
  onClose: () => void
  panel?: boolean
  busy?: boolean
  fallback?: () => HTMLElement | null
}

// Use the native top layer to keep the background inert, including the rail.
export function SettingsSurface({ title, children, onClose, panel, busy, fallback }: SurfaceProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const label = useId()
  const restore = useRef(fallback)
  useLayoutEffect(() => { restore.current = fallback })
  useLayoutEffect(() => {
    const el = dialog.current!
    const trigger = document.activeElement
    const overflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    if (el.showModal) el.showModal()
    else el.setAttribute('open', '')
    return () => {
      el.close?.()
      document.documentElement.style.overflow = overflow
      queueMicrotask(() => {
        if (document.querySelector('dialog[open]')) return
        const original = trigger instanceof HTMLElement && trigger.isConnected &&
          !trigger.matches('body,:disabled,[hidden]') ? trigger : null
        const target = original ?? restore.current?.() ?? document.querySelector<HTMLElement>('.ak-settings main')
        target?.focus({ preventScroll: true })
      })
    }
  }, [])
  useLayoutEffect(() => {
    const el = dialog.current!
    el.scrollTop = 0
    const first = el.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)') ??
      el.querySelector<HTMLElement>('h2')
    first?.focus({ preventScroll: true })
  }, [title])
  return (
    <dialog className={panel ? 'ak-surface ak-panel' : 'ak-surface'} ref={dialog}
      aria-labelledby={label} aria-busy={busy}
      onCancel={event => { event.preventDefault(); if (!busy) onClose() }}
      onClick={event => {
        if (event.target !== event.currentTarget || busy) return
        const box = event.currentTarget.getBoundingClientRect()
        if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) onClose()
      }}>
      <div className="ak-surface-heading">
        <h2 id={label} tabIndex={-1}>{title}</h2>
        <button className="ak-icon" type="button" aria-label="Fermer" disabled={busy} onClick={onClose}>
          <X size={19} aria-hidden />
        </button>
      </div>
      {children}
    </dialog>
  )
}
