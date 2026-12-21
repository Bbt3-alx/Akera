import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isRateLimited } from '../../shared/api/rateLimit.ts'
import { useCompanyMutation } from '../../shared/api/useCompanyMutation.ts'
import { useReadQuery } from '../../shared/api/useReadQuery.ts'
import { auditTimelineKeys } from '../auditTimeline/hooks.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { invalidateCompanyDashboard } from '../dashboard/hooks.ts'
import { invitationKeys } from '../invitations/hooks.ts'
import { getDirectory, type CompanyScope } from './companySettingsApi.ts'

export function settingsKey(scope: CompanyScope, resource: string) {
  return ['companySettings', scope.companyId, resource, scope.userId, scope.membershipId] as const
}

export function useDirectory(scope: CompanyScope) {
  return useReadQuery({
    queryKey: settingsKey(scope, 'members'),
    queryFn: () => getDirectory(scope.companyId),
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  })
}

// Retain the server deadline across dismissal, tab changes and refresh. No
// personal or financial data in storage, only a timestamp scoped to the viewer.
export function useCommand<T>(scope: CompanyScope, submit: () => Promise<T>) {
  const client = useQueryClient()
  const key = settingsKey(scope, 'retryAt').join('.')
  const [deadline, setDeadline] = useState(() => Number(sessionStorage.getItem(key)) || 0)
  const [now, setNow] = useState(Date.now)
  const lock = useRef(false)
  const result = useCompanyMutation({
    mutationFn: submit,
    onError: error => {
      if (!isRateLimited(error) || !error.retryAt) return
      sessionStorage.setItem(key, String(error.retryAt))
      setDeadline(error.retryAt)
      setNow(Date.now())
    },
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: auditTimelineKeys.all(scope.companyId) })
    },
  })
  useEffect(() => {
    if (now >= deadline) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(1000, deadline - now))
    return () => window.clearTimeout(timer)
  }, [deadline, now])
  const wait = Math.max(0, Math.ceil((deadline - now) / 1000))
  const run = (done: (data: T) => void) => {
    if (lock.current || result.isPending || Date.now() < Number(sessionStorage.getItem(key))) return
    lock.current = true
    result.mutate(undefined, {
      onSuccess: value => {
        if (scope.companyId === useCompaniesStore.getState().activeCompanyId) done(value)
      },
      onSettled: () => { lock.current = false },
    })
  }
  return { run, wait, error: result.error, pending: result.isPending, reset: result.reset }
}

export function useRefreshInvitations(companyId: string) {
  const client = useQueryClient()
  return useCallback(() => {
    void client.invalidateQueries({ queryKey: invitationKeys.companyLists(companyId) })
    void invalidateCompanyDashboard(client, companyId)
  }, [client, companyId])
}
