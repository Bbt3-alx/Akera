// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { http } from '../../../shared/api/http.ts'
import { queryClient } from '../../../shared/api/queryClient.ts'
import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { DashboardPage } from '../../dashboard/pages/DashboardPage.tsx'
import { useCompaniesStore } from '../store.ts'
import { CreateCompanyPage } from './CreateCompanyPage.tsx'
import { OnboardingReadyPage } from './OnboardingReadyPage.tsx'

const gold = ['gold_trading', 'company_cash']
const mixed = [...gold, 'transfers', 'correspondent_collections', 'remote_agent_payout']
const unavailable = /négoce d’or est indisponible/i
const adapter = http.defaults.adapter
let root: Root
let host: HTMLElement
const attempts: unknown[] = []
function setup(modules: string[], role = 'manager') {
  queryClient.setQueryData(AUTH_ME_QUERY_KEY, {
    memberships: [
      { companyId: 'old', role: 'manager', status: 'active', companyEnabledModules: mixed },
      { companyId: 'active', role, status: 'active', companyEnabledModules: modules },
    ],
  })
  useCompaniesStore.getState().setActiveCompanyId('active')
}

const render = (component: ReactNode, message?: string) => act(() => root.render(
  <QueryClientProvider client={queryClient}>
    <MemoryRouter initialEntries={[{ pathname: '/', state: { message } }]}>
      {component}
    </MemoryRouter>
  </QueryClientProvider>,
))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  attempts.length = 0
  http.defaults.adapter = async config => {
    attempts.push(JSON.parse(config.data))
    const data = {
      success: false, message: 'Company already exists', code: 409,
      errorCode: 'COMPANY_ALREADY_EXISTS', details: { fields: ['contact'] },
    }
    throw { config, response: { status: 409, data } }
  }
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  queryClient.clear()
  http.defaults.adapter = adapter
  useCompaniesStore.getState().clearActiveCompanyId()
  vi.unstubAllGlobals()
})

it.each(['standalone', 'embedded'] as const)('AK-14 shows availability before typing in %s creation', async variant => {
  await render(<CreateCompanyPage variant={variant} />)
  const firstInput = host.querySelector<HTMLInputElement>('input')!
  expect(firstInput.name).toBe('activity')
  const options = host.querySelectorAll('fieldset label')
  expect(options).toHaveLength(4)
  expect(options[2].textContent).toMatch(/caisse.*négoce d’or indisponible/i)
  expect(options[3].textContent).toMatch(/correspondants et agents distants.*négoce d’or indisponible/i)
  expect(attempts).toHaveLength(0)
})

it.each([
  ['mixed', 'mixed'],
  ['gold', 'gold_trading'],
])('AK-14 preserves the %s contract and AK-21 error correction', async (choice, businessType) => {
  await render(<CreateCompanyPage />)
  const form = host.querySelector('form')!
  const input = host.querySelector<HTMLInputElement>(`input[value="${choice}"]`)!
  await act(() => input.click())
  expect(host.querySelector('#mixed-workflow')).toBeNull()
  expect(host.querySelector('[role="status"]')?.textContent).toMatch(/achats.*ventes.*expéditions.*règlements/i)
  for (const name of ['name', 'address', 'contact']) {
    await act(() => {
      const field = host.querySelector<HTMLInputElement>('#company-' + name)!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, name)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const values = Object.fromEntries(new FormData(form))
  await act(async () => { form.requestSubmit() })
  expect(attempts).toEqual([{ name: 'name', address: 'address', contact: 'contact', baseCurrency: 'FCFA', businessType }])
  expect(input.checked).toBe(true)
  expect(Object.fromEntries(new FormData(form))).toEqual(values)
  await vi.waitFor(() =>
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Ce contact est déjà utilisé'),
  )
})

it.each([
  { modules: gold, available: /caisse/i },
  { modules: mixed, available: /transferts/i },
])('AK-14 explains availability on confirmation for $modules', async ({ modules, available }) => {
  setup(modules)
  await render(<OnboardingReadyPage />)
  expect(host.textContent).toMatch(unavailable)
  expect(host.textContent).toContain('Votre entreprise est enregistrée.')
  expect(host.textContent).toMatch(available)
  expect(host.textContent).not.toMatch(/est prêt/)
  expect(host.querySelector('button')?.textContent).not.toMatch(/tableau de bord or/i)
})

it('AK-14 keeps invitation confirmation without promising treasury access to partners', async () => {
  setup(gold, 'partner')
  await render(<OnboardingReadyPage />, 'Invitation acceptée.')
  expect(host.textContent).toContain('Invitation acceptée.')
  expect(host.textContent).toMatch(unavailable)
  expect(host.textContent).not.toMatch(/caisse/i)
})

it('AK-14 does not carry a previous gold company over to transfers', async () => {
  setup(['transfers', 'company_cash'])
  await render(<OnboardingReadyPage />)
  expect(host.textContent).not.toMatch(/négoce/i)
  expect(host.textContent).toContain('Accéder au tableau de bord')
})

it.each([
  { role: 'manager', modules: gold, cash: true },
  { role: 'manager', modules: ['gold_trading'], cash: false },
  { role: 'employee', modules: gold, cash: false },
  { role: 'partner', modules: gold, cash: false },
])('AK-14 lists only accessible actions for $role with $modules', async ({ role, modules, cash }) => {
  setup(modules, role)
  await render(<DashboardPage />)
  expect(host.textContent).toMatch(unavailable)
  expect(/caisse/i.test(host.textContent ?? '')).toBe(cash)
  expect(host.querySelector('a[href*="/gold/"]')).toBeNull()
  expect(attempts).toHaveLength(0)
})
