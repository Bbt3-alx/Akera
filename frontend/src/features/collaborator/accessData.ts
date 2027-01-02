import { useQuery } from '@tanstack/react-query'
import { http } from '../../shared/api/http'

export const localApi = '/manager/collaborator'
export const joinUrl = '/rejoindre-etablissement'
export const labels: Record<string, string> = {
  transfer: 'Saisir un transfert',
  rate: 'Ajuster le taux client',
  advance: 'Accorder une avance',
  repay: 'Encaisser un remboursement',
  order: 'Exécuter un ordre de retrait',
  reports: 'Consulter les rapports',
}

export type Space = {
  companyId: string
  companyName: string
  memberId: string
  ownerName: string
  collaboratorId: string
  permissions: string[]
}

export function spacePath(space: Pick<Space, 'companyId' | 'memberId'>) {
  return (
    '/collaborateur/' +
    encodeURIComponent(space.companyId) +
    '/' +
    encodeURIComponent(space.memberId)
  )
}

export function useLocalSpaces(userId?: string) {
  return useQuery({
    queryKey: ['localSpaces', userId],
    enabled: !!userId,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const spaces = await http.get<unknown, Space[]>(localApi + '/spaces', {
        signal,
        timeout: 12000,
      })
      if (!Array.isArray(spaces)) throw Error('Accès indisponibles.')
      return spaces
    },
  })
}
