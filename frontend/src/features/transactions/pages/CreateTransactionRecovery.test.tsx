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
import { exchangeRateKeys } from '../../exchangeRates/hooks.ts'
import { CreateTransactionPage } from './CreateTransactionPage.tsx'

const originalAdapter = http.defaults.adapter
const locks = Object.getOwnPropertyDescriptor(navigator, 'locks')
let host: HTMLElement
let root: Root
let client: QueryClient
let keys: string[]
let readKeys: string[]
let drop: boolean
let missing: boolean
let unavailable: boolean
let denied: boolean
let waiting: Promise<void> | undefined

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  Object.defineProperty(navigator, 'locks', {
    configurable: true, value: { request: (_: string, callback: () => unknown) => callback() },
  })
  if (!crypto.subtle) {
    const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto')
    vi.stubGlobal('crypto', webcrypto)
  }
  waiting = undefined
  keys = []
  readKeys = []
  drop = true
  missing = unavailable = denied = false
  host = document.createElement('div')
  document.body.appendChild(host)
  http.defaults.adapter = async config => {
    const company = String(config.headers['x-company-id'])
    const read = config.url === '/transactions/intent'
    const key = read ? String(config.headers['Idempotency-Key']) : JSON.parse(config.data).idempotencyKey
    if (read) {
      readKeys.push(key)
      if (unavailable) throw Error('Service unavailable')
    } else {
      keys.push(key)
      if (waiting) await waiting
      if (drop) throw Error('Network Error')
    }
    const transaction = {
      company, id: 'document', transactionCode: 'AL-2026', beneficiaryName: 'Fanta Essai',
      idempotencyKey: key, inputAmount: 14800, inputCurrency: 'FCFA', createdBy: 'partner',
    }
    const data = missing && read
      ? { success: false, code: 404, message: 'Not found', errorCode: 'FINANCIAL_INTENT_NOT_FOUND' }
      : denied
        ? { success: false, code: 422, message: 'Montant refusé' }
        : { success: true, data: { transaction } }
    return { config, data, status: 200, statusText: 'OK', headers: {} }
  }
  await mount()
})

async function mount(user = 'partner', company = 'Alpha') {
  if (host.hasChildNodes()) {
    await act(() => root.unmount())
    client.clear()
  }
  useAuthStore.getState().setAccessToken('session-' + user)
  useCompaniesStore.getState().setActiveCompanyId(company)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(AUTH_ME_QUERY_KEY, {
    user: { id: user },
    memberships: [{ companyId: company, companyName: company, role: 'partner', status: 'active' }],
  })
  client.setQueryData(exchangeRateKeys.current(company), { rate: 82000, updatedAt: '2026-12-18' })
  root = createRoot(host)
  await act(() => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter><CreateTransactionPage /></MemoryRouter>
    </QueryClientProvider>,
  ))
}

afterEach(async () => {
  await act(() => root.unmount())
  client.clear()
  host.remove()
  http.defaults.adapter = originalAdapter
  if (locks) Object.defineProperty(navigator, 'locks', locks)
  else Reflect.deleteProperty(navigator, 'locks')
  useAuthStore.getState().clearAccessToken()
  useCompaniesStore.getState().clearActiveCompanyId()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function button(label: string) {
  return [...host.querySelectorAll('button')].find(b => b.textContent === label)
}
async function click(label: string) {
  expect(button(label), label).toBeDefined()
  await act(() => button(label)!.click())
}
async function waitFor(text: string) {
  for (let count = 0; count < 60 && !host.textContent?.includes(text); count++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  }
  expect(host.textContent).toContain(text)
}
async function enter(amount = 14800) {
  await act(() => {
    for (const [name, value] of Object.entries({ inputAmount: String(amount), beneficiaryName: 'Fanta Essai' })) {
      const input = host.querySelector('[name="' + name + '"]')!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
  })
}
async function lose() {
  await enter()
  await click('Créer une transaction')
  await waitFor('Résultat à vérifier')
}

it('recovers after reload without storing business fields, and accepts an explicit identical new transfer', async () => {
  await lose()
  expect(JSON.stringify(localStorage)).not.toMatch(/Fanta Essai|14800/)
  await mount()
  await click('Vérifier le statut')
  await waitFor('AL-2026')
  expect(readKeys).toEqual(keys)
  expect(keys).toHaveLength(1)
  await click('Nouvelle opération')
  drop = false
  await enter()
  await click('Créer une transaction')
  await waitFor('AL-2026')
  expect(new Set(keys).size).toBe(2)
})

it('uses one key for a double submission, five retries, downtime and a temporary 404', async () => {
  await enter()
  await act(() => {
    const submit = button('Créer une transaction')!
    submit.click()
    submit.click()
  })
  await waitFor('Résultat à vérifier')
  expect(keys).toHaveLength(1)
  unavailable = true
  await click('Vérifier le statut')
  await waitFor('indisponible')
  unavailable = false
  missing = true
  await click('Vérifier le statut')
  await waitFor('introuvable')
  await enter(14801)
  await click('Réessayer avec la même intention')
  await waitFor('données initiales')
  expect(keys).toHaveLength(1)
  for (let i = 0; i < 5; i++) {
    await mount()
    await enter()
    await click('Réessayer avec la même intention')
    await waitFor('Résultat à vérifier')
    await vi.waitFor(() => expect(keys).toHaveLength(i + 2))
  }
  expect(new Set([...keys, ...readKeys]).size).toBe(1)
})

it('isolates a lost response across logout, a different user and a different company', async () => {
  await lose()
  useAuthStore.getState().clearAccessToken()
  await mount('other')
  expect(button('Vérifier le statut')).toBeUndefined()
  await mount('partner', 'Beta')
  expect(button('Vérifier le statut')).toBeUndefined()
  await mount()
  await click('Vérifier le statut')
  await waitFor('AL-2026')
  expect(readKeys).toEqual(keys)
})

it('will not turn an expired uncertainty into a new submission', async () => {
  await lose()
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 31 * 86400000)
  await mount()
  await waitFor('expiré')
  expect(button('Créer une transaction')).toBeUndefined()
  await click('Vérifier le statut')
  await waitFor('AL-2026')
  expect(keys).toHaveLength(1)
})

it('fails closed on blocked persistence and on a corrupted record', async () => {
  await enter()
  const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('Full') })
  await click('Créer une transaction')
  await waitFor('stockage')
  blocked.mockRestore()
  expect(keys).toHaveLength(0)
  await lose()
  const slot = Object.keys(localStorage).find(name => name.startsWith('akera.intent.'))!
  localStorage.setItem(slot, '{')
  await mount()
  await waitFor('illisible')
  expect(button('Créer une transaction')).toBeUndefined()
  expect(keys).toHaveLength(1)
})

it('lets the user correct a definitive first rejection', async () => {
  denied = true
  drop = false
  await enter()
  await click('Créer une transaction')
  await waitFor('Montant refusé')
  expect(button('Vérifier le statut')).toBeUndefined()
  denied = false
  await enter(14801)
  await click('Créer une transaction')
  await waitFor('AL-2026')
  expect(new Set(keys).size).toBe(2)
})

it('does not release the key on a first refusal arriving after a second tab has submitted', async () => {
  let release!: () => void
  waiting = new Promise(resolve => { release = resolve })
  denied = true
  drop = false
  await enter()
  await click('Créer une transaction')
  await vi.waitFor(() => expect(keys).toHaveLength(1))
  const key = Object.keys(localStorage).find(name => name.startsWith('akera.intent.'))!
  const first = JSON.parse(localStorage.getItem(key)!)
  const next = { ...first, attempt: crypto.randomUUID() }
  localStorage.setItem(key, JSON.stringify(next))
  await act(async () => { release(); await waiting })
  await waitFor('Résultat à vérifier')
  expect(JSON.parse(localStorage.getItem(key)!)).toEqual(next)
})
