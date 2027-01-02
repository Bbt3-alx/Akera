// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Payments from './Payments'
import type { Transfer } from './paymentTypes'
import type { ManagerProps, ManagerState } from './types'

const { lookup } = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock('../../shared/api/http', () => ({ http: { get: vi.fn(), post: lookup } }))
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    cancelQueries: vi.fn(),
    getQueryData: vi.fn(),
    setQueryData: vi.fn(),
  }),
}))

let host: HTMLDivElement, root: Root
const props = (page = 'transactions', count = 1): ManagerProps => {
  const transfer: Transfer = {
    id: 'a',
    ref: 'REV-1',
    at: new Date().toISOString(),
    beneficiary: 'Aminata Camara',
    client: 'Ibrahim',
    initial: 5_000_000,
    total: 5_000_000,
    paid: 2_000_000,
    previous: 2_000_000,
    rate: 16.4,
    status: 'partial',
    code: 'TX-00000001',
    correspondentId: 'm',
    externalRef: 'MD-45872',
    companyShare: 82_000_000,
    held: 82_000_000,
    history: [],
    advance: false,
    shareable: true,
  }
  const state = {
    companyId: 'demo',
    revision: 1,
    transfers: Array.from({ length: count }, (_, i) => ({ ...transfer, id: String(i), ref: 'TR-' + i })),
    members: [{ id: 'm', name: 'Moussa' }],
    cash: { main: 2_000_000 },
    settings: { threshold: 5_000_000 },
    advances: [],
    payments: [],
    refunds: [],
    incidents: [],
    receipts: [],
  } as unknown as ManagerState
  lookup.mockReset().mockImplementation(async (_url: string, p: { code: string }) => {
    if (p.code !== 'TX-00000001') throw new Error('Code invalide ou dossier non payable.')
    return { id: '0', state }
  })
  return {
    state,
    page,
    pending: false,
    go: vi.fn(),
    goBack: vi.fn(),
    run: vi.fn().mockResolvedValue({ ref: 'VR-01' }),
    hidden: false,
    toggleHidden: vi.fn(),
  }
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.open = false
      },
    },
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
const node = (selector: string) => host.querySelector<HTMLElement>(selector)!
const click = (selector: string) => act(() => node(selector).click())
function type(selector: string, value: string) {
  const input = node(selector)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const submit = () =>
  act(async () => {
    ;(node('dialog form') as HTMLFormElement).requestSubmit()
  })

it('agrège toutes les pages, conserve la position et masque les informations sensibles', () => {
  const p = props('transactions', 12)
  act(() => root.render(<Payments {...p} />))
  expect(host.querySelectorAll('tbody tr')).toHaveLength(10)
  click('button[aria-pressed]')
  expect(node('.split').textContent).toContain('12 transferts')
  expect(node('.split').textContent?.replace(/\s/g, '')).toContain('60000000FCFA')
  click('button[aria-label="Page suivante"]')
  expect(host.querySelectorAll('tbody tr')).toHaveLength(2)
  click('.who')
  expect(node('dialog').textContent).toContain('MD-45872')
  expect(node('dialog').textContent).not.toContain('TX-00000001')
  click('dialog button[aria-label="Fermer"]')
  expect(node('.pagination').textContent).toContain('Page 2 sur 2')
  act(() => root.render(<Payments {...p} hidden />))
  expect(node('.split').textContent).toContain('Montants masqués')
  expect(host.textContent?.replace(/\s/g, '')).not.toContain('5000000FCFA')
})

it('oriente un dépôt Mobile Money vers son dossier même depuis un lien de paiement direct', () => {
  const p = props('pay')
  const t = p.state.transfers[0]
  Object.assign(t, { mobileId: 'mm-1', status: 'pending', paid: 0, previous: 0 })
  t.history = [{ label: 'Dépôt demandé', actor: 'Moussa', at: t.at }]
  act(() => root.render(<Payments {...p} selected={t.id} />))
  expect(node('dialog').textContent).toContain('Dépôt demandé')
  expect(node('dialog').textContent).not.toMatch(/code|Préparer un versement|Correction ou annulation/i)
  expect(node('dialog input')).toBeNull()
  click('dialog .btn.primary')
  expect(p.go).toHaveBeenCalledWith('mobileMoney', 'mm-1')
  expect(lookup).not.toHaveBeenCalled()
  expect(p.run).not.toHaveBeenCalled()
})

it('ne présente pas un dépôt confirmé comme un retrait avec pièce vérifiée', () => {
  const p = props()
  const t = p.state.transfers[0]
  Object.assign(t, { mobileId: 'mm-4', status: 'paid', paid: t.total, previous: 0 })
  p.state.payments.push({
    id: 'v1', ref: 'MM-4', transferId: t.id, at: t.at, actor: 'Gestionnaire',
    cashId: 'main', amount: t.total, rate: t.rate, cost: 0, margin: 0, before: t.total, after: 0,
    identityChecked: false, agreement: false, remaining: 0,
  })
  act(() => root.render(<Payments {...p} selected={t.id} />))
  expect(node('dialog').textContent).not.toMatch(/Pièce vérifiée|Contrôle d’identité/)
  expect(node('dialog').textContent).toContain('Voir l’opération Mobile Money')
  click('dialog .btn.primary')
  expect(p.go).toHaveBeenCalledWith('mobileMoney', 'mm-4')
})

it('écarte un dépôt Mobile Money même si le contrôle du code le retourne par erreur', async () => {
  const p = props('pay')
  p.state.transfers[0].mobileId = 'mm-2'
  act(() => root.render(<Payments {...p} />))
  type('dialog input', 'TX-00000001')
  await submit()
  expect(p.go).toHaveBeenCalledWith('mobileMoney', 'mm-2')
  expect(node('input[name=identityChecked]')).toBeNull()
  expect(p.run).not.toHaveBeenCalled()
})

it('abandonne la préparation si le dossier actualisé relève de Mobile Money', async () => {
  const p = props('pay')
  act(() => root.render(<Payments {...p} />))
  type('dialog input', 'TX-00000001')
  await submit()
  expect(node('input[name=identityChecked]')).toBeTruthy()
  const state = { ...p.state, transfers: [{ ...p.state.transfers[0], mobileId: 'mm-3' }] }
  act(() => root.render(<Payments {...p} state={state} />))
  expect(node('dialog input')).toBeNull()
  expect(node('dialog').textContent).toContain('Traiter le dépôt Mobile Money')
  expect(p.run).not.toHaveBeenCalled()
})

it('refuse le code externe, exige la pièce de la tranche et ne soumet qu’après vérification et PIN', async () => {
  const p = props('pay')
  act(() => root.render(<Payments {...p} />))
  type('dialog input', 'MD-45872')
  await submit()
  expect(node('[role=alert]').textContent).toMatch(/invalide/)
  type('dialog input', 'TX-00000001')
  await submit()
  expect(lookup).toHaveBeenCalledWith('/manager/demo/lookup', {
    code: 'TX-00000001',
    transferId: undefined,
  })
  expect(node('input[name=documentNumber]')).toBeTruthy()
  type('dialog input[type=number]', '1000000')
  click('input[name=agreement]')
  click('input[name=identityChecked]')
  await submit()
  expect(node('input[name=pin]')).toBeNull()
  type('input[name=documentType]', 'CNI')
  type('input[name=documentNumber]', 'N-01')
  await submit()
  expect(p.run).not.toHaveBeenCalled()
  type('input[name=pin]', '123456')
  await submit()
  expect(p.run).toHaveBeenCalledExactlyOnceWith('payTransfer', {
    transferId: '0',
    code: 'TX-00000001',
    pin: '123456',
    identityChecked: true,
    documentType: 'CNI',
    documentNumber: 'N-01',
    amount: 1_000_000,
    agreement: true,
  })
})

it('cache les reprises non justifiées du filtre à verser et bloque une confirmation devenue obsolète', async () => {
  const p = props('payments', 2)
  p.state.transfers[1].status = 'verify'
  act(() => root.render(<Payments {...p} />))
  expect(host.querySelectorAll('tbody tr')).toHaveLength(1)
  click('.who')
  click('dialog .btn.primary')
  type('dialog input', 'TX-00000001')
  await submit()
  act(() => root.render(<Payments {...p} state={{ ...p.state, revision: 2 }} />))
  expect(node('[role=alert]').textContent).toMatch(/changé/)
  expect(node('input[name=pin]')).toBeNull()
  expect(p.run).not.toHaveBeenCalled()
})
