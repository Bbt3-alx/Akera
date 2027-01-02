import { useEffect, useId, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import Dialog from './Dialog'
import { batch, useFinder } from './useFinder'
import './globalSearch.css'

type Result = { title: string; kind: string; detail?: string }
export type LocalResult = Result & { open: () => void }

export function LocalSearch({
  find,
  close,
}: {
  find: (query: string) => LocalResult[]
  close: () => void
}) {
  const field = useFinder()
  const { input, query } = field
  // Let the native dialog run showModal before moving focus off its close button.
  useEffect(() => {
    input.current?.focus()
  }, [input])
  return (
    <Dialog wide title="Rechercher dans Akera" onClose={close}>
      <Finder
        field={field}
        matches={query.trim() ? find(query) : []}
        pick={(row) => row.open()}
        close={close}
        local
      />
    </Dialog>
  )
}

export default function Finder<T extends Result>({
  field,
  matches,
  pick,
  close,
  onChange,
  error,
  local,
}: {
  field: ReturnType<typeof useFinder>
  matches?: T[]
  pick: (row: T) => void
  close: () => void
  onChange?: () => void
  error?: ReactNode
  local?: boolean
}) {
  const { input, query, setQuery, limit, setLimit, setCurrent, reset } = field
  const id = useId()
  const term = query.trim()
  const rows = matches?.slice(0, limit) ?? []
  const current = field.current < rows.length ? field.current : 0
  const loading = !!term && !error && matches === undefined
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    }
    if (!rows.length) return
    if (e.key === 'Enter') {
      e.preventDefault()
      pick(rows[current])
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = (current + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
      setCurrent(next)
      document.getElementById(id + '-' + next)?.scrollIntoView?.({ block: 'nearest' })
    }
  }

  return (
    <div className="akm-finder">
      <label className="finder-input">
        <Search size={18} aria-hidden />
        <input
          type="search"
          ref={input}
          maxLength={120}
          role="combobox"
          aria-label="Rechercher dans Akera"
          aria-autocomplete="list"
          aria-controls={id}
          aria-expanded={!!rows.length}
          aria-activedescendant={rows.length ? id + '-' + current : undefined}
          placeholder="Nom, référence ou page"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            if (term !== e.target.value.trim()) {
              reset()
              onChange?.()
            }
            setQuery(e.target.value)
          }}
          onKeyDown={onKey}
        />
      </label>
      {error ?? (
        <p className="note" role="status">
          {!term
            ? local
              ? 'Recherchez dans les pages et les dossiers de cet établissement.'
              : 'Recherchez dans les pages et les dossiers de l’entreprise active.'
            : loading
              ? 'Recherche en cours…'
              : !matches?.length
                ? local
                  ? 'Aucun résultat dans cet établissement.'
                  : 'Aucun résultat dans cette entreprise.'
                : matches.length + (matches.length === 1 ? ' résultat' : ' résultats')}
        </p>
      )}
      <div id={id} role="listbox" aria-label="Résultats" aria-busy={loading} hidden={!rows.length}>
        {rows.map((row, i) => (
          <div
            id={id + '-' + i}
            key={i}
            role="option"
            aria-selected={current === i}
            onClick={() => pick(row)}
          >
            <span>
              <strong>{row.title}</strong>
              <small>
                {row.kind}
                {row.detail && ' · ' + row.detail}
              </small>
            </span>
            <ChevronRight size={16} aria-hidden />
          </div>
        ))}
      </div>
      {matches && matches.length > rows.length && (
        <button
          className="btn quiet"
          type="button"
          onClick={() => {
            setLimit(limit + batch)
            setCurrent(rows.length)
            input.current?.focus()
            requestAnimationFrame(() =>
              document.getElementById(id + '-' + rows.length)?.scrollIntoView?.({ block: 'nearest' }),
            )
          }}
        >
          Afficher plus de résultats
        </button>
      )}
    </div>
  )
}
