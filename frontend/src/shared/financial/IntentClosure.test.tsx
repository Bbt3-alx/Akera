// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { http } from '../api/http.ts'
import { useAuthStore } from '../../features/auth/store.ts'
import { useCompaniesStore } from '../../features/companies/store.ts'
import { useFinancialIntent } from './useFinancialIntent.ts'
import { FinancialIntentNotice } from './FinancialIntentNotice.tsx'
import { save, scopedKey, slotFor } from './intentStore.ts'

vi.mock('../../features/auth/hooks.ts', () => ({ useMe: () => ({ data: { user: { id: 'alice' } } }) }))

function Form() {
  const intent = useFinancialIntent<string>('transaction', { reference: value => value })
  return <FinancialIntentNotice intent={intent} />
}

it('keeps an expired intent across repeated 404s, a failed closure and an unrelated response', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const locks = Object.getOwnPropertyDescriptor(navigator, 'locks')
  Object.defineProperty(navigator, 'locks', {
    configurable: true, value: { request: (_: string, task: () => unknown) => task() },
  })
  const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto')
  vi.stubGlobal('crypto', webcrypto)
  const scope = { user: 'alice', company: 'A', kind: 'transaction' } as const
  const id = crypto.randomUUID()
  const key = await scopedKey(scope, id)
  const slot = slotFor(scope)
  const host = document.createElement('div')
  const client = new QueryClient()
  const root = createRoot(host)
  const adapter = http.defaults.adapter
  let response = ''
  const urls: string[] = []
  try {
    useAuthStore.getState().setAccessToken('session-test')
    useCompaniesStore.getState().setActiveCompanyId('A')
    save(slot, { ...scope, key, id, createdAt: Date.now() - 31 * 86400000,
      state: 'unknown', fingerprint: 'a'.repeat(64) })
    http.defaults.adapter = async config => {
      urls.push(String(config.url))
      expect(config.headers['Idempotency-Key']).toBe(key)
      if (config.method === 'post' && !response) throw Error('Disconnected')
      const data = config.method === 'get'
        ? { success: false, code: 404, message: 'Not found', errorCode: 'FINANCIAL_INTENT_NOT_FOUND' }
        : { success: true, data: { closed: true, intentId: response } }
      return { data, config, status: 200, statusText: 'OK', headers: {} }
    }
    await act(() => root.render(<QueryClientProvider client={client}><Form /></QueryClientProvider>))
    const click = async (label: string) => {
      const button = [...host.querySelectorAll('button')].find(b => b.textContent === label)
      expect(button, label).toBeDefined()
      await act(async () => button!.click())
    }
    expect(host.textContent).not.toContain('Clôturer la tentative')
    for (let i = 0; i < 3; i++) await click('Vérifier le statut')
    expect(localStorage.getItem(slot)).toContain(id)
    await click('Clôturer la tentative')
    await click('Conserver la tentative')
    expect(urls).toHaveLength(3)
    for (response of ['', crypto.randomUUID(), id]) {
      await click('Vérifier le statut')
      await click('Clôturer la tentative')
      await click('Confirmer la clôture')
      if (response !== id) expect(localStorage.getItem(slot)).toContain(id)
    }
    expect(localStorage.getItem(slot)).toBeNull()
    expect(urls.filter(url => url.endsWith('/intent/close'))).toHaveLength(3)
    expect(host.textContent).toContain('Tentative clôturée')
  } finally {
    await act(() => root.unmount())
    client.clear()
    http.defaults.adapter = adapter
    useAuthStore.getState().clearAccessToken()
    localStorage.clear()
    useCompaniesStore.getState().clearActiveCompanyId()
    if (locks) Object.defineProperty(navigator, 'locks', locks)
    else Reflect.deleteProperty(navigator, 'locks')
    vi.unstubAllGlobals()
  }
})
