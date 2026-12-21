import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { ReadFailure } from '../../shared/components/ReadFailure.tsx'
import { actionMessage, type CompanyScope } from './companySettingsApi.ts'

export type TeamProps = {
  scope: CompanyScope
  notify: (message: string) => void
  onDenied: (denied: boolean) => void
}

type ReadState = {
  error: Error | null
  isFetching: boolean
  isPaused: boolean
  refetch: () => Promise<unknown>
}

export function Reading({ query, label }: { query: ReadState; label: string }) {
  if (query.error) return <ReadFailure label={label + ' indisponible'} error={query.error} busy={query.isFetching}
    fallback="Lecture impossible. Vérifiez vos accès et votre connexion." retry={() => query.refetch()} />
  return <p role="status" className="ak-team-empty">{query.isPaused ? 'Hors connexion. Vérification à la reconnexion.' : 'Chargement…'}</p>
}

export function Refresh({ query }: { query: ReadState }) {
  if (query.error) return null
  return <button type="button" className="ak-team-refresh" aria-label="Actualiser" title="Actualiser"
    onClick={() => void query.refetch()} disabled={query.isFetching || query.isPaused}>
    <RefreshCw aria-hidden="true" size={17} />
  </button>
}

export function Pages({ page, pages, change, children }: {
  page: number; pages: number; change: (n: number) => void; children: ReactNode
}) {
  return <div className="ak-team-pages">
    <p role="status">{children}</p>
    {pages > 1 && <nav aria-label="Pagination">
      <button type="button" className="ak-btn" aria-label="Précédente" disabled={page <= 1} onClick={() => change(page - 1)}>
        <ChevronLeft aria-hidden="true" size={16} /><span>Précédente</span>
      </button>
      <span>{page} / {pages}</span>
      <button type="button" className="ak-btn" aria-label="Suivante" disabled={page >= pages} onClick={() => change(page + 1)}>
        <span>Suivante</span><ChevronRight aria-hidden="true" size={16} />
      </button>
    </nav>}
  </div>
}

export function CommandFeedback({ error, wait }: { error: Error | null; wait: number }) {
  if (wait > 0) return <p role="timer" className="ak-alert">Trop de demandes. Réessayez dans {wait} s.</p>
  if (!error) return null
  return <p role="alert" className="ak-alert">{actionMessage(error)}</p>
}

export function InfoRow({ title, children }: { title: string; children: ReactNode }) {
  return <div className="ak-kv"><dt><strong>{title}</strong></dt><dd>{children}</dd></div>
}
