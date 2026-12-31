// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppApiError } from '../../shared/api/types'
import { AUTH_ME_QUERY_KEY } from '../auth/hooks'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import ManagerCompanyProfile from './ManagerCompanyProfile'

const { get, patch } = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }))
vi.mock('../../shared/api/http', () => ({ http: { get, patch } }))

const url = '/memberships/company'
const profile = {
  id: 'alpha',
  version: 6,
  name: 'Maison fictive',
  code: 'ALPHA',
  contact: '+00012345678',
  address: '12 rue des essais',
  businessType: 'transfer',
  baseCurrency: 'FCFA',
}
const membership = {
  companyId: profile.id,
  companyName: profile.name,
  membershipId: 'member',
  status: 'active',
  role: 'manager',
  companyBusinessType: 'transfer',
  companyTransferWorkflows: ['correspondent_collection'],
  companyEnabledModules: ['correspondent_collections'],
}
const auth = { user: { id: 'me', isVerified: true }, memberships: [membership] }
const logo = {
  data: { companyId: profile.id, userId: auth.user.id, revision: 0, logo: '' },
  saving: false,
  refreshing: false,
  loading: false,
  refresh: vi.fn(),
  save: vi.fn(),
}

let host: HTMLDivElement, root: Root, client: QueryClient
const dialog = () => host.querySelector('dialog')
const input = () => dialog()!.querySelector('input')!
const button = (label: string) => [...host.querySelectorAll('button')].find(
  (element) => (element.getAttribute('aria-label') || element.textContent?.trim()) === label,
)!
async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(30) })
}
async function show(viewer = auth, access = logo) {
  client.setQueryData(AUTH_ME_QUERY_KEY, viewer)
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <ManagerCompanyProfile companyId={profile.id} logo={access} />
    </QueryClientProvider>,
  ))
  await settle()
}
async function click(label: string) {
  await act(async () => button(label).click())
  await settle()
}
function enter(value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLDialogElement.prototype.showModal ??= vi.fn()
  HTMLDialogElement.prototype.close ??= vi.fn()
  vi.clearAllMocks()
  useAuthStore.getState().setAccessToken('synthetic')
  useCompaniesStore.getState().setActiveCompanyId(profile.id)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  get.mockReset().mockImplementation(async (path: string) => ({
    success: true, data: path === '/auth/me' ? auth : profile,
  }))
  patch.mockReset()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  client.clear()
  useAuthStore.setState({ accessToken: null })
  useCompaniesStore.setState({ activeCompanyId: null })
  sessionStorage.clear()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('présente les données et ne révèle qu’un champ à la fois, sans écriture à l’annulation', async () => {
  await show()
  expect(host.querySelector('h1')?.textContent).toBe(profile.name)
  for (const value of [profile.code, profile.address, profile.contact, 'Transferts', profile.baseCurrency])
    expect(host.textContent).toContain(value)
  for (const [link, key] of [
    ['Modifier le nom de l’entreprise', 'name'],
    ['Modifier le contact', 'contact'],
    ['Modifier l’adresse', 'address'],
  ] as const) {
    expect(host.querySelector('input')).toBeNull()
    await click(link)
    expect(dialog()!.querySelectorAll('input')).toHaveLength(1)
    expect(input().name).toBe(key)
    expect(input().value).toBe(profile[key])
    expect(button('Enregistrer').disabled).toBe(true)
    enter('   ')
    expect(button('Enregistrer').disabled).toBe(true)
    enter('Autre valeur')
    await click('Annuler')
    expect(dialog()).toBeNull()
    expect(host.textContent).toContain(profile[key])
  }
  expect(patch).not.toHaveBeenCalled()
  expect(logo.save).not.toHaveBeenCalled()
})

it('conserve les autres champs dans la commande versionnée et actualise le nom après confirmation', async () => {
  const name = 'Atelier fictif'
  patch.mockResolvedValueOnce({ success: true, data: { ...profile, name, version: 7 } })
  await show()
  await click('Modifier le nom de l’entreprise')
  enter('  ' + name + '  ')
  await click('Enregistrer')
  expect(patch).toHaveBeenCalledTimes(1)
  expect(patch).toHaveBeenCalledWith(url, {
    name, contact: profile.contact, address: profile.address,
    version: profile.version, commandId: expect.any(String),
  })
  expect(get).toHaveBeenCalledWith('/auth/me')
  expect(dialog()).toBeNull()
  expect(host.querySelector('h1')?.textContent).toBe(name)
  expect(logo.save).not.toHaveBeenCalled()
})

it('conserve la saisie en doublon et bloque une nouvelle demande quand la version a changé', async () => {
  patch.mockRejectedValueOnce(new AppApiError({
    statusCode: 409, message: 'privé', errorCode: 'COMPANY_ALREADY_EXISTS', details: { fields: ['contact'] },
  }))
  await show()
  await click('Modifier le contact')
  enter('+00000000000')
  await click('Enregistrer')
  expect(input().value).toBe('+00000000000')
  expect(input().getAttribute('aria-invalid')).toBe('true')
  expect(dialog()!.textContent).toContain('Ce contact est déjà utilisé')
  expect(dialog()!.textContent).not.toContain('privé')
  enter('+00000000001')
  expect(button('Enregistrer').disabled).toBe(false)
  act(() => {
    client.setQueryData(['companySettings', 'alpha', 'profile', 'me', 'member'], { ...profile, version: 7 })
  })
  await settle()
  expect(button('Enregistrer').disabled).toBe(true)
  await click('Vérifier le profil')
  expect(dialog()).toBeNull()
  expect(patch).toHaveBeenCalledTimes(1)
})

it.each(['employee', 'suspended', 'wrong-logo', 'wrong-workflow'])(
  'ne lit aucune donnée du profil hors périmètre (%s)', async (mode) => {
    const member = { ...membership }
    if (mode === 'employee') member.role = 'employee'
    if (mode === 'suspended') member.status = 'suspended'
    if (mode === 'wrong-workflow') member.companyTransferWorkflows = ['remote_agent_payout']
    const access = mode === 'wrong-logo'
      ? { ...logo, data: { ...logo.data, companyId: 'other' } }
      : logo
    await show({ ...auth, memberships: [member] }, access)
    expect(host.textContent).not.toContain(profile.name)
    expect(get).not.toHaveBeenCalled()
    expect(patch).not.toHaveBeenCalled()
  },
)

it.each(['company', 'session', 'refusal', 'foreign-response'])(
  'retire les données et ferme la fenêtre si les droits changent (%s)', async (mode) => {
    await show()
    await click('Modifier l’adresse')
    enter('Adresse modifiée')
    if (mode === 'company') {
      act(() => useCompaniesStore.getState().setActiveCompanyId('beta'))
    } else if (mode === 'session') {
      act(() => useAuthStore.getState().setAccessToken('other-session'))
    } else {
      if (mode === 'refusal') patch.mockRejectedValueOnce(new AppApiError({ statusCode: 403, message: 'privé' }))
      else patch.mockResolvedValueOnce({ success: true, data: { ...profile, id: 'beta', name: 'Privée' } })
      await click('Enregistrer')
    }
    expect(dialog()).toBeNull()
    expect(host.textContent).not.toContain(profile.name)
    expect(host.textContent).not.toContain('Privée')
    expect(host.textContent).not.toContain('privé')
  },
)
