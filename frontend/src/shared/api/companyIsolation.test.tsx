// @vitest-environment jsdom
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../features/auth/store.ts'
import { useCompaniesStore } from '../../features/companies/store.ts'
import { useCreateCompanyCashDeposit } from '../../features/companyCash/hooks.ts'
import { useUpdateExchangeRate } from '../../features/exchangeRates/hooks.ts'
import { AppLayout } from '../components/AppLayout.tsx'
import { http } from './http.ts'

const payload = {
  amount: 101, currency: 'FCFA', method: 'cash',
  reference: 'TEST-A', idempotencyKey: 'deposit-1', transactionPin: '123456',
} as const
const oldAdapter = http.defaults.adapter
let client: QueryClient
let root: Root
let host: HTMLDivElement
const operations = createRef<{
  submit: ReturnType<typeof useCreateCompanyCashDeposit>['mutateAsync']
  setRate: ReturnType<typeof useUpdateExchangeRate>['mutateAsync']
}>()
let posts: string[]

function Operations() {
  const submit = useCreateCompanyCashDeposit().mutateAsync
  const setRate = useUpdateExchangeRate().mutateAsync
  useImperativeHandle(operations, () => ({ submit, setRate }), [submit, setRate])
  return <form><input name="amount" /></form>
}

function switchTo(id: string) {
  useCompaniesStore.getState().setActiveCompanyId(id)
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: () => {} })
  useAuthStore.getState().setAccessToken('test-session')
  switchTo('alpha')
  posts = []
  http.defaults.adapter = async config => {
    if (config.method !== 'get') posts.push(String(config.headers['x-company-id']))
    const data = config.method === 'get' ? [] : {
      company: config.headers['x-company-id'], currency: 'FCFA',
      currentBalance: 101, previousBalance: 0,
    }
    return { config, data: { success: true, data }, headers: {}, status: 200, statusText: 'OK' }
  }
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })
  client.setQueryData(['auth', 'me'], {
    user: { id: 'manager', isVerified: true },
    memberships: ['alpha', 'beta'].map(id => ({
      companyName: id === 'alpha' ? 'Alpha Démo' : 'Bêta Démo',
      membershipId: id, companyId: id, role: 'manager', status: 'active',
    })),
  })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/app/company/cash']}>
        <Routes>
          <Route path="/app" element={<AppLayout />}>
            <Route path="company/cash" element={<Operations />} />
            <Route index element={<p>Accueil</p>} />
          </Route>
          <Route path="/select-company" element={<p>Choix explicite</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
})

afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  onlineManager.setOnline(true)
  host.remove()
  useAuthStore.getState().clearAccessToken()
  useCompaniesStore.getState().clearActiveCompanyId()
  http.defaults.adapter = oldAdapter
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Company-bound operations', () => {
  it('identifies company and role outside the drawer and clears stale fields on switch', async () => {
    const header = host.querySelector('header')!
    expect(header.textContent).toContain('Alpha Démo')
    expect(header.textContent).toContain('Gestionnaire')
    host.querySelector('input')!.value = '101'
    await act(async () => switchTo('beta'))
    expect(header.textContent).toContain('Bêta Démo')
    expect(host.querySelector('input')!.value).toBe('')
  })

  it('never queues an offline PIN or posts on reconnect, and permits a new explicit submission', async () => {
    onlineManager.setOnline(false)
    let attempt!: Promise<unknown>
    await act(async () => {
      attempt = operations.current!.submit(payload).catch(error => error)
    })
    await act(async () => switchTo('beta'))
    await act(async () => { onlineManager.setOnline(true); await attempt })
    expect(posts).toEqual([])
    expect(await attempt).toMatchObject({ errorCode: 'COMPANY_OPERATION_OFFLINE' })
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain('123456')
    await act(async () => switchTo('alpha'))
    await act(async () => { await operations.current!.submit(payload) })
    expect(posts).toEqual(['alpha'])
  })

  it('rejects a change between confirmation and dispatch, including a session change', async () => {
    await act(async () => {
      const attempt = operations.current!.submit(payload)
      switchTo('beta')
      await expect(attempt).rejects.toMatchObject({ errorCode: 'COMPANY_CONTEXT_CHANGED' })
    })
    await act(async () => {
      const attempt = operations.current!.submit(payload)
      useAuthStore.getState().setAccessToken('another-session')
      await expect(attempt).rejects.toMatchObject({ errorCode: 'COMPANY_CONTEXT_CHANGED' })
    })
    expect(posts).toEqual([])
  })

  it('rejects a confirmation after switching away and back before dispatch', async () => {
    await act(async () => {
      const attempt = operations.current!.submit(payload)
      switchTo('beta')
      switchTo('alpha')
      await expect(attempt).rejects.toMatchObject({ errorCode: 'COMPANY_CONTEXT_CHANGED' })
    })
    expect(posts).toEqual([])
  })

  it('refuses to present a deposit response belonging to another company', async () => {
    http.defaults.adapter = async config => ({
      config,
      data: { success: true, data: { company: 'beta', currency: 'FCFA', currentBalance: 101, previousBalance: 0 } },
      headers: {}, status: 201, statusText: 'Created',
    })
    await act(async () => {
      await expect(operations.current!.submit(payload)).rejects.toMatchObject({ errorCode: 'DEPOSIT_COMPANY_MISMATCH' })
    })
  })

  it('keeps the draft on refusal and discards it on an explicit switch', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const input = host.querySelector('input')!
    const select = host.querySelector('aside select') as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '101')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    async function chooseBeta() {
      await act(async () => {
        select.value = 'beta'
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
    }
    await chooseBeta()
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/Alpha Démo.*Bêta Démo/))
    expect(useCompaniesStore.getState().activeCompanyId).toBe('alpha')
    expect(select.value).toBe('alpha')
    expect(input.value).toBe('101')
    await chooseBeta()
    expect(useCompaniesStore.getState().activeCompanyId).toBe('beta')
    expect(input.isConnected).toBe(false)
    expect(posts).toEqual([])
  })

  it('does not send a stale rate update even before the storage event is delivered', async () => {
    localStorage.setItem('akera.activeCompanyId', 'beta')
    await act(async () => {
      await expect(operations.current!.setRate({ rate: 82000 })).rejects.toMatchObject({ errorCode: 'COMPANY_CONTEXT_CHANGED' })
    })
    expect(posts).toEqual([])
  })

  it('requires a fresh company choice after another tab changes company', async () => {
    localStorage.setItem('akera.activeCompanyId', 'beta')
    await act(async () => {
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'akera.activeCompanyId', oldValue: 'alpha', newValue: 'beta', storageArea: localStorage,
      }))
    })
    expect(host.textContent).toContain('Choix explicite')
    expect(host.querySelector('form')).toBeNull()
    expect(posts).toEqual([])
  })

  it('keeps the original company on the HTTP request even if the store changes in the same tick', async () => {
    await act(async () => {
      const request = http.post('/company/cash/deposits', payload)
      switchTo('beta')
      await request
    })
    expect(posts).toEqual(['alpha'])
  })
})
