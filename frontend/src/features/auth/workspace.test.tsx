// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Providers } from '../../app/providers.tsx'
import { http } from '../../shared/api/http.ts'
import { queryClient } from '../../shared/api/queryClient.ts'
import { ProtectedRoute } from '../../shared/components/ProtectedRoute.tsx'
import { CompanySelectPage } from '../companies/pages/CompanySelectPage.tsx'
import { useCompaniesStore } from '../companies/store.ts'
import { AUTH_ME_QUERY_KEY } from './hooks.ts'
import { useAuthStore } from './store.ts'

const adapter = http.defaults.adapter
const profile = (companies: string[]) => ({
  user: { id: 'operator', isVerified: true },
  memberships: companies.map(companyId => ({ companyId, membershipId: 'm' + companyId, status: 'active' })),
})
const info = () => queryClient.getQueryData(AUTH_ME_QUERY_KEY)
const setCompany = (company: string) => useCompaniesStore.getState().setActiveCompanyId(company)
const key = ['balances', 'A']
let root: Root
let host: HTMLElement
let reads: string[]
let online: boolean
let revoke: boolean
let code: string

async function show() {
  await act(() => root.render(
    <Providers>
      <MemoryRouter initialEntries={['/app']}>
        <Routes>
          <Route path="/app" element={<ProtectedRoute>Solde privé</ProtectedRoute>} />
          <Route path="/select-company" element={<CompanySelectPage />} />
        </Routes>
      </MemoryRouter>
    </Providers>,
  ))
}

async function settle() {
  await act(async () => { await new Promise(resolve => window.setTimeout(resolve, 15)) })
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  online = true
  vi.spyOn(window.navigator, 'onLine', 'get').mockImplementation(() => online)
  localStorage.clear()
  sessionStorage.clear()
  useAuthStore.getState().setAccessToken('local')
  setCompany('A')
  queryClient.setQueryData(AUTH_ME_QUERY_KEY, profile(['A', 'B']))
  queryClient.setQueryData(['myInvitations'], [])
  queryClient.setQueryData(key, 120)
  host = document.createElement('div')
  root = createRoot(host)
  reads = []
  revoke = false
  code = 'COMPANY_ACCESS_DENIED'
  http.defaults.adapter = async config => {
    reads.push(config.url!)
    if (config.url === '/company-invitations/mine') {
      return { config, status: 200, statusText: 'OK', headers: {}, data: { success: true, data: [] } }
    }
    const data = config.url === '/auth/me'
      ? { success: true, data: profile(revoke ? ['B'] : ['A', 'B']) }
      : { success: false, code: 403, errorCode: code, message: 'Refus' }
    return { config, status: 200, statusText: 'OK', headers: {}, data }
  }
})

afterEach(async () => {
  await act(() => root.unmount())
  http.defaults.adapter = adapter
  queryClient.clear()
  useAuthStore.getState().clearAccessToken()
  useCompaniesStore.getState().clearActiveCompanyId()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('refuses to render when the stored choice is no longer an active membership', async () => {
  queryClient.setQueryData(AUTH_ME_QUERY_KEY, profile(['B']))
  await show()
  expect(host.textContent).toContain('Vous n’avez plus accès')
  expect(host.textContent).toContain('Sélecteur d’entreprise')
  expect(useCompaniesStore.getState().activeCompanyId).toBeNull()
  expect(queryClient.getQueryData(key)).toBeUndefined()
  expect(info()).toEqual(profile(['B']))
})

it('evicts the denied workspace without signing out or losing financial markers', async () => {
  localStorage.setItem('pending-marker', 'unknown')
  await show()
  await act(async () => { await expect(http.get('/balances')).rejects.toMatchObject({ statusCode: 403 }) })
  await settle()
  expect(host.textContent).toContain('Vous n’avez plus accès')
  expect(host.textContent).toContain('Sélecteur d’entreprise')
  expect(info()).toEqual(profile(['B']))
  expect(useAuthStore.getState().accessToken).toBe('local')
  expect(localStorage.getItem('pending-marker')).toBe('unknown')
  expect(reads).toEqual(['/balances'])
})

it('keeps a role-specific refusal local to the requested feature', async () => {
  code = 'INSUFFICIENT_PERMISSIONS'
  await show()
  await act(async () => { await expect(http.get('/restricted')).rejects.toMatchObject({ statusCode: 403 }) })
  await settle()
  expect(host.textContent).toBe('Solde privé')
  expect(info()).toEqual(profile(['A', 'B']))
})

it('does not apply a late denial to another workspace or reinstate the old profile', async () => {
  let resolve!: (value: ReturnType<typeof profile>) => void
  const pending = new Promise<ReturnType<typeof profile>>(done => { resolve = done })
  const stale = queryClient.fetchQuery({ queryKey: AUTH_ME_QUERY_KEY, staleTime: 0,
    queryFn: () => pending }).catch(() => undefined)
  const refusal = http.get('/balances')
  setCompany('B')
  await expect(refusal).rejects.toMatchObject({ statusCode: 403 })
  resolve(profile(['A', 'B']))
  await stale
  expect(info()).toEqual(profile(['B']))
  expect(useCompaniesStore.getState().activeCompanyId).toBe('B')
})

it('hides offline data and requires fresh authority before resuming', async () => {
  await show()
  online = false
  await act(() => { window.dispatchEvent(new Event('offline')) })
  expect(host.textContent).not.toContain('Solde privé')
  expect(host.textContent).toContain('Se déconnecter')
  revoke = true
  online = true
  await act(() => { window.dispatchEvent(new Event('online')) })
  await settle()
  expect(reads).toEqual(['/auth/me'])
  expect(host.textContent).toContain('Vous n’avez plus accès')
  expect(host.textContent).toContain('Sélecteur d’entreprise')
})

it('rechecks a visible session periodically without fetching financial data', async () => {
  vi.useFakeTimers()
  await show()
  revoke = true
  await act(async () => { await vi.advanceTimersByTimeAsync(60_100) })
  // The selector also checks the user's inbox when its cache has expired.
  expect(reads).toEqual(['/auth/me', '/company-invitations/mine'])
  expect(host.textContent).toContain('Vous n’avez plus accès')
  expect(host.textContent).toContain('Sélecteur d’entreprise')
})
