// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { http } from '../../../shared/api/http.ts'
import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { useAuthStore } from '../../auth/store.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { CorrespondentCollectionPage } from './CorrespondentCollectionPage.tsx'

const adapter = http.defaults.adapter
const first = 'TX-11111111'
const second = 'TX-22222222'
let host: HTMLElement
let root: Root
let client: QueryClient
let calls: string[]
let writes: string[]
let read: (code: string) => Promise<unknown>

function record(code: string) {
  return {
    id: code, transactionCode: code, beneficiaryName: code === first ? 'Premier Démo' : 'Second Démo',
    correspondentMembership: 'partner', amount: 82000, currency: 'GNF', status: 'pending',
    payoutAmount: 5000, payoutCurrency: 'FCFA', createdAt: '2026-12-17T10:00:00Z',
    confirmationVersion: 'reviewed',
  }
}

function pending() {
  let resolve!: () => void
  const wait = new Promise<void>(done => { resolve = done })
  return { resolve, wait }
}

const input = () => host.querySelector<HTMLInputElement>('#code-de-transaction')!
const search = () => input().form!.querySelector('button')!
const pin = () => host.querySelector<HTMLInputElement>('input[type=password]')
const alert = () => input().form!.parentElement!.querySelector('[role=alert]')

async function until(test: () => void) {
  await vi.waitFor(async () => {
    await act(() => new Promise<void>(done => setTimeout(done, 0)))
    test()
  }, { interval: 10, timeout: 1600 })
}

async function enter(field: HTMLInputElement, value: string) {
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function lookup(code?: string) {
  if (code) await enter(input(), code)
  await act(() => search().click())
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  client = new QueryClient({
    defaultOptions: { queries: { retry: 1, retryDelay: 0, staleTime: 30_000, refetchOnWindowFocus: false } },
  })
  useAuthStore.getState().setAccessToken('session')
  useCompaniesStore.getState().setActiveCompanyId('Alpha')
  client.setQueryData(AUTH_ME_QUERY_KEY, {
    user: { id: 'manager' }, memberships: [{ companyId: 'Alpha', role: 'manager', status: 'active' }],
  })
  calls = []
  writes = []
  read = async code => record(code)
  http.defaults.adapter = async config => {
    if (config.method !== 'get') writes.push(config.method ?? 'unknown')
    const code = config.url?.match(/^\/correspondent-collections\/(TX-\d+)$/)?.[1]
    let data: unknown = config.url === '/security/transaction-pin/status' ? { configured: true } : []
    if (code) {
      calls.push(code)
      data = await read(code)
    }
    return { config, headers: {}, status: 200, statusText: 'OK', data: { success: true, data } }
  }
  await act(() => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/correspondent-collections?tab=pay-by-code']}>
        <CorrespondentCollectionPage />
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await until(() => expect(input()).toBeTruthy())
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  client.clear()
  http.defaults.adapter = adapter
  useCompaniesStore.getState().clearActiveCompanyId()
  useAuthStore.getState().clearAccessToken()
  sessionStorage.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
  expect(writes).toEqual([])
})

it('AK-19 retries the same GET after two failed reads and blocks repeated clicks until completion', async () => {
  const gate = pending()
  read = async code => {
    if (calls.length <= 2) throw new Error('Network Error')
    await gate.wait
    return record(code)
  }
  await lookup('  ' + first + ' ')
  await until(() => expect(alert()).toBeTruthy())
  expect(calls).toEqual([first, first])
  expect(input().value.trim()).toBe(first)
  const message = alert()!.textContent
  const label = search().textContent
  await lookup()
  await until(() => expect(calls).toEqual([first, first, first]))
  expect(label).toBe('Rechercher à nouveau')
  expect(message).toContain('connexion')
  expect(message).not.toContain('API')
  expect(search().disabled).toBe(true)
  expect(search().textContent).toContain('Recherche…')
  expect(alert()).toBeNull()
  expect(pin()).toBeNull()
  await lookup()
  await act(() => gate.resolve())
  await until(() => expect(host.textContent).toContain('Premier Démo'))
  expect(pin()?.value).toBe('')
  expect(calls).toHaveLength(3)
})

it('AK-19 ignores a late response after a different code was selected', async () => {
  const gate = pending()
  read = async code => {
    if (code === first) await gate.wait
    return record(code)
  }
  await lookup(first)
  await until(() => expect(calls).toEqual([first]))
  await lookup(second)
  await until(() => expect(host.textContent).toContain('Second Démo'))
  await act(async () => { gate.resolve(); await new Promise(done => setTimeout(done, 20)) })
  expect(host.textContent).not.toContain('Premier Démo')
  expect(host.textContent).toContain('Second Démo')
  expect(calls).toEqual([first, second])
})

it('AK-19 discards the old PIN and hides cached payment data during a fresh lookup', async () => {
  await lookup(first)
  await until(() => expect(pin()).toBeTruthy())
  await enter(pin()!, '123456')
  const gate = pending()
  read = async code => {
    await gate.wait
    return record(code)
  }
  await lookup()
  await until(() => expect(calls).toEqual([first, first]))
  expect(pin()).toBeNull()
  expect(host.textContent).not.toContain('Premier Démo')
  await act(() => gate.resolve())
  await until(() => expect(pin()?.value).toBe(''))
  await enter(input(), second)
  expect(pin()).toBeNull()
  await lookup(first)
  await until(() => expect(calls).toEqual([first, first, first]))
})

it('AK-19 starts a new read if the operator returns to a still pending code', async () => {
  const gate = pending()
  read = async code => {
    if (calls.length === 1) {
      await gate.wait
      return { ...record(code), beneficiaryName: 'Information périmée' }
    }
    return record(code)
  }
  await lookup(first)
  await until(() => expect(calls).toEqual([first]))
  await lookup(second)
  await until(() => expect(host.textContent).toContain('Second Démo'))
  await lookup(first)
  await until(() => expect(host.textContent).toContain('Premier Démo'))
  await act(async () => { gate.resolve(); await new Promise(done => setTimeout(done, 20)) })
  expect(host.textContent).not.toContain('Information périmée')
  expect(calls).toEqual([first, second, first])
})
