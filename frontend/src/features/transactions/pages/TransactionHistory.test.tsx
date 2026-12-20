// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { http } from '../../../shared/api/http.ts'
import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { useAuthStore } from '../../auth/store.ts'
import { TransactionSearchPage } from './TransactionSearchPage.tsx'
import { TransactionsPage } from './TransactionsPage.tsx'
import { TransactionDetailsPage } from './TransactionDetailsPage.tsx'

let client: QueryClient
let router: ReturnType<typeof createMemoryRouter>
let root: Root
let host: HTMLElement
let calls: { path: string; page?: number; history?: string; status?: string; beneficiary?: string }[]
const original = http.defaults.adapter
const press = async (text: string) => {
  const el = [...host.querySelectorAll<HTMLElement>('a,button')].find(node => node.textContent === text)
  expect(el, text).toBeDefined()
  await act(async () => el?.click())
  await settle()
}
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 25)) })

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  useAuthStore.getState().setAccessToken('test')
  useCompaniesStore.getState().setActiveCompanyId('Alpha')
  client.setQueryData(AUTH_ME_QUERY_KEY, { user: { id: 'U' }, memberships: ['Alpha', 'Beta'].map(companyId =>
    ({ companyId, role: 'manager', status: 'active', membershipId: 'member-' + companyId })) })
  calls = []
  http.defaults.adapter = async config => {
    const params = config.data ? JSON.parse(config.data) : config.params ?? {}
    calls.push({ path: config.url, ...params })
    const page = params.page ?? 1
    const row = (i: number) => ({
      _id: 'id-' + i, transactionCode: 'TX-' + i, company: 'Alpha', status: 'pending',
      createdAt: '2026-01-01', companyAmount: i + 1, companyCurrency: 'FCFA', beneficiaryName: 'Démo ' + i,
    })
    const data = config.url?.includes('/code/') ? { success: true, data: row(20) } : {
      success: true, pagination: { page, limit: 10, total: 25, totalPages: 3, history: 'bounded', newer: page > 1 ? 1 : 0 },
      data: Array.from({ length: page === 3 ? 5 : 10 }, (_, i) => row(10 * (page - 1) + i)),
    }
    return { data, config, headers: {}, status: 200, statusText: 'OK' }
  }
  router = createMemoryRouter([
    { path: '/app/transactions', element: <TransactionsPage /> },
    { path: '/app/transactions/search', element: <TransactionSearchPage /> },
    { path: '/app/transactions/:transactionCode', element: <TransactionDetailsPage /> },
  ], { initialEntries: ['/app/transactions'] })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root.render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>))
  await settle()
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  client.clear()
  router.dispose()
  http.defaults.adapter = original
  useAuthStore.getState().clearAccessToken()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
it('AK-15 navigates with the server boundary and starts a fresh series on refresh', async () => {
  expect(host.textContent).toContain('1 à 10 sur 25')
  await press('Dernière')
  expect(calls.at(-1)).toMatchObject({ page: 3, history: 'bounded' })
  expect(host.textContent).toContain('21 à 25 sur 25')
  expect(host.textContent).toMatch(/nouvelle transaction/i)
  await press('Actualiser')
  expect(calls.at(-1)).toMatchObject({ page: 1, history: 'start' })
})
it('AK-15 preserves status and page on return from a detail and resets on a different company', async () => {
  const status = host.querySelector('select')!
  await act(async () => {
    status.value = 'pending'
    status.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
  await press('Dernière')
  await press('Consulter')
  await press('Retour à la liste')
  expect(host.querySelector('select')?.value).toBe('pending')
  expect(host.textContent).toContain('21 à 25 sur 25')
  await act(async () => useCompaniesStore.getState().setActiveCompanyId('Beta'))
  await settle()
  expect(host.querySelector('select')?.value).toBe('all')
  expect(calls.at(-1)).toMatchObject({ page: 1, history: 'start' })
})
it('AK-15 sends named filters in a read-only search body and clears them on reset', async () => {
  const input = host.querySelector<HTMLInputElement>('[name=beneficiary]')
  expect(input).toBeTruthy()
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Démo')
    input!.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await press('Filtrer')
  expect(calls.at(-1)).toMatchObject({ path: '/transactions/history/search', beneficiary: 'Démo' })
  expect(router.state.location.search).toBe('')
  await press('Réinitialiser')
  expect(calls.at(-1)?.beneficiary).toBeUndefined()
})

it('AK-15 returns to the last filtered page from a detail opened through code search', async () => {
  const status = host.querySelector('select')!
  await act(async () => {
    status.value = 'pending'
    status.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await settle()
  await press('Dernière')
  await press('Rechercher par code')
  const input = host.querySelector<HTMLInputElement>('input[placeholder="AKR-000001"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'TX-20')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await press('Rechercher')
  const detail = host.querySelector<HTMLAnchorElement>('a[href="/app/transactions/TX-20"]')
  expect(detail).toBeTruthy()
  await act(async () => detail!.click())
  await settle()
  await press('Retour à la liste')
  expect(host.querySelector('select')?.value).toBe('pending')
  expect(host.textContent).toContain('21 à 25 sur 25')
})
