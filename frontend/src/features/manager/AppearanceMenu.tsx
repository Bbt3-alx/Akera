import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import type { ProfileAccess, Theme } from './profileAccess'

export type AppearanceAccess = Pick<
  ProfileAccess,
  'profile' | 'selectedTheme' | 'loading' | 'refreshing' | 'saving' | 'save' | 'refresh'
>

const options = [
  ['system', 'Valeur par défaut du système'],
  ['dark', 'Mode sombre'],
  ['light', 'Mode clair'],
] as const

export default function AppearanceMenu({
  access,
  initiallyOpen,
}: {
  access: AppearanceAccess
  initiallyOpen?: boolean
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const leave = useRef<number | undefined>(undefined)
  const [open, setOpen] = useState<'hover' | 'explicit' | undefined>(initiallyOpen ? 'explicit' : undefined)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const busy = pending || access.saving || access.refreshing
  const selected = access.selectedTheme
  const cancelLeave = useCallback(() => window.clearTimeout(leave.current), [])

  const close = useCallback(() => {
    cancelLeave()
    if (menu.current?.contains(document.activeElement)) trigger.current?.focus()
    setOpen(undefined)
  }, [cancelLeave])

  useEffect(() => {
    if (!open) return
    // Let the search dialog restore focus before focusing the selected theme.
    if (open === 'explicit') {
      const popup = menu.current!
      popup.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
      if (getComputedStyle(popup).position !== 'absolute') popup.scrollIntoView?.({ block: 'nearest' })
    }
    // The keyboard focus may still be on another account action after a hover.
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return
      event.preventDefault()
      close()
    }
    document.addEventListener('keydown', escape, true)
    return () => {
      cancelLeave()
      document.removeEventListener('keydown', escape, true)
    }
  }, [open, close, cancelLeave])

  useLayoutEffect(() => {
    if (!open) return
    const button = trigger.current!
    const popup = menu.current!
    const panel = button.closest('.akm-profile-panel')!
    // The flyout is positioned outside the scrollable list. On narrow screens
    // it is in normal flow, immediately below the trigger.
    function align() {
      if (getComputedStyle(popup).position !== 'absolute') return
      const top = button.getBoundingClientRect().top - 10
      const y = Math.min(top, window.innerHeight - popup.offsetHeight - 12)
      popup.style.top = Math.max(0, y - panel.getBoundingClientRect().top) + 'px'
    }
    align()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(align) : undefined
    observer?.observe(popup)
    observer?.observe(panel)
    panel.addEventListener('scroll', align)
    window.addEventListener('resize', align)
    return () => {
      observer?.disconnect()
      panel.removeEventListener('scroll', align)
      window.removeEventListener('resize', align)
    }
  }, [open])

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const { key } = event
    if (event.target === trigger.current) {
      if (key !== 'ArrowRight' && key !== 'ArrowLeft') return
      event.preventDefault()
      cancelLeave()
      setOpen('explicit')
      return
    }
    if (!menu.current || !['ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(key)) return
    event.preventDefault()
    event.stopPropagation()
    if (key === 'ArrowLeft') return close()
    const buttons = Array.from(menu.current.querySelectorAll('button'))
    const index = buttons.findIndex((button) => button === document.activeElement)
    if (key === 'Home') buttons[0].focus()
    else if (key === 'End') buttons.at(-1)?.focus()
    else buttons[(index + (key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus()
  }

  async function choose(theme: Theme) {
    if (busy || !access.profile || theme === access.profile.theme) return
    setPending(true)
    setError('')
    try {
      await access.save({ theme })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setPending(false)
    }
  }

  const unavailable = !access.loading && !access.profile
  return (
    <div
      className="akm-appearance"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'mouse') return
        cancelLeave()
        setOpen((previous) => previous ?? 'hover')
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse' || open !== 'hover') return
        cancelLeave()
        leave.current = window.setTimeout(close, 200)
      }}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close()
      }}
      onKeyDown={keyDown}
    >
      <button
        type="button"
        className="choice"
        ref={trigger}
        aria-haspopup="menu"
        aria-controls={open ? id : undefined}
        aria-expanded={!!open}
        onClick={() => {
          cancelLeave()
          if (open === 'explicit') close()
          else setOpen('explicit')
        }}
      >
        <span className="grow">
          Apparence
          <small>{selected === 'system' ? 'Système' : selected === 'light' ? 'Mode clair' : 'Mode sombre'}</small>
        </span>
        <ChevronRight size={17} aria-hidden />
      </button>
      {open && (
        <div id={id} ref={menu} className="akm-theme-menu" role="menu" aria-label="Apparence">
          {options.map(([key, label]) => (
            <button
              type="button"
              key={key}
              role="menuitemradio"
              aria-label={label}
              aria-describedby={key === 'system' ? id + '-hint' : undefined}
              aria-checked={selected === key}
              aria-disabled={busy || !access.profile}
              tabIndex={-1}
              onClick={() => void choose(key)}
            >
              {selected === key && <Check size={14} aria-hidden />}
              <span>
                {label}
                {key === 'system' && (
                  <small id={id + '-hint'}>Nous respectons vos préférences système</small>
                )}
              </span>
            </button>
          ))}
          {(access.loading || pending) && (
            <small role="status">{pending ? 'Enregistrement…' : 'Chargement…'}</small>
          )}
          {(error || unavailable) && (
            <>
              <small role="alert">{unavailable ? 'Profil indisponible.' : error}</small>
              <button
                type="button"
                role="menuitem"
                aria-disabled={busy}
                tabIndex={-1}
                onClick={() => {
                  if (busy) return
                  setError('')
                  trigger.current?.focus()
                  void access.refresh()
                }}
              >
                Recharger le profil
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
