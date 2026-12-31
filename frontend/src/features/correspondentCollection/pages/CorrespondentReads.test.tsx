// @vitest-environment jsdom
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { http } from '../../../shared/api/http.ts'
import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { useAuthStore } from '../../auth/store.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { CorrespondentCollectionPage } from './CorrespondentCollectionPage.tsx'

const rate = '/company/exchange-rate'
const pin = '/security/transaction-pin/status'
const orders = '/correspondent-collections'
const accounts = orders + '/correspondents'
const withdrawals = '/correspondent-deliveries'
const requests = '/correspondent-modification-requests'
const adapter = http.defaults.adapter
let host: HTMLElement
let root: Root
let client: QueryClient
let calls: string[]
let writes: string[]
let read: (url: string) => Promise<unknown>

const button = (name: string) => Array.from(host.querySelectorAll('button'))
  .find(b => b.textContent?.trim() === name)
const field = (name: string) => Array.from(host.querySelectorAll('label'))
  .find(label => label.textContent?.startsWith(name))?.querySelector('input')
const submit = () => host.querySelector<HTMLButtonElement>('form button[type=submit]')!

const initial = {
  rate: 82000, company: 'Alpha', from: 'FCFA', to: 'GNF', updatedAt: '2026-12-20T08:00:00.000Z',
}
const revised = { ...initial, rate: 80000, updatedAt: '2026-12-20T08:30:00.000Z' }

function data(url: string) {
  if (url === rate) return initial
  if (url === pin) return { configured: true }
  return []
}

function tooManyRequests(wait = '0'): never {
  throw { response: { status: 429, headers: { 'retry-after': wait } }, message: 'Request failed with status code 429' }
}

function deferred() {
  let release!: () => void
  const waiting = new Promise<void>(resolve => { release = resolve })
  return { release, waiting }
}

async function settle(test: () => void) {
  await vi.waitFor(async () => {
    await act(() => new Promise<void>(resolve => setTimeout(resolve, 0)))
    test()
  }, { interval: 10, timeout: 2000 })
}

async function enter(label: string, text: string) {
  const el = field(label)!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, text)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function setActor(role: string, actor: string) {
  client.setQueryData(AUTH_ME_QUERY_KEY, {
    user: { id: actor }, memberships: [{ companyId: 'Alpha', role, membershipId: actor + '-member', status: 'active' }],
  })
}

function Back() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate(-1)}>Retour navigateur</button>
}

async function open(role = 'partner', tab = 'create-transaction') {
  setActor(role, 'A')
  await act(() => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/correspondent-collections?tab=' + tab]}>
        <Back />
        <CorrespondentCollectionPage />
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await settle(() => expect(client.isFetching()).toBe(0))
}

async function fill() {
  await enter('Nom du bénéficiaire', 'Démo')
  await enter('Montant saisi', '164000')
  await enter('PIN de transaction', '123456')
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto')
  vi.stubGlobal('crypto', webcrypto)
  Object.defineProperty(navigator, 'locks', {
    configurable: true, value: { request: (_key: string, run: () => void) => run() },
  })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  useAuthStore.getState().setAccessToken('session')
  useCompaniesStore.getState().setActiveCompanyId('Alpha')
  calls = []
  writes = []
  read = async url => data(url)
  http.defaults.adapter = async config => {
    const url = config.url!
    if (config.method === 'get') calls.push(url)
    else writes.push(url)
    const value = config.method === 'get' ? await read(url) : { transactionCode: 'TX-12345678' }
    return { config, headers: {}, status: 200, statusText: 'OK', data: { success: true, data: value } }
  }
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  client.clear()
  http.defaults.adapter = adapter
  onlineManager.setOnline(true)
  useCompaniesStore.getState().clearActiveCompanyId()
  useAuthStore.getState().clearAccessToken()
  sessionStorage.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it.each([
  ['partner', 'create-transaction', [pin, rate]],
  ['partner', 'my-transactions', [orders]],
  ['partner', 'my-withdrawals', [withdrawals]],
  ['partner', 'modification-requests', [requests]],
  ['manager', 'overview', [accounts, orders, withdrawals]],
  ['manager', 'pay-by-code', []],
  ['manager', 'transactions', [accounts, orders]],
  ['manager', 'create-withdrawal', [accounts]],
  ['manager', 'withdrawals', [withdrawals]],
  ['manager', 'modification-requests', [requests]],
] as const)('R10-B.1 reads only the active data for %s on %s', async (role, tab, expected) => {
  await open(role, tab)
  expect(calls.sort()).toEqual([...expected].sort())
  expect(writes).toEqual([])
})

it('R10-B.1 keeps typing local, separates list errors and returns to a warm cache', async () => {
  read = async url => url === requests ? tooManyRequests('60') : data(url)
  await open()
  await fill()
  expect(calls).toHaveLength(2)
  await act(() => button('Modifications')!.click())
  await settle(() => expect(host.textContent).toContain('Demandes indisponibles'))
  await act(() => button('Retour navigateur')!.click())
  await settle(() => expect(field('Montant saisi')).toBeTruthy())
  expect(host.textContent).not.toMatch(/429|Demandes indisponibles/)
  expect(calls).toHaveLength(3)
  expect(writes).toEqual([])
})

it('R10-B.1 waits for the whole manager overview instead of publishing incomplete totals', async () => {
  read = async url => url === withdrawals ? tooManyRequests('60') : data(url)
  await open('manager', 'overview')
  await settle(() => expect(host.textContent).toContain('Retraits indisponibles'))
  expect(host.textContent).not.toContain('Retraits confirmés')
  expect(host.textContent).not.toContain('Aucun retrait')
})

it('R10-B.1 never mistakes an unavailable PIN status for an unconfigured PIN', async () => {
  read = async url => url === pin ? tooManyRequests('60') : data(url)
  await open()
  await settle(() => expect(host.textContent).toContain('Statut du PIN indisponible'))
  expect(host.textContent).not.toContain('Configurer mon PIN')
  expect(submit()).toBeNull()
})

it('R10-B.1 rechecks the rate on submission, keeps the draft on 429 and requires a new decision', async () => {
  await open()
  await fill()
  read = async url => url === rate ? tooManyRequests() : data(url)
  await act(() => submit().click())
  await settle(() => expect(host.textContent).toContain('Taux indisponible'))
  expect(host.textContent).not.toMatch(/429|Aucun taux configuré|82.000/)
  expect(field('Montant saisi')!.value).toBe('164000')
  expect(field('Nom du bénéficiaire')!.value).toBe('Démo')
  expect(field('PIN de transaction')!.value).toBe('')
  expect(submit().disabled).toBe(true)
  expect(writes).toEqual([])
  read = async url => url === rate ? { ...revised, rate: 91000 } : data(url)
  await settle(() => expect(button('Réessayer')?.disabled).toBe(false))
  await act(() => button('Réessayer')!.click())
  await settle(() => expect(button('Accepter le nouveau taux')).toBeTruthy())
  expect(calls.filter(u => u === rate)).toHaveLength(3)
  expect(submit().disabled).toBe(true)
  await act(() => button('Accepter le nouveau taux')!.click())
  expect(writes).toEqual([])
  await enter('PIN de transaction', '123456')
  await act(() => submit().click())
  await settle(() => expect(writes).toEqual([orders]))
})

it('R10-B.1 blocks a cached rate after 429, including on a remount, invalidation and reconnect', async () => {
  await open()
  await fill()
  read = async url => url === rate ? tooManyRequests('60') : data(url)
  await act(() => button('Actualiser le taux')!.click())
  await settle(() => expect(host.textContent).toContain('Taux indisponible'))
  expect(field('Montant saisi')!.value).toBe('164000')
  expect(field('PIN de transaction')!.value).toBe('')
  expect(submit().disabled).toBe(true)
  await act(() => client.invalidateQueries({ queryKey: ['exchangeRate'] }))
  await act(() => onlineManager.setOnline(false))
  await act(() => onlineManager.setOnline(true))
  await act(() => button('Modifications')!.click())
  await act(() => button('Retour navigateur')!.click())
  await settle(() => expect(host.textContent).toContain('Taux indisponible'))
  expect(calls.filter(url => url === rate)).toHaveLength(2)
  expect(writes).toEqual([])
})

it('R10-B.1 rejects a changed rate before sending and invalidates the approval on an amount edit', async () => {
  await open()
  await fill()
  read = async url => url === rate ? { ...revised, rate: 91000 } : data(url)
  await act(() => submit().click())
  await settle(() => expect(button('Accepter le nouveau taux')).toBeTruthy())
  expect(writes).toEqual([])
  expect(field('PIN de transaction')!.value).toBe('')
  await act(() => button('Accepter le nouveau taux')!.click())
  await enter('Montant saisi', '182000')
  expect(button('Accepter le nouveau taux')).toBeTruthy()
  expect(writes).toEqual([])
})

it('R10-B.1 ignores a previous actor’s delayed rate in the same company', async () => {
  await open()
  const gate = deferred()
  read = async url => {
    if (url === rate) await gate.waiting
    return data(url)
  }
  await fill()
  await act(() => submit().click())
  read = async url => url === rate ? { ...revised, rate: 91000 } : data(url)
  await act(() => setActor('partner', 'B'))
  await settle(() => expect(host.textContent).toMatch(/91.000/))
  await act(() => gate.release())
  await settle(() => expect(client.isFetching()).toBe(0))
  expect(field('Montant saisi')!.value).toBe('')
  expect(host.textContent).not.toMatch(/82.000/)
  expect(writes).toEqual([])
})

it('R10-B.1 cancels the pending authorization across an offline event', async () => {
  await open()
  const gate = deferred()
  read = async url => {
    if (url === rate) await gate.waiting
    return data(url)
  }
  await fill()
  await act(() => submit().click())
  await act(() => onlineManager.setOnline(false))
  await act(() => onlineManager.setOnline(true))
  await act(() => gate.release())
  await settle(() => expect(client.isFetching()).toBe(0))
  expect(writes).toEqual([])
})

it('R10-B.1 keeps the active transaction filter through a round trip and groups keystrokes', async () => {
  await open('manager', 'transactions')
  const search = 'Rechercher par code'
  for (const value of ['D', 'Dé', 'Dém', 'Démo']) await enter(search, value)
  await act(() => new Promise(resolve => setTimeout(resolve, 400)))
  await settle(() => expect(client.isFetching()).toBe(0))
  await act(() => button('Modifications')!.click())
  await act(() => button('Retour navigateur')!.click())
  await settle(() => expect(field(search)?.value).toBe('Démo'))
  expect(calls.filter(u => u === orders)).toHaveLength(2)
  expect(writes).toEqual([])
})

it('R10-B.1 keeps AK-19 lookup available for other codes but blocks a rejected repeat', async () => {
  read = async url => url.startsWith(orders + '/TX-') ? tooManyRequests('60') : data(url)
  await open('manager', 'pay-by-code')
  await enter('Code de transaction', 'TX-12345678')
  await act(() => submit().click())
  await settle(() => expect(host.textContent).toContain('Recherche indisponible'))
  expect(field('Code de transaction')!.value).toBe('TX-12345678')
  expect(submit().disabled).toBe(true)
  await act(() => { submit().form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  expect(calls.filter(u => u.includes('TX-'))).toHaveLength(1)
  await enter('Code de transaction', 'TX-87654321')
  expect(submit().disabled).toBe(false)
  expect(writes).toEqual([])
})

it('R10-B.1 freezes a pending quote, cancels on navigation and retains only the amount options', async () => {
  await open()
  await fill()
  const gate = deferred()
  read = async url => {
    if (url === rate) await gate.waiting
    return data(url)
  }
  await act(() => submit().click())
  expect(submit().form!.hasAttribute('inert')).toBe(true)
  await act(() => button('Mes transactions')!.click())
  await act(() => gate.release())
  await settle(() => expect(client.isFetching()).toBe(0))
  await act(() => button('Retour navigateur')!.click())
  await settle(() => expect(field('Montant saisi')?.value).toBe('164000'))
  expect(field('Nom du bénéficiaire')?.value).toBe('')
  expect(field('PIN de transaction')?.value).toBe('')
  expect(writes).toEqual([])
})

it('R10-B.1 retries a refused lookup once after the wait, never an order', async () => {
  const path = orders + '/TX-12345678'
  read = async url => url === path ? tooManyRequests() : data(url)
  await open('manager', 'pay-by-code')
  await enter('Code de transaction', 'TX-12345678')
  await act(() => submit().click())
  await settle(() => expect(button('Réessayer')?.disabled).toBe(false))
  read = async () => ({
    id: 'row', transactionCode: 'TX-12345678', beneficiaryName: 'Démo', status: 'pending',
    amount: 82000, currency: 'GNF', payoutAmount: 5000, payoutCurrency: 'FCFA',
    createdAt: '2026-12-20T10:00:00Z',
  })
  await act(() => button('Réessayer')!.click())
  await settle(() => expect(host.textContent).toContain('Transaction trouvée.'))
  expect(calls.filter(u => u === path)).toHaveLength(2)
  expect(writes).toEqual([])
})

it.each(['absent', 'limited', 'recorded'])('R10-B.1 checks an explicit replay after a 429 (%s)', async state => {
  await open()
  await fill()
  const base = http.defaults.adapter!
  if (typeof base !== 'function') throw Error('Expected an HTTP adapter')
  http.defaults.adapter = async config => {
    if (config.method === 'post') {
      writes.push(config.url!)
      return tooManyRequests()
    }
    return base(config)
  }
  await act(() => submit().click())
  await settle(() => expect(button('Réessayer avec la même intention')).toBeTruthy())
  expect(writes).toEqual([orders])
  await enter('Montant saisi', '164001')
  expect(field('PIN de transaction')?.value).toBe('')
  expect(submit().disabled).toBe(false)
  await act(() => submit().click())
  expect(writes).toEqual([orders])
  expect(host.textContent).toContain('Ressaisissez')
  await fill()
  read = async url => {
    if (url === orders + '/intent') {
      if (state === 'limited') return tooManyRequests('5')
      if (state === 'absent') throw { response: { status: 404 }, message: 'Missing' }
      return { transactionCode: 'TX-12345678' }
    }
    return url === rate ? { ...revised, rate: 91000 } : data(url)
  }
  await act(() => submit().click())
  await settle(() => expect(calls).toContain(orders + '/intent'))
  if (state === 'absent') {
    await settle(() => expect(button('Accepter le nouveau taux')).toBeTruthy())
  } else if (state === 'limited') {
    await settle(() => expect(host.textContent).toContain('Vérification indisponible'))
  } else {
    await settle(() => expect(writes).toEqual([orders, orders]))
    expect(calls.at(-1)).toBe(orders + '/intent')
    return
  }
  expect(writes).toEqual([orders])
})

async function prepareCollection() {
  await open()
  await enter('Nom du bénéficiaire', 'Démo')
  await enter('Montant saisi', '82000')
  await enter('PIN de transaction', '123456')
}

it('R11 sends the exact version, company, direction and amounts displayed to the correspondent', async () => {
  await prepareCollection()
  let consent
  const base = http.defaults.adapter!
  if (typeof base !== 'function') throw Error('Expected an HTTP adapter')
  http.defaults.adapter = config => {
    if (config.method === 'post') consent = JSON.parse(config.data).approval
    return base(config)
  }
  await act(() => submit().click())
  await settle(() => expect(writes).toEqual([orders]))
  expect(consent).toEqual({
    rate: 82000, rateUpdatedAt: initial.updatedAt, companyId: 'Alpha',
    amount: 82000, currency: 'GNF', payoutAmount: 5000, payoutCurrency: 'FCFA',
    inputSide: 'account', conversionDirection: 'GNF_TO_FCFA',
  })
})

it('R11 shows both offers after a real dispatch is refused, preserves inputs and allows declining', async () => {
  await prepareCollection()
  const base = http.defaults.adapter!
  if (typeof base !== 'function') throw Error('Expected an HTTP adapter')
  http.defaults.adapter = async config => {
    if (config.method !== 'post') return base(config)
    writes.push(config.url!)
    read = async url => url === rate ? revised : data(url)
    throw { response: { status: 409, data: {
      success: false, errorCode: 'FINANCIAL_TERMS_CHANGED', message: 'Terms changed',
    } } }
  }
  await act(() => submit().click())
  await settle(() => expect(button('Renoncer à cette offre')).toBeTruthy())
  const comparison = host.textContent!.replace(/\s/g, '')
  expect(comparison).toMatch(/Ancienneoffre.*5000FCFA.*Nouvelleoffre.*5125FCFA/)
  expect(field('Nom du bénéficiaire')!.value).toBe('Démo')
  expect(field('Montant saisi')!.value).toBe('82000')
  expect(field('PIN de transaction')!.value).toBe('')
  expect(submit().disabled).toBe(true)
  await act(() => button('Renoncer à cette offre')!.click())
  expect(field('Montant saisi')!.value).toBe('82000')
  expect(field('PIN de transaction')!.disabled).toBe(true)
  expect(writes).toEqual([orders])
})

it('R11 asks for a new decision even when only the version changes before dispatch', async () => {
  await prepareCollection()
  read = async url => url === rate ? { ...initial, updatedAt: revised.updatedAt } : data(url)
  await act(() => submit().click())
  await settle(() => expect(button('Accepter le nouveau taux')).toBeTruthy())
  expect(writes).toEqual([])
  expect(field('PIN de transaction')!.value).toBe('')
})

it.each([
  { ...initial, company: 'Beta' }, { ...initial, updatedAt: undefined }, { ...initial, to: 'FCFA' },
])('R11 refuses an invalid offer locally (%j)', async offer => {
  read = async url => url === rate ? offer : data(url)
  await open()
  expect(field('PIN de transaction')!.disabled).toBe(true)
  expect(host.textContent).toContain('Offre indisponible')
  expect(writes).toEqual([])
})

it('R11 keeps the original uncertain key across a quote refusal, new consent and explicit retry', async () => {
  await prepareCollection()
  const base = http.defaults.adapter!
  if (typeof base !== 'function') throw Error('Expected an HTTP adapter')
  const attempts: { idempotencyKey: string; approval: { payoutAmount: number } }[] = []
  http.defaults.adapter = async config => {
    if (config.url === orders + '/intent') {
      throw { response: { status: 404 }, message: 'Missing' }
    }
    if (config.method !== 'post') return base(config)
    attempts.push(JSON.parse(config.data))
    if (attempts.length === 1) throw new Error('Network Error')
    if (attempts.length === 2) {
      read = async url => url === rate ? revised : data(url)
      throw { response: { status: 409, data: {
        success: false, errorCode: 'FINANCIAL_TERMS_CHANGED', message: 'Terms changed',
      } } }
    }
    return base(config)
  }
  await act(() => submit().click())
  await settle(() => expect(button('Vérifier le statut')).toBeTruthy())
  await enter('PIN de transaction', '123456')
  await act(() => submit().click())
  await settle(() => expect(button('Accepter le nouveau taux')).toBeTruthy())
  expect(button('Vérifier le statut')).toBeTruthy()
  await act(() => button('Accepter le nouveau taux')!.click())
  expect(attempts).toHaveLength(2)
  await enter('PIN de transaction', '123456')
  await act(() => submit().click())
  await settle(() => expect(host.textContent).toContain('TX-12345678'))
  expect(new Set(attempts.map(x => x.idempotencyKey)).size).toBe(1)
  expect(attempts.map(x => x.approval.payoutAmount)).toEqual([5000, 5000, 5125])
})
