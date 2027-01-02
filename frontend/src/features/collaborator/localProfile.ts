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

export function useLocalPin(companyId: string, memberId: string) {
  const user = useMe().data?.user
  return useQuery({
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
}
