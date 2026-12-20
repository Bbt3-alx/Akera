// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { http } from '../../../shared/api/http.ts'
import { retryRead } from '../../../shared/api/rateLimit.ts'
import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { useAuthStore } from '../../auth/store.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { CompanyInvitationsPage } from './CompanyInvitationsPage.tsx'

const previous = http.defaults.adapter
const employee = {
  reference: 'EM-1111-AAAA-3333-4444', name: 'Awa Démo', role: 'employee', status: 'active',
}
const partner = {
  reference: 'PT-2222-AAAA-3333-4444', name: 'Awa Démo', role: 'partner', status: 'active',
}
const alpha = { id: 'a', name: 'Alpha Démo' }
const beta = { id: 'b', name: 'Bêta Démo' }

function accepted(member = employee, company = alpha) {
  return {
    id: member.reference, member, membershipStatus: member.status, company, role: member.role,
    status: 'accepted', email: member.role + '@example.test', deliveryStatus: 'failed',
    startingBalance: 123456, currency: 'GNF', expiresAt: '2026-11-01T00:00:00.000Z',
  }
}

let root: Root
let host: HTMLDivElement
let client: QueryClient
let calls: string[]
let items: unknown[]
let failure: number | null
let pause: Promise<void> | undefined

function profile(role = 'manager', status = 'active') {
  return {
    user: { id: 'viewer' },
    memberships: [
      { companyId: 'a', membershipId: 'viewer-a', role, status },
      { companyId: 'b', membershipId: 'viewer-b', role: 'manager', status: 'active' },
    ],
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: retryRead, retryDelay: 0, staleTime: Infinity } } })
  useAuthStore.getState().setAccessToken('session')
  useCompaniesStore.getState().setActiveCompanyId('a')
  calls = []
  items = [accepted()]
  failure = null
  pause = undefined
  http.defaults.adapter = async config => {
    calls.push([config.method, config.url, config.headers['x-company-id']].join(' '))
    const data = failure === null
      ? { success: true, data: items }
      : { success: false, code: failure, message: 'Technical failure' }
    await pause
    return { data, status: failure ?? 200, statusText: '', headers: {}, config }
  }
})

afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  host.remove()
  http.defaults.adapter = previous
  onlineManager.setOnline(true)
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

async function settle() {
  await act(() => new Promise<void>(resolve => setTimeout(resolve, 25)))
}

async function show(role?: string, status?: string) {
  client.setQueryData(AUTH_ME_QUERY_KEY, profile(role, status))
  await act(async () => root.render(
    <QueryClientProvider client={client}><CompanyInvitationsPage /></QueryClientProvider>,
  ))
  await settle()
}

function buttons(label: string) {
  return [...host.querySelectorAll('button')].filter(b => b.textContent?.trim() === label)
}

function card() {
  return host.querySelector('section[aria-label="Fiche du membre"]')
}

async function click(label: string, index = 0) {
  const action = buttons(label)[index]
  expect(action, label).toBeDefined()
  await act(async () => action.click())
  await settle()
}

it('disambiguates same-name members by verified reference without financial details or lookups', async () => {
  items = [accepted(), accepted(partner)]
  await show()
  const open = buttons('Voir le membre')
  expect(open).toHaveLength(2)
  expect(open[0].getAttribute('aria-label')).toContain(employee.reference)
  expect(open[1].getAttribute('aria-label')).toContain(partner.reference)
  expect(host.textContent).not.toContain('Solde initial')
  expect(host.textContent).toContain('Échec de l’envoi')
  await click('Voir le membre', 1)
  expect(open[1].getAttribute('aria-expanded')).toBe('true')
  expect(open[1].getAttribute('aria-controls')).toBe(card()?.id)
  expect(card()?.textContent).toContain('Alpha Démo')
  expect(card()?.textContent).toContain(partner.reference)
  expect(card()?.textContent).toContain('Awa Démo')
  expect(card()?.textContent).toContain('Partenaire')
  expect(card()?.textContent).toContain('ses propres transactions')
  expect(card()?.textContent).not.toMatch(/@|solde|123456|EM-/i)
  await click('Fermer la fiche')
  expect(card()).toBeNull()
  expect(open[1].getAttribute('aria-expanded')).toBe('false')
  await click('Voir le membre')
  expect(card()?.textContent).toContain(employee.reference)
  expect(card()?.textContent).toContain('Employé')
  expect(card()?.textContent).toContain('transactions de l’entreprise')
  expect(card()?.textContent).not.toContain(partner.reference)
  expect(calls).toEqual(['get /company-invitations a'])
})

it('keeps acceptance historical, refreshes the open card after suspension and withdraws it if the link disappears', async () => {
  await show()
  await click('Voir le membre')
  items = [accepted({ ...employee, status: 'suspended' })]
  await click('Actualiser')
  expect(host.textContent).toContain('Acceptée')
  expect(card()?.textContent).toContain('Adhésion suspendue')
  expect(card()?.textContent).toContain('Aucun accès')
  expect(card()?.textContent).not.toContain('transactions de l’entreprise')
  expect(buttons('Révoquer')).toHaveLength(0)
  expect(buttons('Suspendre')).toHaveLength(0)
  items = [{ ...accepted(), member: undefined, membershipStatus: undefined }]
  await click('Actualiser')
  expect(card()).toBeNull()
  expect(host.textContent).toContain('Adhésion à vérifier')
  expect(buttons('Voir le membre')).toHaveLength(0)
  expect(calls).toEqual(Array(3).fill('get /company-invitations a'))
})

it('offers only untargeted audit consultation for missing or contradictory links', async () => {
  items = [
    { ...accepted(), id: 'old', member: undefined, membershipStatus: undefined },
    { ...accepted(), id: 'status', membershipStatus: 'suspended' },
    { ...accepted(), id: 'role', member: partner },
    { ...accepted(), id: 'reference', member: { ...employee, reference: '' } },
    { ...accepted(), id: 'other', member: { ...employee, reference: partner.reference } },
  ]
  await show()
  expect(host.textContent?.match(/Adhésion à vérifier/g)).toHaveLength(5)
  expect(host.textContent).not.toMatch(/Awa Démo|Adhésion active|Adhésion suspendue/)
  expect(buttons('Voir le membre')).toHaveLength(0)
  expect(buttons('Révoquer')).toHaveLength(0)
  expect(host.querySelectorAll('a[href="/app/audit-timeline"]')).toHaveLength(5)
  expect(calls).toEqual(['get /company-invitations a'])
})

it('treats a legacy standalone status as a previous observation without a verified card', async () => {
  items = [{ ...accepted(), member: undefined }]
  await show()
  expect(host.textContent).toContain('Adhésion à vérifier')
  expect(host.textContent).toContain('Dernier état reçu')
  expect(buttons('Voir le membre')).toHaveLength(0)
})

it('rejects foreign invitations and never substitutes an address for a missing member name', async () => {
  items = [
    accepted({ ...employee, name: 'legacy@example.test' }),
    { ...accepted(partner, beta), email: 'foreign@example.test' },
  ]
  await show()
  expect(host.textContent).not.toContain('foreign@example.test')
  expect(buttons('Voir le membre')).toHaveLength(1)
  await click('Voir le membre')
  expect(card()?.textContent).toContain('Nom non renseigné')
  expect(card()?.textContent).not.toMatch(/@|Bêta|PT-/)
})

it('never attaches a card to pending, revoked or rejected invitations', async () => {
  items = ['pending', 'revoked', 'rejected'].map(status => ({ ...accepted(partner), status, id: status }))
  await show()
  expect(buttons('Voir le membre')).toHaveLength(0)
  expect(buttons('Révoquer')).toHaveLength(1)
  expect(host.textContent?.match(/Solde initial/g)).toHaveLength(1)
  expect(host.textContent).not.toContain('Awa Démo')
})

it.each([
  ['employee', 'active'], ['partner', 'active'], ['manager', 'suspended'],
])('denies %s with %s membership even when managing another company', async (role, status) => {
  await show(role, status)
  expect(calls).toHaveLength(0)
  expect(host.textContent).toContain('Seuls les gestionnaires')
  expect(buttons('Voir le membre')).toHaveLength(0)
})

it('does not restore one company’s member from a delayed refresh after switching companies', async () => {
  await show()
  await click('Voir le membre')
  let release!: () => void
  pause = new Promise(resolve => { release = resolve })
  await click('Actualiser')
  pause = undefined
  items = [accepted(partner, beta)]
  await act(async () => useCompaniesStore.getState().setActiveCompanyId('b'))
  await settle()
  await act(async () => release())
  await settle()
  expect(card()).toBeNull()
  expect(host.textContent).not.toContain('employee@example.test')
  await click('Voir le membre')
  expect(card()?.textContent).toContain('Bêta Démo')
  expect(card()?.textContent).toContain(partner.reference)
  expect(calls).toEqual(['get /company-invitations a', 'get /company-invitations a', 'get /company-invitations b'])
})

it.each([
  [401, 'session', 2], [403, 'droits', 2], [429, 'Trop de demandes', 2], [0, 'connexion', 3],
] as const)('hides stale data after %s and never repeats a write', async (code, notice, count) => {
  await show()
  await click('Voir le membre')
  failure = code
  await click('Actualiser')
  expect(card()).toBeNull()
  expect(host.textContent).not.toContain('employee@example.test')
  expect(host.textContent).not.toContain('Technical failure')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(notice)
  expect(calls).toEqual(Array(count).fill('get /company-invitations a'))
  if (code === 401 || code === 403) expect(host.querySelector('form')).toBeNull()
  if (code === 429) {
    expect(buttons('Réessayer')[0]?.disabled).toBe(true)
    await click('Réessayer')
    expect(calls).toHaveLength(count)
  }
})

it('does not expose a cached member while a new verification is paused offline', async () => {
  await show()
  await click('Voir le membre')
  onlineManager.setOnline(false)
  await click('Actualiser')
  expect(card()).toBeNull()
  expect(host.textContent).not.toContain('employee@example.test')
  expect(host.textContent).toContain('Hors connexion')
  expect(calls).toEqual(['get /company-invitations a'])
})
