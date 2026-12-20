import { isRateLimited } from '../api/rateLimit.ts'
import { ReadFailure } from '../components/ReadFailure.tsx'
import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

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
  const meQuery = useMe()
  const unverifiedEmail =
    meQuery.data?.user.isVerified === false ? meQuery.data.user.email : null

  useEffect(() => {
    if (unverifiedEmail && activeCompanyId) {
      clearActiveCompanyId()
    }
  }, [activeCompanyId, clearActiveCompanyId, unverifiedEmail])

  if (!accessToken) {
    // Never carry a private transaction code or search string across sessions.
    const destination = notice || location.pathname.startsWith('/app')
      ? '/login' : '/login?returnTo=' + encodeURIComponent(location.pathname)
    return <Navigate to={destination} replace />
  }

  if (meQuery.isPending) return <LoadingScreen />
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
    <>
      {isRateLimited(meQuery.error) && (
        <ReadFailure label="Vérification des accès indisponible" error={meQuery.error}
          busy={meQuery.isFetching} retry={() => meQuery.refetch()} />
      )}
      {children}
    </>
  )
}

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-700">
      Chargement…
    </div>
  )
}
