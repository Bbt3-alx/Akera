import { useEffect, useId, useRef, type ReactNode } from 'react'
import { ArrowLeft, X } from 'lucide-react'

const numberFormat = new Intl.NumberFormat('fr-FR')
// eslint-disable-next-line react-refresh/only-export-components
export function money(value: number, currency = 'FCFA', hidden = false) {
  return (hidden ? '••••' : numberFormat.format(value)) + '\u00a0' + currency
}

export function BackButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="btn quiet akm-back" onClick={onClick} disabled={disabled}>
      <ArrowLeft size={16} aria-hidden />
      Retour
    </button>
  )
}

export default function Dialog({
  title,
  onClose,
  onBack,
  backDisabled,
  closeDisabled,
  wide,
  children,
}: {
  title: string
  onClose: () => void
  onBack?: () => void
  backDisabled?: boolean
  closeDisabled?: boolean
  wide?: boolean
  children: ReactNode
}) {
  const label = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    const previous = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={label}
      className={wide ? 'sheet center' : 'sheet'}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        const rect = event.currentTarget.getBoundingClientRect()
        if (
          event.clientX < rect.left ||
          event.clientX > rect.right ||
          event.clientY < rect.top ||
          event.clientY > rect.bottom
        )
          onClose()
      }}
    >
      <header className="panel-head pair">
        <h2 id={label}>{title}</h2>
        <button type="button" className="icon" aria-label="Fermer" disabled={closeDisabled} onClick={onClose}>
          <X size={19} />
        </button>
      </header>
      <div className="panel-body">
        {onBack && <BackButton onClick={onBack} disabled={backDisabled} />}
        {children}
      </div>
    </dialog>
  )
}
