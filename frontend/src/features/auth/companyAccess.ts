import { queryClient } from '../../shared/api/queryClient.ts'
import type { SignupResponse } from './types.ts'

export const AUTH_ME_QUERY_KEY = ['auth', 'me'] as const

// A company-specific denial is authoritative only for the workspace in
// the original request. Never log the user out or touch financial intents.
export function revokeCachedAccess(companyId: string) {
  const filter = { queryKey: AUTH_ME_QUERY_KEY, exact: true }
  const query = queryClient.getQueryCache().find<SignupResponse>(filter)
  if (!query?.state.data) return
  // Ignore answers to profile reads that predate the denial. Keep a cached
  // Retry-After and the original freshness timestamp for the other companies.
  void queryClient.cancelQueries(filter, { revert: false, silent: true })
  const data = query.state.data
  if (data) {
    query.setState({
      data: { ...data, memberships: data.memberships.filter(m => m.companyId !== companyId) },
      fetchStatus: 'idle',
    })
  }
}
