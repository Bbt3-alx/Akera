// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { useAuthStore } from '../../auth/store.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { http } from '../../../shared/api/http.ts'
import { MyInvitationsPage } from './MyInvitationsPage.tsx'
import { CompanyInvitationsPage } from './CompanyInvitationsPage.tsx'

let root: Root
let container: HTMLDivElement
let client: QueryClient
let accepted = false
let membership: string | undefined
let requests: string[]
const previous = http.defaults.adapter

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  useCompaniesStore.getState().setActiveCompanyId('Alpha')
  useAuthStore.getState().setAccessToken('session')
  client.setQueryData(AUTH_ME_QUERY_KEY, {
    user: { id: 'manager' }, memberships: [{ companyId: 'Alpha', role: 'manager', status: 'active' }],
  })
  accepted = false
  membership = undefined
  requests = []
  http.defaults.adapter = async config => {
    requests.push(config.method + ' ' + config.url)
    const invitation = {
      id: 'A', company: 'Alpha', role: 'employee', email: 'agent@example.test',
      status: accepted ? 'accepted' : 'pending', membershipStatus: membership,
      deliveryStatus: 'failed', expiresAt: '2099-01-01T00:00:00.000Z',
    }
    const list = accepted && (config.params?.status === 'pending' || config.url?.endsWith('/mine')) ? [] : [invitation]
    const data = config.method === 'get' ? { success: true, data: list } : {
      success: false, code: 404, errorCode: 'INVITATION_NOT_FOUND', message: 'Invitation not found',
    }
    return { data, status: data.success ? 200 : 404, statusText: '', headers: {}, config }
  }
  await act(async () => root.render(
    <QueryClientProvider client={client}><CompanyInvitationsPage /></QueryClientProvider>,
  ))
  await settle()
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  client.clear()
  http.defaults.adapter = previous
  localStorage.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

async function settle() {
  await act(() => new Promise<void>(resolve => setTimeout(resolve, 25)))
}

function button(label: string) {
  return [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === label)
}

async function click(label: string) {
  const action = button(label)
  expect(action).toBeDefined()
  await act(async () => action!.click())
  await settle()
}

it('separates an unsent message from the outstanding invitation and offers inbox recovery', () => {
  expect(button('Révoquer')).toBeDefined()
  expect(container.textContent).toContain('Échec de l’envoi')
  expect(container.textContent).toContain('Invitations reçues')
  expect(requests).toEqual(['get /company-invitations'])
})

it('reloads a stale revocation without implying that active membership was removed', async () => {
  accepted = true
  membership = 'active'
  await click('Révoquer')
  expect(button('Révoquer')).toBeUndefined()
  expect(container.textContent).toContain('Acceptée')
  expect(container.textContent).toContain('Adhésion active')
  expect(container.textContent).not.toContain('Invitation not found')
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Aucune adhésion')
  expect(requests).toEqual(['get /company-invitations', 'post /company-invitations/A/revoke', 'get /company-invitations'])
})

it('refreshes a processed invitation and never infers access from acceptance', async () => {
  accepted = true
  await click('Actualiser')
  expect(button('Révoquer')).toBeUndefined()
  expect(container.textContent).toContain('Acceptée')
  expect(container.textContent).toContain('Adhésion à vérifier')
  membership = 'suspended'
  await click('Actualiser')
  expect(container.textContent).toContain('Adhésion suspendue')
  expect(container.textContent).not.toContain('Adhésion active')
  expect(requests).toEqual(Array(3).fill('get /company-invitations'))
})

it('refreshes the inbox after a manager revokes a displayed invitation', async () => {
  await act(async () => root.render(
    <QueryClientProvider client={client}><MyInvitationsPage /></QueryClientProvider>,
  ))
  await settle()
  requests = []
  accepted = true
  await click('Accepter')
  expect(button('Accepter')).toBeUndefined()
  expect(container.textContent).toContain('Cette invitation n’est plus disponible')
  expect(requests).toEqual(['post /company-invitations/A/accept', 'get /company-invitations/mine'])
})

it('shows the expiry of a pending invitation without promising inbox access or sending an order', async () => {
  vi.useFakeTimers()
  try {
    const key = ['companyInvitations', 'Alpha', 'list', 'all']
    await act(async () => {
      client.setQueryData(key, [{
        id: 'A', company: 'Alpha', role: 'employee', email: 'agent@example.test',
        status: 'pending', deliveryStatus: 'failed', expiresAt: new Date(Date.now() + 1000).toISOString(),
      }])
      await vi.advanceTimersByTimeAsync(5)
    })
    expect(container.textContent).toContain('Invitations reçues')
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(container.textContent).toContain('Expirée')
    expect(container.textContent).not.toContain('Invitations reçues')
    expect(container.textContent).toContain('Révoquez')
    expect(button('Révoquer')).toBeDefined()
    expect(requests).toEqual(['get /company-invitations'])
  } finally {
    vi.useRealTimers()
  }
})

it.each([
  ['Accepter', 'Refuser', 'Invitation refusée'],
  ['Refuser', 'Accepter', 'Invitation acceptée'],
])('clears a previous %s failure when %s succeeds on another invitation', async (first, second, success) => {
  const actions: string[] = []
  http.defaults.adapter = async config => {
    const invite = {
      id: actions.length ? 'B' : 'A', company: 'Alpha', role: 'employee',
      status: 'pending', expiresAt: '2099-01-01T00:00:00.000Z',
    }
    if (config.method === 'post') actions.push(config.url!)
    const data = config.method === 'get'
      ? { success: true, data: actions.length === 2 ? [] : [invite] }
      : actions.length === 1
        ? { success: false, code: 404, errorCode: 'INVITATION_NOT_FOUND', message: 'Invitation not found' }
        : { success: true, data: { invitation: invite } }
    return { data, status: data.success ? 200 : 404, statusText: '', headers: {}, config }
  }
  await act(async () => root.render(
    <QueryClientProvider client={client}><MyInvitationsPage /></QueryClientProvider>,
  ))
  await settle()
  await click(first)
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('plus disponible')
  await click(second)
  expect(container.textContent).toContain(success)
  expect(container.querySelector('[role="alert"]')).toBeNull()
  expect(actions).toEqual([
    '/company-invitations/A/' + (first === 'Accepter' ? 'accept' : 'reject'),
    '/company-invitations/B/' + (second === 'Accepter' ? 'accept' : 'reject'),
  ])
})
