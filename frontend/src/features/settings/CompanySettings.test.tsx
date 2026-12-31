// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Routes, Route, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { http } from '../../shared/api/http.ts'
import { AppApiError } from '../../shared/api/types.ts'
import { AUTH_ME_QUERY_KEY } from '../auth/hooks.ts'
import { useAuthStore } from '../auth/store.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { CompanySettings } from './CompanySettings.tsx'

type Section = 'members' | 'invitations' | 'activity' | 'company'
type Call = { url: string; method: string; data?: Record<string, unknown> }

const alpha = { id: 'alpha', name: 'Entreprise A' }
const employee = {
  name: 'Awa Démo', role: 'employee', status: 'active', id: 'e',
  reference: 'EM-1111-2222-3333-4444', version: 4, lastPayerGroups: ['Équipe Est'],
  groups: [{ name: 'Équipe Est', role: 'agent', permissions: ['remote_payout:pay'] }],
  permissions: [], balance: 119000,
}
const partner = {
  ...employee, id: 'p', reference: 'PT-1111-2222-3333-4444', role: 'partner', groups: [], lastPayerGroups: [],
}
const invitation = {
  company: alpha, email: 'test@example.test', id: 'i', role: 'employee', status: 'pending',
  deliveryStatus: 'failed', expiresAt: '2099-10-21T10:00:00Z',
}
const profile = { ...alpha, code: 'A1', address: '1 rue Démo', contact: '12345', version: 1, baseCurrency: 'FCFA', businessType: 'mixed' }
const original = http.defaults.adapter
const originalScroll = HTMLElement.prototype.scrollIntoView
let host: HTMLElement
let root: Root
let client: QueryClient
let members: unknown[]
let invitations: unknown[]
let calls: Call[]
let command: (request: Call) => unknown
let delay: Promise<void> | undefined

function auth(role = 'manager') {
  return {
    user: { id: 'me' },
    memberships: [{
      companyId: 'alpha', membershipId: 'manager', role, status: 'active', companyName: alpha.name,
      companyEnabledModules: ['transfers', 'gold_trading', 'remote_agent_payout'],
    }],
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  useAuthStore.getState().setAccessToken('test')
  useCompaniesStore.getState().setActiveCompanyId('alpha')
  members = [employee, partner]
  invitations = []
  calls = []
  delay = undefined
  command = () => invitation
  http.defaults.adapter = async config => {
    const { method = '', url = '' } = config
    const call = { method, url, data: config.data ? JSON.parse(config.data) : undefined }
    calls.push(call)
    let value: unknown
    if (method !== 'get') value = await command(call)
    else if (url === '/company-invitations') value = invitations
    else if (url === '/memberships/company') value = profile
    else if (url === '/memberships') {
      value = { companyId: 'alpha', members, groupsWithoutPayer: [] }
      await delay
    } else if (url === '/auth/me') value = auth()
    else if (url === '/audit-logs') value = {
      logs: [{ id: 'l', actor: { name: 'Direction' }, occurredAt: '2026-12-20T10:00:00Z', action: 'MEMBERSHIP_LEAVE',
        actionLabel: 'Départ volontaire', collectionName: 'CompanyMembership', targetCode: employee.reference }],
      pagination: { page: 1, pages: 1, total: 1, limit: 15 },
    }
    if (value instanceof AppApiError) {
      const { statusCode, errorCode, message, details } = value
      return { data: { success: false, code: statusCode, errorCode, message, details }, status: statusCode, statusText: '', headers: {}, config }
    }
    return { data: { success: true, data: value }, status: 200, statusText: '', headers: {}, config }
  }
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  client.clear()
  http.defaults.adapter = original
  sessionStorage.clear()
  localStorage.clear()
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: originalScroll, configurable: true })
  vi.unstubAllGlobals()
})

async function settle() {
  await act(() => new Promise<void>(resolve => window.setTimeout(resolve, 28)))
}
async function show(section: Section = 'members', role = 'manager') {
  client.setQueryData(AUTH_ME_QUERY_KEY, auth(role))
  await act(async () => root.render(
    <QueryClientProvider client={client}><MemoryRouter initialEntries={['/settings/' + section]}>
      <CompanySettings companyId="alpha" section={section} />
    </MemoryRouter></QueryClientProvider>,
  ))
  await settle()
}
function button(label: string) {
  const found = [...document.querySelectorAll('button')].find(b =>
    b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  )
  expect(found, label).toBeDefined()
  return found!
}
async function click(label: string) {
  const target = button(label)
  await act(async () => target.click())
  await settle()
}
function enter(name: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(`[name="${name}"]`)!
  const proto = Object.getPrototypeOf(input)
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
}
const dialog = () => document.querySelector('dialog')!
const writes = () => calls.filter(c => c.method !== 'get')
const row = (member = employee) => 'Voir le membre · ' + member.name + ' · ' + member.reference

it('opens an editable invitation before the directory has responded and cancels locally', async () => {
  let finish!: () => void
  delay = new Promise(resolve => { finish = resolve })
  await show()
  await click('Inviter un membre')
  expect(dialog().textContent).toContain(alpha.name)
  await act(async () => enter('email', invitation.email))
  expect(dialog().querySelector('input')?.value).toBe(invitation.email)
  await click('Annuler')
  expect(dialog()).toBeNull()
  expect(calls.map(c => c.url)).toEqual(['/memberships'])
  finish()
  await settle()
})

it('targets a verified directory entry among namesakes, with no balance or extra reads', async () => {
  await show()
  await click(row(partner))
  expect(dialog().textContent).toContain(partner.reference)
  expect(dialog().textContent).not.toContain(employee.reference)
  expect(dialog().textContent).not.toContain('119')
  expect(calls.map(c => c.url)).toEqual(['/memberships'])
})

it('warns about the last payer and keeps cancellation free of writes', async () => {
  await show()
  await click(row())
  await click('Suspendre')
  expect(dialog().textContent).toContain('Équipe Est')
  expect(dialog().textContent).toMatch(/dernier payeur/i)
  expect(button('Confirmer la suspension').disabled).toBe(true)
  await click('Annuler')
  expect(dialog().textContent).toContain('Fiche du membre')
  expect(writes()).toHaveLength(0)
})

it('requires a reason and submits the version, group warning and immutable identifier exactly once', async () => {
  await show()
  await click(row())
  await click('Suspendre')
  await act(async () => enter('reason', 'Changement de mission'))
  const submit = button('Confirmer la suspension')
  command = call => {
    members = [{ ...employee, status: 'suspended', version: 5 }, partner]
    return { id: employee.id, status: 'suspended', version: 5, commandId: call.data?.commandId }
  }
  await act(async () => { submit.click(); submit.click() })
  await settle()
  expect(writes()).toEqual([{ method: 'post', url: '/memberships/e/suspend', data: {
    version: 4, reason: 'Changement de mission', commandId: expect.any(String), lastPayerGroups: ['Équipe Est'],
  } }])
})

it('renders the active company profile and gold notice without preloading other tabs', async () => {
  await show('company')
  expect(host.textContent).toContain('1 rue Démo')
  expect(host.textContent).toContain('négoce d’or est indisponible')
  expect(calls.map(c => c.url)).toEqual(['/memberships/company'])
})

async function inviteMember() {
  await click('Inviter un membre')
  await act(async () => enter('email', invitation.email))
}

it('preserves search, selected role, page and focus after cancel and only changes tabs on request', async () => {
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(cb, 0))
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true })
  members = [partner, ...Array.from({ length: 17 }, (_, i) => ({
    ...employee, name: 'Démo ' + i, id: 'demo-' + i, reference: 'rep-' + i,
  }))]
  await show()
  await act(async () => { enter('search', 'demo'); enter('filterRole', 'employee') })
  await click('Suivante')
  expect(host.textContent).toContain('rep-16')
  const trigger = button('Inviter un membre')
  trigger.focus()
  await inviteMember()
  await click('Annuler')
  expect(document.activeElement).toBe(trigger)
  await inviteMember()
  await click('Envoyer l’invitation')
  expect(host.textContent).toContain('Invitation créée. Échec de l’envoi.')
  expect(host.querySelector('a[href="/settings/invitations"]')?.textContent).toBe('Voir les invitations')
  expect(host.querySelector('h1')?.textContent).toBe('Membres')
  expect(host.textContent).toContain('rep-16')
  expect(host.querySelector<HTMLInputElement>('[name=search]')?.value).toBe('demo')
  expect(host.querySelector<HTMLSelectElement>('[name=filterRole]')?.value).toBe('employee')
  expect(calls.map(call => call.url)).toEqual(['/memberships', '/company-invitations'])
})

it('disables repeat creation, waits for a real response and sends partner fields only when relevant', async () => {
  await show()
  await inviteMember()
  await act(async () => enter('role', 'partner'))
  await act(async () => { enter('currency', 'GNF'); enter('startingBalance', '2000') })
  let finish!: (value: unknown) => void
  command = () => new Promise(resolve => { finish = resolve })
  const submit = button('Envoyer l’invitation')
  await act(async () => { submit.click(); submit.click() })
  await settle()
  expect(writes()).toHaveLength(1)
  expect(writes()[0].data).toEqual({
    commandId: expect.any(String), role: 'partner', email: invitation.email, currency: 'GNF', startingBalance: 2000,
  })
  expect(button('Envoi…').disabled).toBe(true)
  expect(host.textContent).not.toContain('Invitation créée')
  finish({ ...invitation, role: 'partner' })
  await settle()
  expect(host.textContent).toContain('Invitation créée')
  expect(dialog()).toBeNull()
})

it('retains an email and targets the invitation conflict without exposing server internals', async () => {
  await show()
  await inviteMember()
  command = () => new AppApiError({ statusCode: 409, errorCode: 'INVITATION_ALREADY_PENDING', message: 'Internal failure' })
  await click('Envoyer l’invitation')
  expect(dialog().querySelector('input')?.value).toBe(invitation.email)
  expect(dialog().querySelector('input')?.getAttribute('aria-invalid')).toBe('true')
  expect(dialog().textContent).toContain('déjà en attente')
  expect(dialog().textContent).not.toContain('Internal failure')
  expect(writes()).toHaveLength(1)
})

it('retains a server 429 across closing and reopening a form without automatic resubmission', async () => {
  await show()
  await inviteMember()
  command = () => { throw { response: { status: 429, headers: { 'retry-after': '6' } } } }
  await click('Envoyer l’invitation')
  expect(dialog().querySelector('[role=timer]')?.textContent).toMatch(/dans [56] s/)
  expect(button('Envoyer l’invitation').disabled).toBe(true)
  await click('Annuler')
  await inviteMember()
  expect(button('Envoyer l’invitation').disabled).toBe(true)
  expect(writes()).toHaveLength(1)
})

it('reconciles an uncertain invitation using its exact command reference instead of its email', async () => {
  await show()
  await inviteMember()
  command = () => { throw new Error('Network Error') }
  await click('Envoyer l’invitation')
  const commandId = writes()[0].data?.commandId
  expect(host.textContent).not.toContain('Invitation créée')
  invitations = [{ ...invitation, commandId: 'another' }]
  await click('Vérifier l’invitation')
  expect(host.textContent).not.toContain('Invitation créée')
  invitations = [{ ...invitation, commandId }]
  await click('Vérifier l’invitation')
  expect(host.textContent).toContain('Invitation créée')
  expect(writes()).toHaveLength(1)
})

it('does not automatically repeat an uncertain invitation and reuses its key after explicit verification', async () => {
  await show()
  await inviteMember()
  command = () => { throw new Error('Timeout') }
  await click('Envoyer l’invitation')
  await click('Vérifier l’invitation')
  expect(writes()).toHaveLength(1)
  command = () => invitation
  await click('Reprendre la demande')
  await click('Envoyer l’invitation')
  expect(writes()).toHaveLength(2)
  expect(writes()[0].data).toEqual(writes()[1].data)
})

it('requires a fresh role review and a reason for reactivation', async () => {
  members = [{ ...employee, status: 'suspended', groups: [] }]
  await show()
  await click('Suspendus')
  await click(row())
  await click('Réactiver')
  await act(async () => enter('reason', 'Retour sur site'))
  expect(button('Confirmer la réactivation').disabled).toBe(true)
  await act(async () => dialog().querySelector<HTMLInputElement>('[type=checkbox]')!.click())
  command = call => ({ id: employee.id, commandId: call.data?.commandId, version: 5, status: 'active' })
  await click('Confirmer la réactivation')
  expect(writes()[0]).toEqual({ method: 'post', url: '/memberships/e/reactivate',
    data: { reason: 'Retour sur site', commandId: expect.any(String), version: 4, acceptScope: true } })
})

it('never offers suspension of the viewer or another manager', async () => {
  const manager = { ...employee, id: 'other', role: 'manager' }
  members = [{ ...employee, id: 'manager' }, manager]
  await show()
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('.ak-member-row')]
  for (const item of buttons) {
    await act(async () => item.click())
    await settle()
    expect(dialog().textContent).not.toContain('Suspendre')
    await click('Fermer')
  }
  expect(writes()).toHaveLength(0)
})

it('cannot reactivate a departed member and accepts only the role of the submitted request', async () => {
  members = [{ ...employee, role: 'manager', status: 'left', groups: [],
    returnRequest: { id: 'r', role: 'employee', status: 'pending' } }]
  await show()
  await click('Voir les demandes')
  await click(row())
  expect(dialog().textContent).not.toContain('Réactiver')
  await click('Accepter le retour')
  expect(button('Confirmer le retour').disabled).toBe(true)
  await act(async () => dialog().querySelector<HTMLInputElement>('[type=checkbox]')!.click())
  command = call => ({ id: employee.id, status: 'active', version: 5, commandId: call.data?.commandId })
  await click('Confirmer le retour')
  expect(writes()[0]).toEqual({ method: 'post', url: '/memberships/e/approve-return', data: {
    requestId: 'r', role: 'employee', version: 4, commandId: expect.any(String), acceptScope: true,
  } })
})

it('recovers a stale version with an explicit read only', async () => {
  await show()
  await click(row())
  await click('Suspendre')
  await act(async () => enter('reason', 'Résiliation'))
  command = () => new AppApiError({ statusCode: 409, errorCode: 'ACCESS_CHANGED', message: 'changed' })
  await click('Confirmer la suspension')
  expect(button('Confirmer la suspension').disabled).toBe(true)
  expect(host.textContent).not.toContain('Adhésion suspendue.')
  await click('Vérifier la liste')
  expect(writes()).toHaveLength(1)
  expect(calls.filter(c => c.method === 'get')).toHaveLength(2)
})

it('never resolves an ambiguous accepted invitation by email and excludes foreign rows', async () => {
  invitations = [{ ...invitation, status: 'accepted' },
    { ...invitation, email: 'foreign@example.test', company: { id: 'other' } }]
  await show('invitations')
  expect(host.textContent).toContain('Adhésion à vérifier')
  expect(host.textContent).not.toContain('foreign@')
  expect(host.textContent).not.toContain('Voir le membre')
  expect(calls.map(call => call.url)).toEqual(['/company-invitations'])
})

it('rechecks even the linked member before disclosure and keeps historical acceptance distinct from departure', async () => {
  const current = { ...employee, status: 'left' }
  invitations = [{ ...invitation, status: 'accepted', membershipStatus: 'left', member: current }]
  members = [partner, current]
  await show('invitations')
  expect(host.textContent).toContain('Acceptée')
  expect(host.textContent).toContain('Départ enregistré')
  expect(host.textContent).toContain('Échec de l’envoi')
  await click('Voir le membre')
  expect(dialog().textContent).toContain(employee.reference)
  expect(dialog().textContent).not.toContain('119')
  expect(dialog().textContent).not.toContain('Réactiver')
})

it('cancels a pending invitation only after an explicit decision', async () => {
  invitations = [invitation]
  await show('invitations')
  await click('Révoquer')
  await click('Annuler')
  expect(writes()).toHaveLength(0)
  await click('Révoquer')
  await click('Confirmer la révocation')
  expect(writes()[0].url).toBe('/company-invitations/i/revoke')
})

it('keeps edited profile fields and displays both name and contact conflicts', async () => {
  await show('company')
  await click('Modifier')
  await act(async () => { enter('name', 'Autre nom'); enter('contact', '88888') })
  command = () => new AppApiError({ statusCode: 409, errorCode: 'COMPANY_ALREADY_EXISTS',
    details: { fields: ['name', 'contact'] }, message: 'Conflict' })
  await click('Enregistrer les modifications')
  expect(dialog().textContent).toContain('Ce nom est déjà utilisé')
  expect(dialog().textContent).toContain('Ce contact est déjà utilisé')
  expect(dialog().querySelector<HTMLInputElement>('[name=name]')?.value).toBe('Autre nom')
  expect(dialog().querySelector<HTMLInputElement>('[name=contact]')?.value).toBe('88888')
})

it('reuses the audit feed and distinguishes a voluntary departure', async () => {
  await show('activity')
  expect(host.querySelector('article')?.textContent).toContain('Départ volontaire')
  expect(host.querySelector('article')?.textContent).toContain(employee.reference)
  expect(calls.map(call => call.url)).toEqual(['/audit-logs'])
})

it.each(['employee', 'partner'])('does not fetch a private directory for a %s', async role => {
  await show('members', role)
  expect(calls).toHaveLength(0)
  expect(host.textContent).not.toContain(employee.reference)
})

it('drops an open panel as soon as the selected company changes', async () => {
  await show()
  await click(row())
  expect(dialog().textContent).toContain(employee.reference)
  await act(async () => useCompaniesStore.getState().setActiveCompanyId('other'))
  expect(dialog()).toBeNull()
  expect(host.textContent).not.toContain(employee.reference)
})

it('never exposes a late directory from a previous company after navigation', async () => {
  let release!: () => void
  delay = new Promise(resolve => { release = resolve })
  await show()
  expect(calls).toHaveLength(1)
  await inviteMember()
  expect(dialog().textContent).toContain(alpha.name)
  await act(async () => useCompaniesStore.getState().setActiveCompanyId('beta'))
  expect(dialog()).toBeNull()
  await act(async () => {
    client.setQueryData(AUTH_ME_QUERY_KEY, {
      user: { id: 'me' }, memberships: [{ companyId: 'beta', companyName: 'Entreprise B',
        membershipId: 'other', role: 'manager', status: 'active' }],
    })
    delay = undefined
    http.defaults.adapter = async config => ({
      data: { success: true, data: { companyId: 'beta', members: [], groupsWithoutPayer: [] } },
      status: 200, statusText: '', headers: {}, config,
    })
    root.render(<QueryClientProvider client={client}><MemoryRouter>
      <CompanySettings section="members" companyId="beta" />
    </MemoryRouter></QueryClientProvider>)
  })
  await settle()
  expect(host.textContent).toContain('Aucun membre')
  release()
  await settle()
  expect(host.textContent).not.toContain(employee.reference)
  expect(host.textContent).not.toContain(alpha.name)
  expect(host.textContent).toContain('Aucun membre')
  await click('Inviter un membre')
  expect(dialog().textContent).toContain('Entreprise B')
  expect(dialog().querySelector('input')?.value).toBe('')
  expect(writes()).toHaveLength(0)
})

function History() {
  const navigate = useNavigate()
  return <>
    <button type="button" onClick={() => navigate(-1)}>Précédent navigateur</button>
    <Routes>
      <Route path="/settings/members" element={<CompanySettings section="members" companyId="alpha" />} />
      <Route path="/settings/invitations" element={<CompanySettings section="invitations" companyId="alpha" />} />
    </Routes>
  </>
}

it('closes a sheet on browser back and restores directory filters after the optional invitations link', async () => {
  client.setQueryData(AUTH_ME_QUERY_KEY, auth())
  await act(async () => root.render(
    <QueryClientProvider client={client}><MemoryRouter initialEntries={['/settings/members']}>
      <History />
    </MemoryRouter></QueryClientProvider>,
  ))
  await settle()
  await act(async () => { enter('search', 'démo'); enter('filterRole', 'partner') })
  await click(row(partner))
  await click('Précédent navigateur')
  expect(dialog()).toBeNull()
  await inviteMember()
  await click('Envoyer l’invitation')
  await act(async () => host.querySelector<HTMLAnchorElement>('a[href="/settings/invitations"]')!.click())
  await settle()
  expect(host.querySelector('h1')?.textContent).toBe('Invitations')
  await click('Précédent navigateur')
  expect(host.querySelector('h1')?.textContent).toBe('Membres')
  expect(host.querySelector<HTMLInputElement>('[name=search]')?.value).toBe('démo')
  expect(host.querySelector<HTMLSelectElement>('[name=filterRole]')?.value).toBe('partner')
  expect(host.textContent).toContain(partner.reference)
  expect(host.textContent).not.toContain(employee.reference)
})

it('stops the confirmation when the last payer warning changed while reviewing a member', async () => {
  await show()
  await click(row())
  await click('Suspendre')
  await act(async () => enter('reason', 'Changement de poste'))
  expect(button('Confirmer la suspension').disabled).toBe(false)
  await act(async () => {
    client.setQueryData(['companySettings', 'alpha', 'members', 'me', 'manager'], {
      companyId: 'alpha', groupsWithoutPayer: [], members: [{ ...employee, lastPayerGroups: ['Équipe Sud'] }],
    })
  })
  await settle()
  expect(button('Confirmer la suspension').disabled).toBe(true)
  expect(dialog().textContent).toContain('adhésion a changé')
  expect(writes()).toHaveLength(0)
})
