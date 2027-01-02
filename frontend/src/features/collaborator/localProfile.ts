import { useQuery } from '@tanstack/react-query'
import { http } from '../../shared/api/http'
import { useMe } from '../auth/hooks'
import { useManagerProfile } from '../manager/profileAccess'
import type { TransactionPinStatus } from '../security/types'
import { localApi } from './accessData'

export function useLocalProfile(companyId: string, memberId: string) {
  const user = useMe().data?.user
  const access = useManagerProfile(companyId, user?.id, false, memberId)
  return { ...access, user, dark: access.theme === 'dark' }
}

export function pinPath(companyId: string, memberId: string) {
  return localApi + '/' + companyId + '/' + encodeURIComponent(memberId) + '/pin'
}

// A notification tells other tabs to re-read their own authenticated status.
// Never persist a credential, a user identifier or even a configured flag.
export const pinRefreshKey = 'akera.local.pin-refresh'
export function notifyPinChange() {
  try {
    localStorage.setItem(pinRefreshKey, 'refresh')
    localStorage.removeItem(pinRefreshKey)
  } catch {
    // The foreground check still runs when storage is unavailable.
  }
}

export function useLocalPin(companyId: string, memberId: string) {
  const user = useMe().data?.user
  const query = useQuery({
    queryKey: ['localPin', companyId, memberId, user?.id],
    enabled: !!user,
    gcTime: 0,
    retry: false,
    queryFn: ({ signal }) =>
      http.get<unknown, TransactionPinStatus>(pinPath(companyId, memberId), {
        signal,
        timeout: 12000,
      }),
  })
  return {
    data: query.isError || query.isPaused ? undefined : query.data,
    isError: query.isError,
    isPaused: query.isPaused,
    refetch: query.refetch,
  }
}
