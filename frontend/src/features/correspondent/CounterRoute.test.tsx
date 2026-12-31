// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppLayout } from '../../shared/components/AppLayout'
import { useCompaniesStore } from '../companies/store'
import type { AuthUser, Membership } from '../auth/types'

const me = vi.hoisted(() => vi.fn())
vi.mock('../auth/hooks', () => ({ useMe: me }))
vi.mock('../auth/api', () => ({ logout: vi.fn() }))
vi.mock('../companies/hooks', () => ({ clearCompanyQueries: vi.fn() }))
vi.mock('../companies/components/CompanySwitcher', () => ({ CompanySwitcher: () => null }))
vi.mock('../invitations/hooks', () => ({ useMyInvitations: () => ({}) }))
vi.mock('../transactions/sessionDraft', () => ({ useSessionDraft: () => null }))
vi.mock('../manager/Workspace', () => ({ default: () => <div data-workspace="manager" /> }))
vi.mock('./Workspace', () => ({
  default: ({ companyId, user }: { companyId: string; user: AuthUser }) => (
    <div data-workspace="counter">
      {user.id}/{companyId}
    </div>
  ),
}))

let root: Root, host: HTMLDivElement, client: QueryClient
const company: NonNullable<Membership['company']> = {
  id: 'kalo',
  name: 'Kalo',
  businessType: 'transfer',
  transferWorkflows: ['correspondent_collection'],
  enabledModules: ['correspondent_collections'],
  correspondentWorkspace: true,
}
const member: Membership = {
  membershipId: 'm1',
  companyId: company.id,
  companyName: company.name,
  company,
  companyBusinessType: company.businessType,
  companyTransferWorkflows: company.transferWorkflows,
  companyEnabledModules: company.enabledModules,
  role: 'partner',
  status: 'active',
  permissions: [],
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLDialogElement.prototype.close ??= vi.fn()
  useCompaniesStore.getState().setActiveCompanyId(company.id)
  client = new QueryClient()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useCompaniesStore.getState().clearActiveCompanyId()
  client.clear()
  vi.unstubAllGlobals()
})

async function open(membership: Membership, path = '/app/dashboard?espace=correspondant') {
  me.mockReturnValue({ data: { user: { id: 'moussa' }, memberships: [membership] } })
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <AppLayout />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
}

it('ouvre le registre du correspondant actif avec son compte et son entreprise', async () => {
  await open(member, '/app/dashboard')
  expect(host.querySelector('[data-workspace=counter]')?.textContent).toBe('moussa/kalo')
  expect(host.querySelector('[data-workspace=manager]')).toBeNull()
})

it('préserve la destination du gestionnaire', async () => {
  await open({ ...member, role: 'manager' })
  expect(host.querySelector('[data-workspace=manager]')).not.toBeNull()
  expect(host.querySelector('[data-workspace=counter]')).toBeNull()
})

const excluded: [string, Membership, string?][] = [
  ['employé', { ...member, role: 'employee' }],
  ['adhésion suspendue', { ...member, status: 'suspended' }],
  ['invitation en attente', { ...member, status: 'invited' }],
  ['autre entreprise', { ...member, companyId: 'autre' }],
  ['entreprise incohérente', { ...member, company: { ...company, id: 'autre' } }],
  ['registre fermé', { ...member, company: { ...company, correspondentWorkspace: false } }],
  ['entreprise absente', { ...member, company: null }],
  ['aucun module', { ...member, company: { ...company, enabledModules: [] } }],
  ['module désactivé', { ...member, company: { ...company, enabledModules: ['company_cash'] } }],
  ['activité or', { ...member, company: { ...company, businessType: 'gold_trading' } }],
  [
    'circuit distant',
    { ...member, company: { ...company, transferWorkflows: ['remote_agent_payout'] } },
  ],
  [
    'deux circuits',
    {
      ...member,
      company: { ...company, transferWorkflows: ['correspondent_collection', 'remote_agent_payout'] },
    },
  ],
  ['création d’entreprise', member, '/app/companies/new'],
]
it.each(excluded)('exclut le parcours correspondant pour %s', async (_, membership, path) => {
  await open(membership, path)
  expect(host.querySelector('[data-workspace=counter]')).toBeNull()
  expect(host.querySelector('#workspace')).not.toBeNull()
})
