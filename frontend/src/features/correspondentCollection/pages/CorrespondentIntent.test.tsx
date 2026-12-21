// @vitest-environment jsdom
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { http } from '../../../shared/api/http.ts'
import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { useAuthStore } from '../../auth/store.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { exchangeRateKeys } from '../../exchangeRates/hooks.ts'
import { CorrespondentCollectionPage } from './CorrespondentCollectionPage.tsx'

const originalAdapter = http.defaults.adapter
const profiles = [
  {
    kind: 'collection', role: 'partner', tab: 'create-transaction', url: '/correspondent-collections',
    amount: 164000, amountLabel: 'Montant saisi', nameLabel: 'Nom du bénéficiaire', code: 'TX-12345678',
  },
  {
    kind: 'withdrawal', role: 'manager', tab: 'create-withdrawal', url: '/correspondent-deliveries',
    amount: 20000, amountLabel: 'Montant à retirer', nameLabel: 'Bénéficiaire', code: 'CDL-261217-ABCD',
  },
] as const
const partner = {
  membershipId: 'member', name: 'Moussa Démo', currency: 'GNF',
  status: 'active', balance: 500000, availableBalance: 500000,
}

let client: QueryClient
let root: Root
let host: HTMLElement
let sentKeys: string[]
let checkedKeys: string[]
let loseReply: boolean
let statusUnavailable: boolean
let pendingResponse: Promise<void> | undefined

function button(label: string) {
  return Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === label)
}

async function waitFor(assertion: () => void) {
  await vi.waitFor(async () => {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    assertion()
  }, { interval: 10 })
}

function field(label: string) {
  return Array.from(host.querySelectorAll('form label'))
    .find(node => node.textContent?.startsWith(label))?.querySelector('input')
}

async function enter(label: string, value: string) {
  const input = field(label)!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function submit(times = 1) {
  await enter('PIN de transaction', '284639')
  const form = field('PIN de transaction')!.form!
  await act(async () => {
    for (let i = 0; i < times; i++) {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    }
  })
  await waitFor(() => {
    expect(field('PIN de transaction')?.value ?? '').toBe('')
    expect(host.querySelector('button[type=submit]')?.textContent).not.toBe('Traitement en cours…')
  })
}

async function mount(tab: string) {
  await act(() => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/correspondent-collections?tab=' + tab]}>
        <CorrespondentCollectionPage />
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await waitFor(() => expect(host.textContent).not.toContain('Données en cours de chargement'))
}

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  client.clear()
  onlineManager.setOnline(true)
  http.defaults.adapter = originalAdapter
  useCompaniesStore.getState().clearActiveCompanyId()
  useAuthStore.getState().clearAccessToken()
  localStorage.clear()
  sessionStorage.clear()
  Reflect.deleteProperty(navigator, 'locks')
  vi.unstubAllGlobals()
})

describe.each(profiles)('correspondent $kind', profile => {
  const { amount, amountLabel, nameLabel, url, tab, code, role, kind } = profile
  const record = {
    id: 'record', amount, currency: 'GNF', status: 'pending', correspondentMembership: 'member',
    beneficiaryName: 'Lamine Démo', createdByName: 'Auteur Démo', createdAt: '2026-12-17T10:00:00Z',
    ...(kind === 'collection'
      ? { transactionCode: code, payoutAmount: 10000, payoutCurrency: 'FCFA' }
      : { deliveryCode: code }),
  }

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    // jsdom lacks SubtleCrypto. Use the real digest implementation during retries.
    const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto')
    vi.stubGlobal('crypto', webcrypto)
    Object.defineProperty(navigator, 'locks', {
      configurable: true, value: { request: (_name: string, run: () => Promise<void>) => run() },
    })
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    useCompaniesStore.getState().setActiveCompanyId('Alpha')
    useAuthStore.getState().setAccessToken('fake-session')
    client.setQueryData(AUTH_ME_QUERY_KEY, {
      user: { id: role }, memberships: [{ companyId: 'Alpha', role, status: 'active' }],
    })
    sentKeys = []
    checkedKeys = []
    loseReply = true
    statusUnavailable = false
    pendingResponse = undefined
    http.defaults.adapter = async config => {
      let data: unknown = []
      if (config.url === url && config.method === 'post') {
        sentKeys.push(JSON.parse(config.data).idempotencyKey)
        if (pendingResponse) await pendingResponse
        if (loseReply) throw new Error('Network Error')
        data = record
      } else if (config.url === url + '/intent') {
        checkedKeys.push(String(config.headers.get('Idempotency-Key')))
        if (statusUnavailable) throw new Error('Network Error')
        data = record
      } else if (config.url === '/company/exchange-rate') data = { rate: 82000, company: 'Alpha', from: 'FCFA', to: 'GNF', updatedAt: '2026-12-20T08:00:00.000Z' }
      else if (config.url === '/security/transaction-pin/status') data = { configured: true }
      else if (config.url === '/correspondent-collections/correspondents') data = [partner]
      else if (config.url === url && sentKeys.length > 0) data = [record]
      return { config, headers: {}, status: 200, statusText: 'OK', data: { success: true, data } }
    }
    await mount(tab)
    await waitFor(() => expect(field(amountLabel)).toBeTruthy())
    await fill()
  })

  async function fill() {
    await enter(nameLabel, record.beneficiaryName)
    await enter(amountLabel, String(amount))
  }

  it('sends a single request for a double submission', async () => {
    await submit(2)
    expect(sentKeys).toHaveLength(1)
  })

  it('keeps the original key for five retries and never stores the PIN or beneficiary', async () => {
    await submit()
    for (let retry = 0; retry < 5; retry++) await submit()
    expect(sentKeys).toHaveLength(6)
    expect(sentKeys[0]).toBeTruthy()
    expect(new Set(sentKeys).size).toBe(1)
    expect(JSON.stringify([localStorage, sessionStorage])).not.toMatch(/284639|Lamine Démo/)
    expect(host.textContent).toMatch(/résultat à vérifier/i)
    expect(host.textContent).not.toContain('Network Error')
  })

  it('preserves the explicit offline refusal and never resends on reconnect', async () => {
    onlineManager.setOnline(false)
    await submit()
    expect(host.textContent).toContain('Hors connexion')
    expect(host.textContent).not.toContain('Résultat à vérifier')
    expect(field('PIN de transaction')!.value).toBe('')
    await act(() => onlineManager.setOnline(true))
    expect(sentKeys).toEqual([])
  })

  it('reuses the same key after returning to the tab with a refreshed session and rate', async () => {
    await submit()
    const list = kind === 'collection' ? 'Mes transactions' : 'Retraits'
    const creation = kind === 'collection' ? 'Créer une transaction' : 'Demander un retrait'
    await act(() => button(list)!.click())
    await act(() => {
      useAuthStore.getState().setAccessToken('refreshed-session')
      client.setQueryData(exchangeRateKeys.current('Alpha'), { rate: 90000 })
      button(creation)!.click()
    })
    await waitFor(() => expect(button('Vérifier le statut')).toBeTruthy())
    await fill()
    loseReply = false
    await submit()
    expect(sentKeys).toEqual([sentKeys[0], sentKeys[0]])
    expect(host.textContent).toContain(code)
  })

  it('does not restore an old form or submit when a delayed POST arrives after verification', async () => {
    let release!: () => void
    pendingResponse = new Promise(resolve => { release = resolve })
    loseReply = false
    await enter('PIN de transaction', '284639')
    await act(() => field('PIN de transaction')!.form!.requestSubmit())
    await waitFor(() => expect(sentKeys).toHaveLength(1))
    await act(() => root.render(null))
    await mount(tab)
    await act(() => button('Vérifier le statut')!.click())
    await waitFor(() => expect(host.textContent).toContain(code))
    await act(() => button('Nouvelle opération')!.click())
    await waitFor(() => expect(field(nameLabel)).toBeTruthy())
    await enter(nameLabel, 'Nouvelle bénéficiaire')
    await act(() => release())
    await waitFor(() => expect(client.isMutating()).toBe(0))
    expect(field(nameLabel)!.value).toBe('Nouvelle bénéficiaire')
    expect(host.textContent).not.toContain(code)
    expect(button('Vérifier le statut')).toBeUndefined()
    expect(sentKeys).toHaveLength(1)
    expect(checkedKeys).toEqual(sentKeys)
  })

  it('blocks edited amounts while the previous response remains uncertain', async () => {
    await submit()
    await enter(amountLabel, String(amount + 1))
    await submit()
    expect(sentKeys).toHaveLength(1)
  })

  it('recovers after remount, tolerates an unavailable status service and starts a new explicit intent', async () => {
    await submit()
    statusUnavailable = true
    await act(() => root.render(null))
    await mount(tab)
    await waitFor(() => expect(button('Vérifier le statut')).toBeTruthy())
    await act(() => button('Vérifier le statut')!.click())
    await waitFor(() => expect(checkedKeys.length).toBeGreaterThan(0))
    expect(sentKeys).toHaveLength(1)
    expect(host.textContent).not.toContain(code)
    statusUnavailable = false
    await act(() => button('Vérifier le statut')!.click())
    await waitFor(() => expect(host.textContent).toContain(code))
    expect(new Set(checkedKeys)).toEqual(new Set(sentKeys))
    expect(field('PIN de transaction')).toBeFalsy()
    await act(() => button('Nouvelle opération')!.click())
    await waitFor(() => expect(field(nameLabel)).toBeTruthy())
    await fill()
    loseReply = false
    await submit()
    expect(sentKeys).toHaveLength(2)
    expect(sentKeys[0]).not.toBe(sentKeys[1])
    expect(host.textContent).toContain(code)
    if (kind === 'withdrawal') {
      await act(() => button('Retraits')!.click())
      await waitFor(() => expect(host.textContent).toContain(code))
      expect(host.textContent).toContain('Auteur Démo')
      expect(host.textContent).toContain('2026')
    }
  })
})
