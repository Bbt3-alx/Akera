// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Providers } from '../../app/providers.tsx'
import { queryClient } from '../../shared/api/queryClient.ts'
import { http } from '../../shared/api/http.ts'
import { AppLayout } from '../../shared/components/AppLayout.tsx'
import { ProtectedRoute } from '../../shared/components/ProtectedRoute.tsx'
import { slotFor } from '../../shared/financial/intentStore.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { exchangeRateKeys } from '../exchangeRates/hooks.ts'
import { CreateTransactionPage } from '../transactions/pages/CreateTransactionPage.tsx'
import { LoginPage } from './pages/LoginPage.tsx'
import { AUTH_ME_QUERY_KEY } from './hooks.ts'
import { useAuthStore } from './store.ts'

const adapter = http.defaults.adapter
const user = 'operator'
const company = 'Alpha'
const marker = slotFor({ user, company, kind: 'transaction' })
const now = () => Math.floor(Date.now() / 1000)
const jwt = (exp: number, id = '12345678901234567890') =>
  'test.' + btoa(JSON.stringify({ exp, jti: id })).replace(/=+$/, '') + '.fake'
const current = () => useAuthStore.getState().accessToken
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)
let host: HTMLElement
let root: Root
let calls: string[]
let offline: boolean
let errorCode: string
let wait: Promise<void> | undefined

function signIn(actor = user, workspace = company, token = jwt(now() + 900), membership = 'primary') {
  useAuthStore.getState().setAccessToken(token)
  useCompaniesStore.getState().setActiveCompanyId(workspace)
  queryClient.setQueryData(AUTH_ME_QUERY_KEY, {
    user: { id: actor, isVerified: true },
    memberships: [{ membershipId: membership, companyId: workspace, companyName: workspace, role: 'partner', status: 'active' }],
  })
  queryClient.setQueryData(['myInvitations'], [])
  queryClient.setQueryData(exchangeRateKeys.current(workspace), {
    company: workspace, rate: 82000, from: 'FCFA', to: 'GNF', partnerCurrency: 'FCFA', updatedAt: '2026-12-18',
  })
}
async function render() {
  await act(() => root.render(
    <Providers>
      <MemoryRouter initialEntries={['/app/transactions/new']}>
        <Routes>
          <Route path="/app" element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
            <Route path="transactions/new" element={<CreateTransactionPage />} />
          </Route>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/select-company" element={<p>Sélection</p>} />
        </Routes>
      </MemoryRouter>
    </Providers>,
  ))
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: () => {} })
  calls = []
  offline = false
  errorCode = ''
  wait = undefined
  localStorage.clear()
  sessionStorage.clear()
  signIn()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  http.defaults.adapter = async config => {
    calls.push(config.method?.toUpperCase() + ' ' + config.url)
    if (offline) throw Error('Offline')
    if (wait) await wait
    const data = errorCode
      ? { success: false, code: errorCode === 'DENIED' ? 403 : 401, message: 'Erreur', errorCode }
      : { success: true, data: { invitations: [] } }
    return { config, status: 200, statusText: 'OK', headers: {}, data }
  }
  await render()
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  http.defaults.adapter = adapter
  queryClient.clear()
  useAuthStore.getState().clearAccessToken()
  useCompaniesStore.getState().clearActiveCompanyId()
  localStorage.clear()
  sessionStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function legacyTab() {
  const { webcrypto } = await vi.importActual<{ webcrypto: Crypto }>('node:crypto')
  vi.stubGlobal('crypto', webcrypto)
  const exp = now() + 600
  const token = 'test.' + btoa(JSON.stringify({ sub: 'operator', exp })).replace(/=+$/, '') + '.old'
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  const key = 'akera.closedSession.' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  const open = () => {
    useAuthStore.getState().setAccessToken(token, false)
    useCompaniesStore.getState().setActiveCompanyId(company)
  }
  return { key, deadline: String(exp * 1000), open }
}

it('broadcasts a legacy tab logout using only a digest and expiry even offline', async () => {
  const independent = current()
  const { key, deadline, open } = await legacyTab()
  const before = { ...localStorage }
  await act(open)
  await act(() => vi.waitFor(() => expect(button('Se déconnecter')).toBeDefined()))
  offline = true
  await act(() => button('Se déconnecter')!.click())
  expect(current()).toBeNull()
  expect(localStorage.getItem('akera.accessToken')).toBe(independent)
  expect({ ...localStorage }).toEqual({ ...before, [key]: deadline })
})

it('locks a copied legacy tab when its peer closes without affecting an independent session', async () => {
  const independent = current()
  const { key, deadline, open } = await legacyTab()
  await act(open)
  await act(() => vi.waitFor(() => expect(button('Se déconnecter')).toBeDefined()))
  localStorage.setItem(key, deadline)
  await act(() => { window.dispatchEvent(new StorageEvent('storage', { key })) })
  expect(current()).toBeNull()
  expect(localStorage.getItem('akera.accessToken')).toBe(independent)
  expect(queryClient.getQueryData(AUTH_ME_QUERY_KEY)).toBeUndefined()
})

it('checks the legacy tab marker on startup before exposing any protected screen or request', async () => {
  const { key, deadline, open } = await legacyTab()
  await act(() => root.unmount())
  open()
  localStorage.setItem(key, deadline)
  calls = []
  root = createRoot(host)
  await render()
  expect(host.textContent).not.toContain('Nouvelle transaction')
  await act(() => vi.waitFor(() => expect(current()).toBeNull()))
  expect(calls).toEqual([])
})

it('does not lock a new login on completion of an old legacy check', async () => {
  const { key, deadline, open } = await legacyTab()
  const fresh = jwt(now() + 900, '11111111111111111111')
  localStorage.setItem(key, deadline)
  await act(() => {
    open()
    useAuthStore.getState().setAccessToken(fresh, false)
    useCompaniesStore.getState().setActiveCompanyId(company)
  })
  await act(async () => { await crypto.subtle.digest('SHA-256', new Uint8Array()) })
  expect(current()).toBe(fresh)
  expect(sessionStorage.getItem('akera.accessToken')).toBe(fresh)
})

async function expired() {
  errorCode = 'TOKEN_EXPIRED'
  await act(async () => {
    await Promise.allSettled([http.get('/transactions'), http.get('/transactions')])
  })
  errorCode = ''
}
async function fillDraft() {
  await act(() => {
    for (const [name, value] of Object.entries({ inputAmount: '82000', beneficiaryName: 'TEST PRIVATE', description: 'PRIVATE NOTE' })) {
      const input = host.querySelector('[name="' + name + '"]')!
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const currency = host.querySelector<HTMLSelectElement>('[name=inputCurrency]')!
    currency.value = 'GNF'
    currency.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
async function remount(actor = user, workspace = company, member = 'primary') {
  await act(() => root.unmount())
  queryClient.clear()
  signIn(actor, workspace, jwt(now() + 900, '34567890123456789012'), member)
  root = createRoot(host)
  await render()
}

it('locks immediately and revokes the current session without dropping financial markers', async () => {
  localStorage.setItem(marker, 'unknown')
  await act(() => button('Se déconnecter')!.click())
  expect(current()).toBeNull()
  expect(calls.filter(u => u === 'POST /auth/logout')).toHaveLength(1)
  expect(localStorage.getItem(marker)).toBe('unknown')
  expect(queryClient.getQueryData(AUTH_ME_QUERY_KEY)).toBeUndefined()
})

it('locks locally even when logout cannot be confirmed by the server', async () => {
  offline = true
  await act(() => button('Se déconnecter')!.click())
  expect(current()).toBeNull()
  expect(host.textContent).toContain('déconnexion du serveur reste à confirmer')
})

it.each(['storage', 'focus', 'pageshow', 'visibilitychange'])('locks the old tab on %s without erasing the replacement session', async event => {
  localStorage.setItem('akera.accessToken', 'new-session')
  await act(() => {
    if (event === 'visibilitychange') document.dispatchEvent(new Event(event))
    else window.dispatchEvent(event === 'storage' ? new StorageEvent(event, { key: 'akera.accessToken' }) : new Event(event))
  })
  expect(current()).toBeNull()
  expect(host.textContent).toContain('Se connecter')
  expect(host.textContent).not.toContain('Nouvelle transaction')
  expect(localStorage.getItem('akera.accessToken')).toBe('new-session')
  expect(queryClient.getQueryData(AUTH_ME_QUERY_KEY)).toBeUndefined()
})

it('rejects a request before transport if another tab already logged out', async () => {
  localStorage.removeItem('akera.accessToken')
  await act(async () => { await expect(http.get('/transactions')).rejects.toBeDefined() })
  expect(calls).not.toContain('GET /transactions')
  expect(current()).toBeNull()
})

it('ignores unrelated session changes in a tab with independent credentials', async () => {
  const token = jwt(now() + 60, '09876543210987654321')
  await act(() => {
    useAuthStore.getState().setAccessToken(token, false)
    useCompaniesStore.getState().setActiveCompanyId(company)
    localStorage.setItem('akera.accessToken', 'other-session')
    window.dispatchEvent(new StorageEvent('storage', { key: 'akera.accessToken' }))
  })
  expect(current()).toBe(token)
  await act(() => button('Se déconnecter')!.click())
  expect(localStorage.getItem('akera.accessToken')).toBe('other-session')
})

it('observes JWT expiration while the page is idle, without sending a transaction', async () => {
  vi.useFakeTimers()
  await act(() => useAuthStore.getState().setAccessToken(jwt(now() + 2, '56789012345678901234')))
  await act(() => vi.advanceTimersByTimeAsync(2500))
  expect(current()).toBeNull()
  expect(host.textContent).toContain('Votre session a expiré')
  expect(calls).not.toContain('POST /transactions')
})

it('coalesces simultaneous expirations and preserves an uncertain operation', async () => {
  localStorage.setItem(marker, 'unknown')
  await expired()
  expect(current()).toBeNull()
  expect(host.textContent?.match(/Votre session a expiré/g)).toHaveLength(1)
  expect(localStorage.getItem(marker)).toBe('unknown')
  expect(queryClient.getQueryData(AUTH_ME_QUERY_KEY)).toBeUndefined()
})

it.each(['INVALID_TRANSACTION_PIN', 'TRANSACTION_PIN_REQUIRED', 'INVALID_PASSWORD', 'DENIED'])('keeps %s local to the operation', async code => {
  const previous = current()
  errorCode = code
  await act(async () => { await expect(http.get('/transactions')).rejects.toMatchObject({ errorCode: code }) })
  expect(current()).toBe(previous)
  expect(host.textContent).toContain('Nouvelle transaction')
})

it.each(['TOKEN_EXPIRED', ''])('discards a late old response (%s) even after a new login', async code => {
  let release!: () => void
  wait = new Promise(resolve => { release = resolve })
  errorCode = code
  const response = http.get('/transaction')
  await act(async () => {
    useAuthStore.getState().setAccessToken('new-session')
    release()
    await expect(response).rejects.toMatchObject({ errorCode: 'SESSION_CHANGED' })
  })
  expect(current()).toBe('new-session')
})

it('restores only amount and currency on explicit confirmation after expiry during review', async () => {
  await fillDraft()
  await act(() => button('Créer une transaction')!.click())
  expect(host.textContent).toContain('Confirmer le débit')
  await expired()
  expect(host.textContent).not.toContain('TEST PRIVATE')
  expect(JSON.stringify([localStorage, sessionStorage])).not.toMatch(/82000|TEST PRIVATE|PRIVATE NOTE/)
  await remount()
  expect(host.querySelector<HTMLInputElement>('[name=inputAmount]')?.value).toBe('')
  expect(host.textContent).not.toContain('Confirmer le débit')
  await act(() => button('Reprendre la saisie')!.click())
  expect(host.querySelector<HTMLInputElement>('[name=inputAmount]')?.value).toBe('82000')
  expect(host.querySelector<HTMLSelectElement>('[name=inputCurrency]')?.value).toBe('GNF')
  expect(host.querySelector<HTMLInputElement>('[name=beneficiaryName]')?.value).toBe('')
  expect(host.querySelector<HTMLTextAreaElement>('[name=description]')?.value).toBe('')
  expect(calls.filter(c => c.endsWith(' /transactions'))).toEqual(['GET /transactions', 'GET /transactions'])
})

it.each([['other', company, 'primary'], [user, 'Beta', 'secondary'], [user, company, 'renewed']])(
  'does not restore a draft for %s / %s / %s', async (actor, workspace, membership) => {
    await fillDraft()
    await expired()
    await remount(actor, workspace, membership)
    expect(button('Reprendre la saisie')).toBeUndefined()
    expect(host.textContent).not.toContain('TEST PRIVATE')
  },
)
