import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import { useAuthStore } from '../auth/store'
import { storedCompanyId, useCompaniesStore } from '../companies/store'
import { validProfileImage } from './profileImage'

type CompanyLogo = { companyId: string; userId: string; revision: number; logo: string }
export type CompanyLogoAccess = ReturnType<typeof useCompanyLogo>
const unavailable = 'Logo indisponible. Vérifiez votre accès et réessayez.'
const conflict = 'Le logo a changé. Rechargez-le avant de réessayer.'

export function useCompanyLogo(companyId: string, userId?: string) {
  const client = useQueryClient()
  const selection = useCompaniesStore()
  const session = useAuthStore((s) => s.accessToken)
  const [initialSession] = useState(session)
  const [saving, setSaving] = useState(false)
  const [denied, setDenied] = useState(false)
  const pending = useRef(false)
  const enabled = !!session && !!userId && session === initialSession && selection.activeCompanyId === companyId
  const current = () => enabled && useAuthStore.getState().accessToken === session &&
    useCompaniesStore.getState() === selection && storedCompanyId() === companyId
  const matches = (value: CompanyLogo) => value?.companyId === companyId && value.userId === userId &&
    Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    (value.logo === '' || validProfileImage(value.logo))
  const url = '/manager/' + companyId + '/company-logo'
  const queryKey = ['companySettings', companyId, 'workspaceLogo', userId]
  const query = useQuery({
    enabled,
    queryKey,
    gcTime: 0,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: !saving,
    queryFn: async ({ signal }) => {
      if (!current()) throw Error(unavailable)
      const value = await http.get<never, CompanyLogo>(url, { signal, timeout: 12000 })
      if (!current() || !matches(value)) throw Error(unavailable)
      return value
    },
  })
  const data = enabled && !denied && !query.isPaused && query.isSuccess && query.data &&
    matches(query.data) ? query.data : undefined

  async function refresh() {
    if (!current() || pending.current) return
    const result = await query.refetch()
    if (result.isSuccess && current()) setDenied(false)
  }
  async function save(logo: string, revision: number) {
    if (!data || !current() || pending.current) throw Error(unavailable)
    if (logo && !validProfileImage(logo)) throw Error('Logo invalide.')
    pending.current = true
    setSaving(true)
    try {
      await client.cancelQueries({ queryKey, exact: true })
      if (!current() || client.getQueryData<CompanyLogo>(queryKey)?.revision !== revision)
        throw Error(conflict)
      const result = await http.patch<never, CompanyLogo>(url, { revision, logo }, { timeout: 15000 })
      if (!current() || !matches(result) || result.revision !== revision + 1 || result.logo !== logo)
        throw Error(unavailable)
      client.setQueryData(queryKey, result)
    } catch (e) {
      if (e instanceof AppApiError && (e.statusCode === 401 || e.statusCode === 403)) {
        setDenied(true)
        throw Error(unavailable, { cause: e })
      }
      if (e instanceof AppApiError && e.statusCode === 409) throw Error(conflict, { cause: e })
      if (e instanceof Error && e.message === conflict) throw e
      throw Error('Modification non confirmée. Rechargez le logo pour vérifier son état.', { cause: e })
    } finally {
      pending.current = false
      setSaving(false)
    }
  }
  return { data, loading: query.isLoading, refreshing: query.isFetching, saving, refresh, save }
}
