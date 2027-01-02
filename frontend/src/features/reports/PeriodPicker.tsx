import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'
import {
  daysPeriod,
  monthPeriod,
  periodLabel,
  periodPresets,
  utcToday,
  type Period,
} from './period'
import './period.css'

type Props = { value: Period; onChange: (value: Period) => void }
const months = [
  'Jan',
  'Fév',
  'Mars',
  'Avr',
  'Mai',
  'Juin',
  'Juil',
  'Août',
  'Sept',
  'Oct',
  'Nov',
  'Déc',
]
const monthName = new Intl.DateTimeFormat('fr-FR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const custom = 'Période personnalisée'

function Year({
  year,
  today,
  draft,
  choose,
}: {
  year: number
  today: string
  draft: Period
  choose: (month: Period) => void
}) {
  const [focus, setFocus] = useState<number>()
  const ranges = months.map((_, i) => monthPeriod(year, i, today))
  const last = ranges.findLastIndex((p) => p.from <= today)
  const firstSelected = ranges.findIndex((p) => p.from <= draft.to && p.to >= draft.from)
  const active = focus ?? Math.max(firstSelected, 0)
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const moves: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowUp: index - 3,
      ArrowDown: index + 3,
      Home: 0,
      End: last,
    }
    const next = moves[event.key]
    if (next === undefined) return
    event.preventDefault()
    const grid = event.currentTarget.parentElement!
    const buttons = grid.querySelectorAll('button')
    buttons[Math.max(0, Math.min(last, next))]?.focus()
  }
  return (
    <div className="period-year" role="group" aria-label={'Mois de ' + year}>
      <strong>{year}</strong>
      <div className="period-months">
        {ranges.map((p, index) => {
          const enabled = index <= last
          const selected =
            !!draft.from && draft.from <= draft.to && p.from <= draft.to && p.to >= draft.from
          return (
            <button
              key={index}
              type="button"
              disabled={!enabled}
              aria-pressed={enabled && selected}
              aria-label={monthName.format(new Date(p.from))}
              data-start={(selected && draft.from >= p.from) || undefined}
              data-end={(selected && draft.to <= p.to) || undefined}
              tabIndex={index === active ? 0 : -1}
              onFocus={() => setFocus(index)}
              onKeyDown={(e) => move(e, index)}
              onClick={() => choose(p)}
            >
              {months[index]}
            </button>
          )
        })}
      </div>
    </div>
  )
}

type PanelProps = Props & {
  trigger: RefObject<HTMLButtonElement | null>
  id: string
  close: () => void
}

function Panel({ value, onChange, trigger, id, close }: PanelProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const [today] = useState(utcToday)
  const currentYear = Number(today.slice(0, 4))
  const presets = periodPresets(today)
  const [preset, setPreset] = useState(
    () => presets.find(([, p]) => p.from === value.from && p.to === value.to)?.[0] ?? custom,
  )
  const [draft, setDraft] = useState(value)
  const [year, setYear] = useState(() => Number((value.to || today).slice(0, 4)))
  const [anchor, setAnchor] = useState<Period>()
  const { from, to } = draft
  const error =
    !from || !to
      ? preset === custom
        ? 'Sélectionnez un mois ou renseignez les deux dates.'
        : ''
      : from > today || to > today
        ? 'Choisissez une date au plus tard aujourd’hui.'
        : from > to
          ? 'La date de fin ne peut pas précéder la date de début.'
          : ''

  useLayoutEffect(() => {
    const dialog = ref.current!
    const button = trigger.current!
    // The native top layer escapes the overflow of transaction tables and traps focus.
    dialog.showModal()
    function place() {
      const rect = button.getBoundingClientRect()
      const left = Math.min(rect.left, window.innerWidth - dialog.offsetWidth - 12)
      const top = Math.min(rect.bottom + 6, window.innerHeight - dialog.offsetHeight - 10)
      dialog.style.setProperty('--picker-left', Math.max(12, left) + 'px')
      dialog.style.setProperty('--picker-top', Math.max(10, top) + 'px')
    }
    place()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null
    observer?.observe(dialog)
    window.addEventListener('resize', place)
    dialog.querySelector('select')?.focus({ preventScroll: true })
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', place)
      dialog.close()
      if (button.isConnected) button.focus({ preventScroll: true })
    }
  }, [trigger])

  function pickPreset(name: string) {
    setPreset(name)
    setAnchor(undefined)
    const next = presets.find(([label]) => label === name)?.[1]
    if (!next) return
    setDraft(next)
    setYear(Number((next.to || today).slice(0, 4)))
  }
  function edit(field: 'from' | 'to', date: string) {
    setPreset(custom)
    setAnchor(undefined)
    setDraft({ ...draft, [field]: date })
    if (date && date <= today) setYear(Number(date.slice(0, 4)))
  }
  function choose(month: Period) {
    setPreset(custom)
    setDraft(
      !anchor
        ? month
        : {
            from: month.from < anchor.from ? month.from : anchor.from,
            to: month.to > anchor.to ? month.to : anchor.to,
          },
    )
    setAnchor(anchor ? undefined : month)
  }

  return (
    <dialog
      id={id}
      ref={ref}
      className="report-period-picker"
      aria-label="Choisir une période"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const box = e.currentTarget.getBoundingClientRect()
        if (
          e.clientX < box.left ||
          e.clientX > box.right ||
          e.clientY < box.top ||
          e.clientY > box.bottom
        )
          close()
      }}
    >
      <label>
        Afficher les opérations pour
        <select value={preset} onChange={(e) => pickPreset(e.target.value)}>
          {presets.map(([name]) => (
            <option key={name}>{name}</option>
          ))}
          <option>{custom}</option>
        </select>
      </label>
      <div className="period-fields">
        <label>
          De
          <input
            type="date"
            value={from}
            max={today}
            onChange={(e) => edit('from', e.target.value)}
          />
        </label>
        <label>
          À
          <input type="date" value={to} max={today} onChange={(e) => edit('to', e.target.value)} />
        </label>
      </div>
      <div className="period-years">
        <button
          type="button"
          className="icon"
          aria-label="Année précédente"
          disabled={year <= 2}
          onClick={() => setYear(year - 1)}
        >
          <ChevronLeft size={17} aria-hidden />
        </button>
        <Year key={year - 1} year={year - 1} today={today} draft={draft} choose={choose} />
        <Year key={year} year={year} today={today} draft={draft} choose={choose} />
        <button
          type="button"
          className="icon"
          aria-label="Année suivante"
          disabled={year >= currentYear}
          onClick={() => setYear(year + 1)}
        >
          <ChevronRight size={17} aria-hidden />
        </button>
      </div>
      <p className="period-hint" role="status">
        {error ||
          (anchor
            ? 'Choisissez le second mois ou appliquez ce mois seul.'
            : 'Sélectionnez un mois ou deux mois pour définir une période.')}
      </p>
      <div className="period-actions">
        <button type="button" className="btn quiet" onClick={() => pickPreset('Toute période')}>
          Réinitialiser
        </button>
        <button type="button" className="btn" onClick={close}>
          Annuler
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!!error}
          onClick={() => {
            onChange(draft)
            close()
          }}
        >
          Appliquer
        </button>
      </div>
    </dialog>
  )
}

export default function PeriodPicker({ value, onChange }: Props) {
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const [open, setOpen] = useState(false)
  const label = periodLabel(value)
  const rolling = [7, 14, 30, 90].find((n) => {
    const p = daysPeriod(n)
    return p.from === value.from && p.to === value.to
  })
  return (
    <>
      <button
        type="button"
        className="facet report-period-trigger"
        data-range={!rolling && (value.from || value.to) ? true : undefined}
        ref={trigger}
        aria-label="Période"
        aria-description={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(true)}
      >
        <span>{!value.from && !value.to ? 'Date' : rolling ? rolling + ' jours' : label}</span>
        {open ? <ChevronUp size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
      </button>
      {open && (
        <Panel
          trigger={trigger}
          id={id}
          value={value}
          onChange={onChange}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}
