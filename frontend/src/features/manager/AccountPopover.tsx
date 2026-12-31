import { useCallback, useEffect, useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import type { ManagerProps } from './types'
import ProfileAvatar from './ProfileAvatar'
import AppearanceMenu, { type AppearanceAccess } from './AppearanceMenu'
import './AccountPopover.css'

export type AccountItem = [page: string, label: string, section?: string]

type Props = {
  expanded: boolean
  initialAppearance?: boolean
  onOpen: () => void
  onClose: () => void
  onRequestLogout: () => void
  initials: string
  avatar?: string
  firstName: string
  lastName?: string
  email?: string
  company: string
  roleLabel?: string
  items: AccountItem[]
  appearance?: AppearanceAccess
  go: ManagerProps['go']
}

export default function AccountPopover({
  expanded,
  initialAppearance,
  onOpen,
  onClose,
  onRequestLogout,
  initials,
  avatar,
  firstName,
  lastName,
  email,
  company,
  roleLabel = 'Gestionnaire',
  items,
  appearance,
  go,
}: Props) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const openAtEnd = useRef(false)
  const actions = () => Array.from(root.current!.querySelectorAll<HTMLButtonElement>('.choice'))
  const dismiss = useCallback(() => {
    trigger.current?.focus({ preventScroll: true })
    onClose()
  }, [onClose])

  useLayoutEffect(() => {
    if (!expanded || initialAppearance) return
    const buttons = actions()
    if (openAtEnd.current) buttons.at(-1)?.focus()
    else buttons[0]?.focus()
    openAtEnd.current = false
  }, [expanded, initialAppearance])

  useEffect(() => {
    if (!expanded) return
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || root.current?.contains(event.target)) return
      if (root.current?.contains(document.activeElement)) dismiss()
      else onClose()
    }
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      event.preventDefault()
      dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('click', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('click', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', escape)
    }
  }, [expanded, dismiss, onClose])

  const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key } = event
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if (expanded && key === 'Tab' && event.shiftKey && event.target === actions()[0]) {
      event.preventDefault()
      dismiss()
      return
    }
    if (key !== 'ArrowDown' && key !== 'ArrowUp' && !(expanded && (key === 'Home' || key === 'End')))
      return
    event.preventDefault()
    if (!expanded) {
      openAtEnd.current = key === 'ArrowUp'
      onOpen()
      return
    }
    const buttons = actions()
    const current = buttons.findIndex((button) => button === document.activeElement)
    if (key === 'Home') buttons[0].focus()
    else if (key === 'End') buttons.at(-1)?.focus()
    else if (key === 'ArrowDown') buttons[(current + 1) % buttons.length].focus()
    else buttons[current <= 0 ? buttons.length - 1 : current - 1].focus()
  }
  const navigate = (page: string, selected?: string) => {
    // Also leave a focus target when choosing the already active page.
    trigger.current?.focus({ preventScroll: true })
    go(page, selected)
  }
  return (
    <div className="akm-profile" ref={root} onKeyDown={keyDown}>
      <button
        type="button"
        className="round"
        ref={trigger}
        aria-label={'Profil de ' + firstName + ' · ' + roleLabel}
        aria-haspopup="dialog"
        aria-expanded={expanded}
        aria-controls={expanded ? id : undefined}
        onClick={expanded ? dismiss : onOpen}
      >
        <ProfileAvatar initials={initials} avatar={avatar} />
      </button>
      {expanded && (
        <div className="akm-account-anchor">
          <section id={id} className="akm-profile-panel" role="dialog" aria-label="Mon compte">
            <div className="akm-profile-identity">
              <ProfileAvatar initials={initials} avatar={avatar} />
              <h2>
                {firstName} {lastName}
              </h2>
              {email && <small>{email}</small>}
            </div>
            {items.map(([page, label, section]) => (
              <button
                type="button"
                className="choice"
                onClick={() => navigate(page, section)}
                key={page + '/' + (section ?? '')}
                aria-haspopup={page === 'security' ? 'dialog' : undefined}
              >
                {label}
              </button>
            ))}
            <button type="button" className="choice" onClick={() => navigate('settings', 'companies')}>
              <span className="grow">
                Mes entreprises<small>{company}</small>
              </span>
            </button>
            <hr />
            {appearance && <AppearanceMenu access={appearance} initiallyOpen={initialAppearance} />}
            <button
              type="button"
              className="choice"
              aria-haspopup="dialog"
              onClick={() => {
                trigger.current?.focus({ preventScroll: true })
                onRequestLogout()
              }}
            >
              Se déconnecter
            </button>
          </section>
        </div>
      )}
    </div>
  )
}
