// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { http } from '../../shared/api/http.ts'
import { AUTH_ME_QUERY_KEY } from '../auth/hooks.ts'
import { useAuthStore } from '../auth/store.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { Recovery } from './Recovery.tsx'
import { MyCompanies } from './MyCompanies.tsx'

const original = http.defaults.adapter
let root: Root
let host: HTMLElement
let client: QueryClient
const company = { name: 'Alpha', code: 'A', status: 'active', id: 'a' }
const person = { role: 'employee', company, id: 'm', status: 'active', version: 3, lastManager: false, lastPayerGroups: [] }
const deadline = '2027-03-02T12:15:00Z'
const file = { companyName: 'Alpha', managerName: 'Nouvelle responsable', id: 'f',
  submittedAt: '2027-02-28T10:00:00Z', deadline, protected: true, status: 'pending' }
let requests: { url: string; payload: Record<string, unknown> }[]
let result: unknown
let failure: boolean

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  useAuthStore.getState().setAccessToken('test')
  useCompaniesStore.getState().clearActiveCompanyId()
  client.setQueryData(AUTH_ME_QUERY_KEY, { user: { id: 'me' }, memberships: [] })
  requests = []
  failure = false
  http.defaults.adapter = async config => {
    let data = config.url === '/auth/me' ? { user: { id: 'me' }, memberships: [] } : result
    if (config.method === 'post') {
      requests.push({ url: config.url!, payload: JSON.parse(config.data) })
      if (failure) throw new Error('transport')
      data = { id: 'f', status: 'pending' }
    }
    return { data: { success: true, data }, status: 200, statusText: '', headers: {}, config }
  }
})
afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  host.remove()
  localStorage.clear()
  sessionStorage.clear()
  http.defaults.adapter = original
  vi.unstubAllGlobals()
})

async function settle() {
  await act(() => new Promise<void>(resolve => window.setTimeout(resolve, 35)))
}
async function show(rows: unknown, admin = false) {
  result = rows
  await act(async () => root.render(<QueryClientProvider client={client}>
    <MemoryRouter>{Array.isArray(rows) ? <MyCompanies userId="me" /> : <Recovery userId="me" admin={admin} />}</MemoryRouter>
  </QueryClientProvider>))
  await settle()
}
async function click(label: string) {
  const target = [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)
  expect(target, label).toBeDefined()
  await act(async () => target!.click())
  await settle()
}

it('lets a suspended person leave without opening a private workspace', async () => {
  await show([{ ...person, status: 'suspended', lastPayerGroups: ['Groupe test'], balance: 119000 }])
  expect(host.textContent).not.toMatch(/Ouvrir|119000/)
  await click('Quitter')
  expect(host.textContent).toContain('Groupe test')
  await click('Annuler')
  expect(requests).toHaveLength(0)
})
it('requires the explicit freeze confirmation using a server deadline', async () => {
  await show([{ ...person, role: 'manager', lastManager: true, deadline }])
  await click('Quitter')
  expect(host.textContent).toMatch(/12:15:00.*Bamako/)
  expect(host.textContent).not.toContain('Confirmer mon départ')
  await click('Quitter et geler les opérations')
  expect(requests).toMatchObject([{ url: '/memberships/mine/m/leave', payload: { confirmFreeze: true, version: 3 } }])
})
it('does not report a lost response as a confirmed departure or repeat the write', async () => {
  failure = true
  await show([person])
  await click('Quitter')
  await click('Confirmer mon départ')
  expect(host.textContent).toContain('Résultat à vérifier')
  await click('Vérifier la situation')
  expect(requests).toHaveLength(1)
  expect(host.textContent).not.toContain('Vous avez quitté')
})
it('requires consent and limits a former manager’s return to employee', async () => {
  await show([{ ...person, status: 'left', role: 'manager' }])
  await click('Demander mon retour')
  await click('Envoyer ma demande')
  expect(requests).toHaveLength(0)
  await act(async () => host.querySelector('input')!.click())
  await click('Envoyer ma demande')
  expect(requests).toMatchObject([{ payload: { role: 'employee', acceptScope: true, version: 3 } }])
})
it('offers cancellation without creating a second return case', async () => {
  await show([{ ...person, status: 'left', returnRequest: { status: 'pending', id: 'old' } }])
  expect(host.textContent).not.toContain('Demander mon retour')
  await click('Annuler ma demande')
  await click('Confirmer l’annulation')
  expect(requests).toMatchObject([{ url: '/memberships/mine/m/cancel-return', payload: { requestId: 'old' } }])
})
it('does not treat a former manager or account as a verified mandate', async () => {
  await show({ requests: [], mandates: [], proposals: [], canReview: false })
  expect(host.textContent).not.toMatch(/Déposer ma demande|Examiner les demandes/)
})
it('shows pending protection without granting a link to the company', async () => {
  await show({ requests: [file] })
  expect(host.textContent).toContain('ne sera pas supprimé')
  expect(host.querySelector('a[href^="/app/"]')).toBeNull()
})
it('hides the decision when the administrator has a personal interest', async () => {
  await show({ requests: [{ ...file, canDecide: false, obstruction: 'Autre administrateur requis.' }] }, true)
  expect(host.textContent).not.toMatch(/Approuver la reprise|Refuser la reprise/)
  expect(host.textContent).toContain('Autre administrateur')
})
it('prevents approval with competing mandates', async () => {
  await show({ requests: [{ ...file, canDecide: true, canApprove: false, conflict: true }] }, true)
  expect(host.textContent).toContain('arbitrage')
  expect(host.textContent).not.toContain('Approuver la reprise')
})
it('asks the proposed manager to accept responsibility explicitly', async () => {
  await show({ requests: [], proposals: [file] })
  await click('Accepter la charge')
  await click('Confirmer')
  expect(requests).toHaveLength(0)
  await act(async () => host.querySelector('input')!.click())
  await click('Confirmer')
  expect(requests).toMatchObject([{ url: '/company-recoveries/accept', payload: { requestId: 'f' } }])
})

it('keeps the ordinary departure notice when a manager remains', async () => {
  await show([{ ...person, role: 'manager' }])
  await click('Quitter')
  expect(host.textContent).toContain('Pour revenir, vous devrez faire une demande à un gestionnaire.')
  expect(host.textContent).not.toMatch(/reprise de l’entreprise|60 jours|geler les opérations/)
  await click('Confirmer mon départ')
  expect(requests).toMatchObject([{ url: '/memberships/mine/m/leave', payload: { confirmFreeze: false } }])
})

it('explains that a last manager can request a return only after company recovery', async () => {
  await show([{ ...person, role: 'manager', lastManager: true, deadline }])
  await click('Quitter')
  const notice = host.textContent
  expect(notice).toContain('Un dirigeant devra d’abord demander la reprise de l’entreprise. Une fois l’entreprise réactivée, vous pourrez demander votre retour au gestionnaire en poste.')
  expect(notice).not.toContain('Pour revenir, vous devrez faire une demande à un gestionnaire.')
  expect(notice).toContain('60 jours')
  expect(notice).toContain('La suppression restera bloquée pendant l’examen.')
  expect(notice).toContain('Échéance estimée le 2 mars 2027 à 12:15:00 (Bamako, UTC)')
  expect(notice).toContain('Quitter et geler les opérations')
  await click('Annuler')
  expect(requests).toHaveLength(0)
})
