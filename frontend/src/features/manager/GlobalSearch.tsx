import { useEffect, useState } from 'react'
import { http } from '../../shared/api/http'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import { searchRegister, type SearchResult } from './managerSearch'
import type { ManagerProps, ManagerState } from './types'
import Finder from './Finder'
import { useFinder } from './useFinder'

type Props = {
  companyId: string
  userId?: string
  go: ManagerProps['go']
  close: () => void
}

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
  const field = useFinder()
  const { input, query, reset } = field
  const [attempt, setAttempt] = useState(0)
  const [matches, setMatches] = useState<SearchResult[] | 'error'>()
  const term = query.trim()

  function retry() {
    setMatches(undefined)
    reset()
    setAttempt((n) => n + 1)
    input.current?.focus()
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus())
    const refresh = () => {
      setMatches(undefined)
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
  }, [input, reset])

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
  return (
    <Finder
      field={field}
      matches={matches === 'error' ? undefined : matches}
      pick={pick}
      close={close}
      onChange={() => setMatches(undefined)}
      error={
        matches === 'error' ? (
          <div className="stack">
            <p role="alert">{unavailable}</p>
            <button type="button" className="btn" onClick={retry}>
              Réessayer
            </button>
          </div>
        ) : null
      }
    />
  )
}
