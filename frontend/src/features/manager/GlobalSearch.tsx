import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { http } from '../../shared/api/http'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import { searchRegister, type SearchResult } from './managerSearch'
import type { ManagerProps, ManagerState } from './types'
import './globalSearch.css'

type Props = {
  companyId: string
  userId?: string
  go: ManagerProps['go']
  close: () => void
}

const batch = 15
const unavailable = 'Recherche indisponible. Vérifiez votre accès à l’entreprise.'

export default function GlobalSearch({ companyId, userId, go, close }: Props) {
  const active = useCompaniesStore((s) => s.activeCompanyId)
  const token = useAuthStore((s) => s.accessToken)
  const [session] = useState(token)
  if (!userId || !session || session !== token || active !== companyId)
    return <p role="alert">{unavailable}</p>
  return (
    <SearchBox
      key={companyId + '/' + userId}
      companyId={companyId}
      userId={userId}
      go={go}
      close={close}
      session={session}
    />
  )
}

function SearchBox({ companyId, userId, go, close, session }: Required<Props> & { session: string }) {
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  const [query, setQuery] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [matches, setMatches] = useState<SearchResult[] | 'error'>()
  const [current, setCurrent] = useState(0)
  const [limit, setLimit] = useState(batch)
  const term = query.trim()
  const rows = Array.isArray(matches) ? matches.slice(0, limit) : []
  const loading = !!term && matches === undefined

  function reset() {
    setMatches(undefined)
    setCurrent(0)
    setLimit(batch)
  }
  function retry() {
    reset()
    setAttempt((n) => n + 1)
    input.current?.focus()
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus())
    const refresh = () => {
      reset()
      setAttempt((n) => n + 1)
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  useEffect(() => {
    if (!term || document.hidden) return
    // Revalidate through the protected register for every settled query. No search term
    // in URLs/logs and no fall-back to cached results on denial, failure or company change.
    const controller = new AbortController()
    const { signal } = controller
    const active = () =>
      !signal.aborted &&
      useCompaniesStore.getState().activeCompanyId === companyId &&
      useAuthStore.getState().accessToken === session
    const timer = window.setTimeout(async () => {
      if (!active()) return
      try {
        const data = await http.get<ManagerState, ManagerState>('/manager/' + companyId, {
          signal,
          timeout: 12000,
        })
        if (active()) setMatches(searchRegister(data, companyId, userId, term))
      } catch {
        if (active()) setMatches('error')
      }
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [companyId, userId, session, term, attempt])

  const pick = (row: SearchResult) => {
    if (
      useCompaniesStore.getState().activeCompanyId !== companyId ||
      useAuthStore.getState().accessToken !== session
    )
      return close()
    go(row.page, row.selected)
  }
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
            if (term !== e.target.value.trim()) reset()
            setQuery(e.target.value)
          }}
          onKeyDown={onKey}
        />
      </label>
      {matches === 'error' ? (
        <div className="stack">
          <p role="alert">{unavailable}</p>
          <button type="button" className="btn" onClick={retry}>
            Réessayer
          </button>
        </div>
      ) : (
        <p className="note" role="status">
          {!term
            ? 'Recherchez dans les pages et les dossiers de l’entreprise active.'
            : loading
              ? 'Recherche en cours…'
              : !matches?.length
                ? 'Aucun résultat dans cette entreprise.'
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
      {Array.isArray(matches) && matches.length > rows.length && (
        <button
          className="btn quiet"
          type="button"
          onClick={() => {
            setLimit(limit + batch)
            setCurrent(rows.length)
            input.current?.focus()
            requestAnimationFrame(() =>
              document.getElementById(id + '-' + rows.length)?.scrollIntoView({ block: 'nearest' }),
            )
          }}
        >
          Afficher plus de résultats
        </button>
      )}
    </div>
  )
}
