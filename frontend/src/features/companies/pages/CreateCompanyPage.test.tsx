// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { http } from '../../../shared/api/http.ts'
import { queryClient } from '../../../shared/api/queryClient.ts'
import { useCompaniesStore } from '../store.ts'
import { CreateCompanyPage } from './CreateCompanyPage.tsx'

const adapter = http.defaults.adapter
let host: HTMLElement
let root: Root
let attempts: Record<string, unknown>[]
let failure: { code: number, errorCode: string, details?: unknown }
const input = (name: string) => host.querySelector<HTMLInputElement>('#company-' + name)!
const form = () => host.querySelector('form')!
const submit = () => act(async () => {
  form().requestSubmit()
  await new Promise(resolve => setTimeout(resolve, 15))
})
const write = (name: string, value: string) => act(() => {
  const el = input(name)
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})

async function render(embedded = false) {
  await act(() => root.render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<CreateCompanyPage variant={embedded ? 'embedded' : 'standalone'} />} />
          <Route path="/onboarding/ready" element={<p>Prêt</p>} />
          <Route path="/app/dashboard" element={<p>Tableau de bord</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await write('name', 'Nouvelle')
  await write('address', 'Agence de test')
  await write('contact', '00000001')
  await act(() => {
    const currency = host.querySelector<HTMLSelectElement>('#base-currency')!
    currency.value = 'GNF'
    currency.dispatchEvent(new Event('change', { bubbles: true }))
    host.querySelector<HTMLInputElement>('[value="agents"]')!.click()
  })
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  useCompaniesStore.getState().setActiveCompanyId('previous')
  attempts = []
  failure = { code: 409, errorCode: 'COMPANY_ALREADY_EXISTS' }
  http.defaults.adapter = async config => {
    expect(config.url).toBe('/companies')
    expect(config.method).toBe('post')
    attempts.push(JSON.parse(config.data))
    if (attempts.length === 1) {
      const data = { success: false, message: 'Private diagnostics', ...failure }
      throw { config, response: { status: failure.code, data } }
    }
    const data = { success: true, data: { membership: { companyId: 'created' } } }
    return { config, status: 201, statusText: 'Created', headers: {}, data }
  }
})

afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  http.defaults.adapter = adapter
  queryClient.clear()
  useCompaniesStore.getState().clearActiveCompanyId()
  vi.unstubAllGlobals()
})

it.each([
  { fields: ['contact'], embedded: false },
  { fields: ['name'], embedded: true },
  { fields: ['name', 'contact'], embedded: false },
])('AK-21 preserves values after a $fields conflict and accepts a correction', async ({ fields, embedded }) => {
  await render(embedded)
  failure.details = { fields }
  const values = Object.fromEntries(new FormData(form()))
  await submit()
  expect(attempts).toHaveLength(1)
  expect(useCompaniesStore.getState().activeCompanyId).toBe('previous')
  expect(Object.fromEntries(new FormData(form()))).toEqual(values)
  for (const name of ['name', 'address', 'contact']) {
    const field = input(name)
    expect(field.getAttribute('aria-invalid')).toBe(String(fields.includes(name)))
    if (fields.includes(name)) {
      const error = document.getElementById(field.getAttribute('aria-describedby')!)
      expect(error?.textContent).toMatch(/déjà utilisé.*autre/)
      expect(error?.getAttribute('role')).toBe('alert')
    }
  }
  // React Hook Form schedules focus after the error render. Observe that
  // transition instead of assuming that the submission timer ran last.
  await vi.waitFor(() => expect(document.activeElement).toBe(input(fields[0])))
  expect(host.textContent).not.toMatch(/Private diagnostics|Une erreur est survenue/)
  const updates: Record<string, string> = {}
  for (const name of fields) {
    updates[name] = name === 'name' ? 'Corrigée' : '00000002'
    await write(name, updates[name])
  }
  await submit()
  expect(attempts).toHaveLength(2)
  expect(attempts[1]).toEqual({ ...attempts[0], ...updates })
  expect(attempts[1]).toMatchObject({ baseCurrency: 'GNF', transferWorkflows: ['remote_agent_payout'] })
  expect(useCompaniesStore.getState().activeCompanyId).toBe('created')
  expect(host.textContent).toBe(embedded ? 'Tableau de bord' : 'Prêt')
})

it.each([undefined, { fields: ['address', 'unknown'] }])('AK-21 explains an ambiguous conflict without blaming a specific field (%o)', async details => {
  await render()
  failure.details = details
  await submit()
  expect(host.textContent).toContain('Le nom ou le contact est déjà utilisé')
  expect(host.textContent).not.toContain('Private diagnostics')
  const alert = host.querySelector('[role="alert"]')
  expect(alert?.id).toBeTruthy()
  for (const name of ['name', 'contact']) expect(input(name).getAttribute('aria-describedby')).toBe(alert?.id)
  expect(attempts).toHaveLength(1)
})

it('AK-21 avoids a misleading duplicate warning for an unrelated failure', async () => {
  await render()
  failure = { code: 409, errorCode: 'OTHER_CONFLICT' }
  await submit()
  expect(host.textContent).toContain('Une erreur est survenue')
  expect(host.textContent).not.toMatch(/Private diagnostics|déjà utilisé/)
  expect(attempts).toHaveLength(1)
  expect(useCompaniesStore.getState().activeCompanyId).toBe('previous')
})

it('AK-21 rejects whitespace without a network request', async () => {
  await render()
  for (const name of ['name', 'contact', 'address']) await write(name, '  ')
  await submit()
  expect(host.querySelectorAll('[role="alert"]')).toHaveLength(3)
  expect(attempts).toHaveLength(0)
})
