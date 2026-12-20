import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'

import { useHistoryScope } from './useHistoryScope.ts'

export function ReturnToTransactions() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const scope = useHistoryScope()
  const source = location.state?.historyEntry
  return (
    <Link
      to="/app/transactions"
      className="inline-flex h-10 items-center justify-center rounded border border-slate-300 px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
      onClick={event => {
        if (event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (typeof source === 'string' && client.getQueryData(['history-view', scope, source])) {
          event.preventDefault()
          void navigate(location.state?.viaListChild ? -2 : -1)
        }
      }}
    >
      Retour à la liste
    </Link>
  )
}
