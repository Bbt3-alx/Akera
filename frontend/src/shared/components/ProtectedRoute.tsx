import { isRateLimited } from '../api/rateLimit.ts'
import { ReadFailure } from '../components/ReadFailure.tsx'
import { useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { clearCompanyQueries } from '../../features/companies/hooks.ts'
import { Navigate, useLocation } from 'react-router-dom'

import { logout } from '../../features/auth/api.ts'
import { OfflineWorkspace } from '../../features/companies/connection.ts'
import { useMe } from '../../features/auth/hooks.ts'
import { useAuthStore } from '../../features/auth/store.ts'
import { useCompaniesStore } from '../../features/companies/store.ts'

type ProtectedRouteProps = {
  children: ReactNode
  requireCompany?: boolean
}

export function ProtectedRoute({
  children,
  requireCompany = true,
}: ProtectedRouteProps) {
  const location = useLocation()
  const accessToken = useAuthStore((state) => state.accessToken)
  const notice = useAuthStore((state) => state.notice)
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const clearActiveCompanyId = useCompaniesStore(
    (state) => state.clearActiveCompanyId,
  )
  const client = useQueryClient()
  const meQuery = useMe(requireCompany)
  const lost = requireCompany && activeCompanyId && meQuery.data &&
    !meQuery.data.memberships.some(m => m.companyId === activeCompanyId && m.status === 'active')
  const localSpace = location.pathname.startsWith('/collaborateur/')
  const gate = useConnectionGate(requireCompany || localSpace || location.pathname.startsWith('/settings/'), meQuery)

  useEffect(() => {
    if (lost) clearCompanyQueries(client)
  }, [lost, client])

  const unverifiedEmail =
    meQuery.data?.user.isVerified === false ? meQuery.data.user.email : null

  useEffect(() => {
    if (unverifiedEmail && activeCompanyId) {
      clearActiveCompanyId()
    }
  }, [activeCompanyId, clearActiveCompanyId, unverifiedEmail])

  if (!accessToken) {
    // Never carry a private transaction code or search string across sessions.
    const destination = notice || localSpace || location.pathname.startsWith('/app')
      ? '/login' : '/login?returnTo=' + encodeURIComponent(location.pathname)
    return <Navigate to={destination} replace />
  }

  if (lost) {
    return <Navigate to="/select-company" state={{ accessLost: true }} replace />
  }

  // The open cash form handles offline submission locally and clears the
  // PIN. Keep that form and the switcher mounted, never a cached balance.
  const offlineCash = location.pathname === '/app/company/cash' &&
    meQuery.data?.memberships.some(m => m.companyId === activeCompanyId && m.role === 'manager')
  if (gate === 'offline' && !offlineCash) {
    return (
      <main className="space-y-4 p-6">
        <p role="status">Hors connexion. Vos accès seront vérifiés à la reconnexion.</p>
        <button type="button" className="underline" onClick={() => void logout()}>Se déconnecter</button>
      </main>
    )
  }
  if (meQuery.isPending || (gate === 'checking' && !meQuery.isError)) return <LoadingScreen />
  if (gate === 'checking' && meQuery.isError) {
    return <ReadFailure label="Vérification des accès indisponible" error={meQuery.error}
      fallback="Impossible de vérifier vos accès après la reconnexion." busy={meQuery.isFetching} retry={() => meQuery.refetch()} />
  }
  if (!meQuery.data && isRateLimited(meQuery.error)) {
    return <ReadFailure label="Vérification des accès indisponible" error={meQuery.error}
      busy={meQuery.isFetching} retry={() => meQuery.refetch()} />
  }
  if (!meQuery.data) {
    return (
      <div role="alert" className="p-6">
        Impossible de vérifier votre accès.{' '}
        <button type="button" className="underline" onClick={() => void meQuery.refetch()}>Réessayer</button>
      </div>
    )
  }

  if (unverifiedEmail) {
    return (
      <Navigate
        replace
        to={`/verify-email?email=${encodeURIComponent(unverifiedEmail)}`}
      />
    )
  }

  if (requireCompany && !activeCompanyId) {
    return <Navigate to="/select-company" replace />
  }

  return (
    <OfflineWorkspace.Provider value={gate === 'offline'}>
      {isRateLimited(meQuery.error) && (
        <ReadFailure label="Vérification des accès indisponible" error={meQuery.error}
          busy={meQuery.isFetching} retry={() => meQuery.refetch()} />
      )}
      {children}
    </OfflineWorkspace.Provider>
  )
}

// Never restore a cached private page just because connectivity returned.
// A new profile read must finish first, including after a manual 429 retry.
function useConnectionGate(enabled: boolean, me: ReturnType<typeof useMe>) {
  const [offline, setOffline] = useState(() => !navigator.onLine)
  const [previous, setPrevious] = useState(() => offline ? me.dataUpdatedAt : null)
  const { refetch, dataUpdatedAt, error } = me
  useEffect(() => {
    if (!enabled) return
    let disconnected = offline
    function disconnect() {
      if (navigator.onLine) return
      disconnected = true
      setOffline(true)
    }
    function reconnect() {
      if (!disconnected || !navigator.onLine) return
      disconnected = false
      setPrevious(dataUpdatedAt)
      setOffline(false)
      if (!isRateLimited(error)) void refetch()
    }
    window.addEventListener('offline', disconnect)
    window.addEventListener('online', reconnect)
    return () => {
      window.removeEventListener('offline', disconnect)
      window.removeEventListener('online', reconnect)
    }
  }, [enabled, offline, dataUpdatedAt, error, refetch])

  if (!enabled) return 'open'
  if (offline) return 'offline'
  return dataUpdatedAt === previous ? 'checking' : 'open'
}

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-700">
      Chargement…
    </div>
  )
}
