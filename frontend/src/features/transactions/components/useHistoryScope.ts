import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'

export function useHistoryScope() {
  const companyId = useCompaniesStore(state => state.activeCompanyId)
  const { data } = useMe()
  const member = data?.memberships.find(m => m.companyId === companyId && m.status === 'active')
  return JSON.stringify([data?.user.id, companyId, member?.membershipId, member?.role])
}
