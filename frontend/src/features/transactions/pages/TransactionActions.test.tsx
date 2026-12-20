// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { http } from '../../../shared/api/http.ts'
import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { useAuthStore } from '../../auth/store.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { transactionKeys } from '../hooks.ts'
import type { Transaction } from '../types.ts'
import { TransactionDetailsPage } from './TransactionDetailsPage.tsx'
import { TransactionSearchPage } from './TransactionSearchPage.tsx'

const originalAdapter = http.defaults.adapter
let client: QueryClient
let root: Root
let router: ReturnType<typeof createMemoryRouter>
let container: HTMLElement
let requests: string[]
let release: () => void
let delay: string
let receiptOverrides: { company?: string; transaction?: string }
let loseReply: boolean
let unavailable: boolean
let failPayment: boolean
let failDownload: boolean
let wrongIdentity: 'lookup' | 'payment' | undefined

function transfer(transactionCode: string, company = 'Alpha'): Transaction {
  const id = company + '-' + transactionCode
  return {
    id, _id: id, transactionCode, company, membership: 'partner',
    inputAmount: 500, inputCurrency: 'FCFA', partnerAmount: 500,
    partnerCurrency: 'FCFA', companyAmount: 500, companyCurrency: 'FCFA',
    beneficiaryName: 'Client ' + id, status: 'pending', idempotencyKey: id,
    createdBy: 'agent', createdAt: '2026-12-10', updatedAt: '2026-12-10',
  }
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  useCompaniesStore.getState().setActiveCompanyId('Alpha')
  useAuthStore.getState().setAccessToken('fake-session')
  client.setQueryData(AUTH_ME_QUERY_KEY, {
    user: { id: 'manager' },
    memberships: ['Alpha', 'Beta'].map(companyId => ({
      companyId, companyName: companyId + ' Démo', role: 'manager', status: 'active',
    })),
  })

  requests = []
  delay = ''
  failPayment = false
  loseReply = false
  unavailable = false
  failDownload = false
  wrongIdentity = undefined
  receiptOverrides = {}
  const gate = new Promise<void>(resolve => { release = resolve })
  const records = new Map<string, Transaction>()
  http.defaults.adapter = async config => {
    const company = String(config.headers['x-company-id'])
    const url = config.url!
    requests.push(company + ' ' + http.getUri({ url, params: config.params, baseURL: '' }))
    const code = url.split('/').at(-1)!
    const record = transfer(code, company)
    if (delay === url) await gate
    let data: unknown
    if (url.startsWith('/transactions/code/')) {
      data = wrongIdentity === 'lookup' ? transfer('B') : records.get(record._id) ?? record
    } else if (url.startsWith('/transactions/payment/')) {
      if (unavailable) throw new Error('Service unavailable')
      data = {
        transaction: records.get(record._id) ?? record,
        receipt: { id: 'pdf-' + code, receiptNumber: 'RCPT-' + code, company, transaction: record.id },
      }
    } else if (url.startsWith('/transactions/pay/')) {
      if (failPayment) throw new Error('Échec ' + code)
      const transaction = { ...record, status: 'completed' as const }
      if (wrongIdentity === 'payment') transaction.transactionCode = 'B'
      records.set(record._id, transaction)
      if (loseReply) throw new Error('Network Error')
      data = {
        transaction,
        receipt: {
          id: 'pdf-' + code, receiptNumber: 'RCPT-' + code, transaction: record.id,
          company, currency: 'FCFA', amount: 500, createdAt: '2026-12-10',
          downloadUrl: url, ...receiptOverrides,
        },
      }
    } else if (url.startsWith('/transactions/receipt/')) {
      if (failDownload) throw new Error('Receipt error')
      data = new Blob(['%PDF-'], { type: 'application/pdf' })
    } else if (url.endsWith('/cancel') || url.endsWith('/reverse')) {
      if (url.endsWith('/reverse') && JSON.parse(config.data).transactionPin === '654321') {
        return { config, status: 401, statusText: 'Unauthorized', headers: {},
          data: { success: false, code: 401, message: 'Invalid Transaction PIN', errorCode: 'INVALID_TRANSACTION_PIN' } }
      }
      const target = transfer(url.split('/').at(-2)!, company)
      const status = url.endsWith('/cancel') ? 'canceled' : 'reversed'
      const transaction = { ...target, status, cancelReason: JSON.parse(config.data).reason } as Transaction
      records.set(target._id, transaction)
      data = { transaction }
    } else {
      throw new Error('Unexpected request ' + url)
    }
    return {
      config, status: 200, statusText: 'OK', headers: {},
      data: data instanceof Blob ? data : { success: true, data },
    }
  }
})

afterEach(async () => {
  release()
  await act(() => root.unmount())
  router.dispose()
  client.clear()
  container.remove()
  http.defaults.adapter = originalAdapter
  useCompaniesStore.getState().clearActiveCompanyId()
  useAuthStore.getState().clearAccessToken()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function render(path = '/search') {
  router = createMemoryRouter([
    { path: '/search', element: <TransactionSearchPage /> },
    { path: '/detail/:transactionCode', element: <TransactionDetailsPage /> },
  ], { initialEntries: [path] })
  await act(() => root.render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  ))
}

function button(name: string) {
  return Array.from(container.querySelectorAll('button')).find(b => b.textContent === name)
}

async function click(name: string) {
  const target = button(name)
  expect(target, name).toBeDefined()
  await act(() => target!.click())
}

async function input(code: string) {
  const field = container.querySelector<HTMLInputElement>('input[type=text]')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, code)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function flush() {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
  })
}

async function until(check: () => void) {
  await vi.waitFor(async () => { await flush(); check() }, { interval: 5 })
}

async function search(code: string) {
  await input(code)
  await click('Rechercher')
  await until(() => expect(container.textContent).toContain('Client Alpha-' + code))
}

async function pay() {
  await click('Payer')
  await click('Confirmer le paiement')
}

it('removes the result and any open confirmation as soon as the lookup changes', async () => {
  await render()
  await search('A')
  await click('Payer')
  await input('B')
  expect(container.querySelector('[role=dialog]')).toBeNull()
  expect(container.textContent).not.toContain('Client Alpha-A')
  expect(button('Payer')).toBeUndefined()
  expect(button('Annuler')).toBeUndefined()
})

it('keeps only one dialog and restores focus on Escape on the detail page', async () => {
  await render('/detail/A')
  await until(() => expect(button('Annuler')).toBeDefined())
  await click('Annuler')
  if (button('Payer') && !button('Payer')!.disabled) await click('Payer')
  const dialogs = container.querySelectorAll('[role=dialog]')
  expect(dialogs).toHaveLength(1)
  expect(dialogs[0].textContent).toContain('Alpha Démo')
  expect(dialogs[0].contains(document.activeElement)).toBe(true)
  await act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(container.querySelector('[role=dialog]')).toBeNull()
  expect(document.activeElement).toBe(button('Annuler'))
  await click('Payer')
  expect(container.querySelectorAll('[role=dialog]')).toHaveLength(1)
  expect(button('Confirmer l’annulation')).toBeUndefined()
})

it.each([true, false])('does not show the payment or receipt of B on A (cached A = %s)', async cached => {
  await render()
  if (cached) await search('A')
  await search('B')
  await pay()
  await until(() => expect(container.textContent).toContain('RCPT-B'))
  await search('A')
  expect(container.textContent).not.toContain('Paiement effectué')
  expect(container.textContent).not.toContain('RCPT-B')
  expect(button('Télécharger le reçu')).toBeUndefined()
  expect(button('Payer')).toBeDefined()
})

it('clears an open confirmation across companies even when the same code is cached', async () => {
  client.setQueryData(transactionKeys.detail('Beta', 'A'), transfer('A', 'Beta'))
  await render('/detail/A')
  await until(() => expect(button('Payer')).toBeDefined())
  await click('Payer')
  await act(() => useCompaniesStore.getState().setActiveCompanyId('Beta'))
  await until(() => expect(container.textContent).toContain('Client Beta-A'))
  expect(container.querySelector('[role=dialog]')).toBeNull()
  expect(button('Payer')).toBeDefined()
})

it.each([true, false])('ignores a delayed payment on a different cached transaction (failure = %s)', async fails => {
  delay = '/transactions/pay/A'
  failPayment = fails
  await render()
  await search('B')
  await search('A')
  await pay()
  await until(() => expect(requests).toContain('Alpha /transactions/pay/A'))
  await search('B')
  release()
  await until(() => expect(client.isMutating()).toBe(0))
  expect(container.textContent).not.toMatch(/RCPT-A|Échec A|Paiement effectué/)
  expect(container.querySelector('[role=dialog]')).toBeNull()
  expect(button('Payer')?.disabled).toBe(false)
})

it('prevents another action after leaving and reopening a transfer with payment in flight', async () => {
  delay = '/transactions/pay/A'
  await render()
  await search('A')
  await pay()
  await search('B')
  await search('A')
  expect(button('Annuler')?.disabled).not.toBe(false)
  expect(button('Payer')?.disabled).not.toBe(false)
  release()
  await until(() => expect(client.isMutating()).toBe(0))
})

it.each([{ company: 'Beta' }, { transaction: 'Alpha-B' }])('rejects a receipt bound to %s', async overrides => {
  receiptOverrides = overrides
  await render()
  await search('A')
  await pay()
  await until(() => expect(client.isMutating()).toBe(0))
  expect(container.textContent).not.toContain('RCPT-A')
  expect(button('Télécharger le reçu')).toBeUndefined()
  expect(container.textContent).toMatch(/incohérent|ne correspond pas/i)
})

function watchDownloads() {
  const save = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:local' }
    static revokeObjectURL() {}
  })
  return save
}

it('binds the PDF request to its code and drops the delayed download after switching results', async () => {
  const save = watchDownloads()
  delay = '/transactions/receipt/pdf-A'
  await render()
  await search('B')
  await search('A')
  await pay()
  await until(() => expect(button('Télécharger le reçu')).toBeDefined())
  await click('Télécharger le reçu')
  await search('B')
  release()
  await until(() => expect(client.isMutating()).toBe(0))
  expect(requests).toContain('Alpha /transactions/receipt/pdf-A?transactionCode=A')
  expect(save).not.toHaveBeenCalled()
})

it('blocks actions on a lookup that does not match the requested code', async () => {
  wrongIdentity = 'lookup'
  await render()
  await input('A')
  await click('Rechercher')
  await until(() => expect(client.isFetching()).toBe(0))
  expect(button('Payer')).toBeUndefined()
  expect(container.textContent).not.toContain('Client Alpha-B')
})

it('does not announce success for a mismatched payment response', async () => {
  wrongIdentity = 'payment'
  await render()
  await search('A')
  await pay()
  await until(() => expect(client.isMutating()).toBe(0))
  expect(container.textContent).not.toContain('Paiement effectué')
  expect(button('Télécharger le reçu')).toBeUndefined()
})

it('does not submit two payment requests on a same-tick double click', async () => {
  await render()
  await search('A')
  await click('Payer')
  const confirm = button('Confirmer le paiement')!
  await act(() => { confirm.click(); confirm.click() })
  await until(() => expect(client.isMutating()).toBe(0))
  expect(requests.filter(url => url.endsWith('/pay/A'))).toHaveLength(1)
})

it('does not accept a cached transfer under the wrong lookup key', async () => {
  client.setQueryData(transactionKeys.detail('Alpha', 'A'), transfer('B'))
  await render('/detail/A')
  expect(container.textContent).not.toContain('Client Alpha-B')
  expect(button('Payer')).toBeUndefined()
})

it('drops the delayed PDF after direct navigation to another detail', async () => {
  const save = watchDownloads()
  delay = '/transactions/receipt/pdf-A'
  await render('/detail/A')
  await until(() => expect(button('Payer')).toBeDefined())
  await pay()
  await until(() => expect(button('Télécharger le reçu')).toBeDefined())
  await click('Télécharger le reçu')
  await act(async () => { await router.navigate('/detail/B') })
  await until(() => expect(container.textContent).toContain('Client Alpha-B'))
  release()
  await until(() => expect(client.isMutating()).toBe(0))
  expect(save).not.toHaveBeenCalled()
  expect(button('Télécharger le reçu')).toBeUndefined()
})

it('keeps the correct receipt after dismissing a reversal, retries a failed download, and clears it after reversal', async () => {
  const save = watchDownloads()
  await render()
  await search('A')
  await pay()
  await until(() => expect(button('Télécharger le reçu')).toBeDefined())
  await click('Contrepasser')
  await click('Conserver la transaction')
  expect(container.textContent).toContain('RCPT-A')
  failDownload = true
  await click('Télécharger le reçu')
  await until(() => expect(container.querySelector('[role=alert]')).not.toBeNull())
  expect(save).not.toHaveBeenCalled()
  failDownload = false
  await click('Télécharger le reçu')
  await until(() => expect(save).toHaveBeenCalledTimes(1))
  expect(container.querySelector('[role=alert]')).toBeNull()
  await click('Contrepasser')
  const field = container.querySelector<HTMLInputElement>('input[type=password]')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '123456')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Confirmer la contrepassation')
  await until(() => expect(container.textContent).toContain('Transaction contrepassée'))
  expect(button('Télécharger le reçu')).toBeUndefined()
  expect(container.querySelector('input[type=password]')).toBeNull()
})

it('clears a cancellation and its reason when another cached transfer is selected', async () => {
  await render()
  await search('B')
  await search('A')
  await click('Annuler')
  const field = container.querySelector('textarea')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Motif A')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Confirmer l’annulation')
  await until(() => expect(container.textContent).toContain('Transaction annulée'))
  expect(container.textContent).toContain('Motif A')
  await search('B')
  expect(container.textContent).not.toMatch(/Transaction annulée|Motif A/)
  expect(button('Annuler')).toBeDefined()
})

it('recovers a payment after a lost 200 and remount without inviting another handover', async () => {
  loseReply = true
  await render('/detail/A')
  await until(() => expect(button('Payer')).toBeDefined())
  await pay()
  await until(() => expect(button('Vérifier le statut')).toBeDefined())
  expect(button('Confirmer le paiement')).toBeUndefined()
  expect(container.textContent).not.toContain('En attente')
  expect(container.textContent).toMatch(/ne remettez pas/i)
  await act(async () => { await router.navigate('/detail/B') })
  await until(() => expect(button('Payer')).toBeDefined())
  await act(async () => { await router.navigate('/detail/A') })
  await until(() => expect(button('Vérifier le statut')).toBeDefined())
  unavailable = true
  await click('Vérifier le statut')
  await until(() => expect(container.textContent).toMatch(/indisponible/i))
  expect(button('Payer')).toBeUndefined()
  unavailable = false
  await click('Vérifier le statut')
  await until(() => expect(container.textContent).toContain('RCPT-A'))
  expect(container.textContent).not.toContain('En attente')
  expect(button('Télécharger le reçu')).toBeDefined()
  expect(requests.filter(path => path.endsWith('/pay/A'))).toHaveLength(1)
  expect(requests.filter(path => path.endsWith('/payment/A'))).toHaveLength(2)
})

it('requires a fresh, explicit payment decision when status is still pending', async () => {
  failPayment = true
  await render()
  await search('A')
  await pay()
  await until(() => expect(button('Vérifier le statut')).toBeDefined())
  expect(button('Payer')).toBeUndefined()
  await click('Vérifier le statut')
  await until(() => expect(button('Réessayer le paiement')).toBeDefined())
  expect(container.textContent).toMatch(/ne remettez pas/i)
  expect(requests.filter(path => path.endsWith('/pay/A'))).toHaveLength(1)
  failPayment = false
  loseReply = false
  unavailable = false
  await click('Réessayer le paiement')
  await click('Confirmer le paiement')
  await until(() => expect(container.textContent).toContain('RCPT-A'))
})

it('keeps a stale tab from offering a second payout when another tab resolves the payment', async () => {
  loseReply = true
  await render()
  await search('A')
  await pay()
  await until(() => expect(button('Vérifier le statut')).toBeDefined())
  const key = Object.keys(localStorage).find(name => name.startsWith('akera.intent.'))!
  const oldValue = localStorage.getItem(key)
  await act(() => {
    localStorage.removeItem(key)
    window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue: null }))
  })
  expect(button('Payer')).toBeUndefined()
  expect(container.textContent).not.toContain('En attente')
  await click('Vérifier le statut')
  await until(() => expect(container.textContent).toContain('RCPT-A'))
  expect(requests.filter(path => path.endsWith('/pay/A'))).toHaveLength(1)
})

function historical() {
  const tx = transfer('A')
  return { ...tx, status: 'completed' as const, receipt: {
    id: 'pdf-A', receiptNumber: 'RCPT-A', transaction: tx._id, company: 'Alpha',
    amount: 500, currency: 'FCFA' as const, createdAt: '2026-12-10', downloadUrl: '/unused',
  } }
}

it('recovers the historical receipt on the detail page without reporting a fresh payment', async () => {
  client.setQueryData(transactionKeys.detail('Alpha', 'A'), historical())
  await render('/detail/A')
  expect(container.textContent).toContain('RCPT-A')
  expect(container.textContent).not.toContain('Paiement effectué.')
  failDownload = true
  await click('Télécharger le reçu')
  await until(() => expect(container.textContent).toContain('Impossible de télécharger'))
  expect(requests).toEqual(['Alpha /transactions/receipt/pdf-A?transactionCode=A'])
})

it('keeps receipt access for the authorized owner without enabling manager actions', async () => {
  client.setQueryData(AUTH_ME_QUERY_KEY, {
    user: { id: 'agent' },
    memberships: [{ companyId: 'Alpha', status: 'active', role: 'partner' }],
  })
  client.setQueryData(transactionKeys.detail('Alpha', 'A'), historical())
  await render()
  await search('A')
  expect(button('Télécharger le reçu')).toBeDefined()
  expect(button('Contrepasser')).toBeUndefined()
})

it.each([{ transaction: 'Alpha-B' }, { amount: 501 }, { currency: 'GNF' }, { company: 'Beta' }])(
  'rejects inconsistent archived receipt metadata %j', async change => {
    const tx = historical()
    client.setQueryData(transactionKeys.detail('Alpha', 'A'), { ...tx, receipt: { ...tx.receipt, ...change } })
    await render('/detail/A')
    expect(container.textContent).toContain('ne correspond pas')
    expect(button('Télécharger le reçu')).toBeUndefined()
  },
)

it.each(['Escape', 'Conserver la transaction'])('AK-13 reviews a paid transfer and exits with %s without submitting', async dismiss => {
  client.setQueryData(transactionKeys.detail('Alpha', 'A'), historical())
  await render('/detail/A')
  await click('Contrepasser')
  const dialog = container.querySelector<HTMLElement>('[role=dialog]')!
  const summary = dialog.querySelector('dl')!
  expect(summary.textContent).toContain('Alpha Démo')
  expect(summary.querySelectorAll('dd')[1].textContent).toBe('A')
  expect(summary.textContent).toContain('Client Alpha-A')
  expect(summary.textContent).toContain('500 FCFA')
  const impact = document.getElementById(dialog.getAttribute('aria-describedby') ?? '')
  expect(impact?.textContent).toMatch(/caisse/i)
  expect(impact?.textContent).toMatch(/partenaire/i)
  expect(impact?.textContent).toMatch(/reçu/i)
  expect(document.activeElement).toBe(dialog.querySelector('h3'))
  const field = dialog.querySelector<HTMLInputElement>('input[type=password]')!
  expect(field.value).toBe('')
  expect(button('Confirmer la contrepassation')?.disabled).toBe(true)
  await act(() => {
    field.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '123456')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(button('Confirmer la contrepassation')?.disabled).toBe(false)
  if (dismiss === 'Escape') {
    await act(() => { field.dispatchEvent(new KeyboardEvent('keydown', { key: dismiss, bubbles: true })) })
  } else {
    await click(dismiss)
  }
  expect(container.querySelector('[role=dialog]')).toBeNull()
  expect(document.activeElement).toBe(button('Contrepasser'))
  expect(button('Télécharger le reçu')).toBeDefined()
  await click('Contrepasser')
  expect(container.querySelector<HTMLInputElement>('input[type=password]')?.value).toBe('')
  expect(requests).toEqual([])
})

it('AK-12 keeps the payment open and clears the PIN after an incorrect reversal PIN', async () => {
  client.setQueryData(transactionKeys.detail('Alpha', 'A'), historical())
  await render('/detail/A')
  await click('Contrepasser')
  const field = container.querySelector<HTMLInputElement>('input[type=password]')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '654321')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('Confirmer la contrepassation')
  await until(() => expect(container.querySelector('[role=alert]')).not.toBeNull())
  expect(container.textContent).toContain('PIN de transaction incorrect')
  expect(container.textContent).not.toContain('Invalid Transaction PIN')
  expect(useAuthStore.getState().accessToken).toBe('fake-session')
  expect(field.isConnected).toBe(true)
  expect(field.value).toBe('')
  expect(button('Confirmer la contrepassation')?.disabled).toBe(true)
  await click('Conserver la transaction')
  expect(button('Télécharger le reçu')).toBeDefined()
})
