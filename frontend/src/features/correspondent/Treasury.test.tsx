// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Treasury from './Treasury'
import type { PrivateTerms } from './finance'
import type { Props, State, Transfer } from './types'

const at = '2026-10-08T10:00:00.000Z'
const pin = '123456'
const first: Transfer = {
  id: 'a',
  ref: 'TR-A',
  at,
  correspondentId: 'source',
  client: 'Client A',
  beneficiary: 'Destinataire A',
  total: 1_000_000,
  initial: 1_000_000,
  previous: 0,
  paid: 400_000,
  advance: false,
  status: 'partial',
  canReveal: true,
  rate: 16.4,
  companyShare: 16_400_000,
  held: 16_400_000,
  history: [],
}
const terms: PrivateTerms = {
  currency: 'FCFA',
  fixed: 1_000_000,
  gross: 16_500_000,
  repaid: 16_500_000,
  rate: 16.5,
  potential: 100_000,
  earned: 40_000,
  available: 15_000,
  withdrawn: 25_000,
  pending: 60_000,
  debt: 0,
  refund: 0,
  allocated: 0,
  covered: 0,
  recovered: 0,
  loss: 0,
  incomplete: false,
}

function fixture(page: string, selected?: string) {
  const state: State = {
    companyId: 'company',
    memberId: 'source',
    userId: 'counter',
    name: 'Titulaire',
    companyName: 'Entreprise',
    revision: 7,
    privateRevision: 2,
    settings: { rate: 16.4, roundGNF: 1, roundFCFA: 100 },
    clientRate: 16.5,
    fixedRate: true,
    team: { members: [] },
    advances: [],
    refunds: [],
    payments: [],
    transfers: [
      {
        ...first,
        id: 'b',
        ref: 'TR-B',
        client: 'Client B',
        at: '2026-10-09T11:00:00.000Z',
        paid: 600_000,
      },
      { ...first },
    ],
    held: 32_800_000,
    available: 2_800_000,
    locked: 30_000_000,
    refund: 0,
    orders: [
      {
        id: 'order',
        ref: 'ORD-01',
        at,
        actor: 'Gestionnaire',
        correspondentId: 'source',
        recipient: 'Destinataire vérifié',
        amount: 30_000_000,
        sent: 0,
        deliveries: [],
        cancelled: false,
      },
    ],
    finance: {
      clients: [],
      receipts: [],
      available: 75_000,
      pending: 100_000,
      physical: 32_975_000,
      privateCash: 175_000,
      debt: 0,
      incomplete: 0,
      privateTerms: {
        a: { ...terms },
        b: { ...terms, earned: 60_000, available: 60_000, withdrawn: 0, pending: 40_000 },
      },
      movements: [
        {
          id: 'p',
          ref: 'PRV-01',
          kind: 'withdrawal',
          at,
          amount: 25_000,
          profit: 25_000,
          contribution: 0,
          allocations: [{ transferId: 'a', ref: 'TR-A', amount: 25_000 }],
        },
      ],
    },
    journal: [
      { id: 'one', ref: 'TR-A', at, actor: 'Titulaire', action: 'collectTransfer', delta: 16_400_000 },
      { id: 'two', ref: 'PRV-01', at, actor: 'Titulaire', action: 'withdrawProfit' },
    ],
  }
  return {
    page,
    state,
    selected,
    hidden: false,
    pending: false,
    go: vi.fn(),
    goBack: vi.fn(),
    run: vi.fn().mockResolvedValue({}),
    toggleHidden: vi.fn(),
    receipt: vi.fn(),
    refresh: vi.fn(),
  } satisfies Props
}

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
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

const render = (props: Props) => act(() => root.render(<Treasury {...props} />))
const text = (selector = '') =>
  (selector ? host.querySelector(selector) : host)?.textContent?.replace(/\s/g, '')
const button = (label: string) =>
  Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(label))!
const click = (label: string) => act(() => button(label).click())
const agree = () => act(() => host.querySelector<HTMLInputElement>('form input[type=checkbox]')!.click())
const enter = (selector: string, value: string) =>
  act(() => {
    const el = host.querySelector(selector)!
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
const fill = (value: string) => enter('form input:not([type])', value)
async function submit(code: string) {
  enter('input[name=pin]', code)
  await act(async () => {
    host.querySelector('form')!.requestSubmit()
  })
}

it('conserve la référence d’origine dans les bénéfices des dossiers encore à compléter', () => {
  const p = fixture('profits')
  p.state.transfers[1].externalRef = 'HIST-01'
  p.state.finance.privateTerms.a.incomplete = true
  render(p)
  expect(button('À compléter').textContent).toContain('HIST-01')
  click('HIST-01')
  expect(p.go).toHaveBeenCalledWith('advances', 'a')
})

it('relie le dossier repris, sa ventilation et son historique sans changer la référence interne', () => {
  const p = fixture('profits')
  p.state.transfers[1].externalRef = 'HIST-01'
  render(p)
  const summary = Array.from(host.querySelectorAll('summary')).find((s) =>
    s.textContent?.includes('Client A'),
  )!
  expect(summary.textContent).toContain('HIST-01')
  expect(summary.textContent).toContain('TR-A')
  expect(text('section:last-of-type dl')).toContain('HIST-01·TR-A25000GNF')
  click('Retirer')
  fill('50 000')
  expect(text('form dl')).toContain('HIST-01·TR-A15000GNFTR-B35000GNF')
  expect(p.run).not.toHaveBeenCalled()
  expect(p.state.transfers[1].ref).toBe('TR-A')
})

it('prévisualise les deux prélèvements par ancienneté puis ne confirme que le montant global au PIN', async () => {
  const p = fixture('profits')
  render(p)
  click('Retirer')
  fill('50 000')
  expect(text('form dl')).toContain('TR-A15000GNFTR-B35000GNF')
  expect(text('form dl')).toContain('Bénéficesrestants25000GNF')
  expect(text('form dl')).toContain('Caisseaprèsremise32925000GNF')
  expect(button('Confirmer le retrait').disabled).toBe(true)
  agree()
  await submit('12345')
  expect(p.run).not.toHaveBeenCalled()
  await submit(pin)
  expect(p.run).toHaveBeenCalledExactlyOnceWith('withdrawProfit', { amount: 50_000, pin })
  expect(text('[role=status]')).toContain('50000GNF')
  expect(host.querySelector('dialog')).toBeNull()
})

it('limite le retrait aux bénéfices disponibles et redemande l’accord si le montant change', async () => {
  const p = fixture('profits')
  render(p)
  click('Retirer')
  click('Tout retirer')
  expect(text('form dl')).toContain('Bénéficesrestants0GNF')
  agree()
  for (const value of ['75001', '0', '-1', '12,50']) {
    fill(value)
    expect(text('[role=alert]')).toContain('75000GNF')
    expect(button('Confirmer le retrait').disabled).toBe(true)
    await submit(pin)
  }
  fill('15000')
  expect(text('form dl')).not.toContain('TR-B')
  expect(button('Confirmer le retrait').disabled).toBe(true)
  agree()
  render({ ...p, state: { ...p.state, privateRevision: 3 } })
  expect(text('[role=alert]')).toContain('donnéesontchangé')
  expect(host.querySelector('[name=pin]')).toBeNull()
  expect(p.run).not.toHaveBeenCalled()
})

it('limite la remise à l’ordre ouvert, laisse 20 millions réservés et permet de reprendre après un PIN refusé', async () => {
  const p = fixture('orders', 'order')
  p.run.mockRejectedValueOnce(new Error('PIN refusé'))
  render(p)
  click('Remettre des fonds')
  expect(text('form')).toContain('Destinatairevérifié')
  fill('30000001')
  expect(text('[role=alert]')).toContain('30000000GNF')
  expect(button('Confirmer la remise').disabled).toBe(true)
  fill('10000000')
  expect(text('form dl')).toContain('Resteréservé20000000GNF')
  expect(text('form dl')).toContain('Caisseaprèsremise22975000GNF')
  agree()
  await submit('111111')
  expect(text('[role=alert]')).toContain('PINrefusé')
  expect(host.querySelector<HTMLInputElement>('[name=pin]')?.value).toBe('')
  expect(text('form dl')).toContain('Resteréservé20000000GNF')
  await submit(pin)
  expect(p.run).toHaveBeenCalledTimes(2)
  expect(p.run).toHaveBeenLastCalledWith('orderDeliver', { id: 'order', amount: 10_000_000, pin })
  expect(text('[role=status]')).toContain('10000000GNF')
  expect(host.querySelector('form')).toBeNull()
})

it('interdit toute remise depuis un ordre étranger, annulé ou soldé', () => {
  const p = fixture('orders', 'étranger')
  render(p)
  expect(text('[role=alert]')).toContain('Ordreindisponible')
  expect(host.querySelector('dialog')).toBeNull()
  for (const patch of [{ cancelled: true }, { sent: 30_000_000 }]) {
    render({
      ...p,
      selected: 'order',
      state: { ...p.state, orders: [{ ...p.state.orders[0], ...patch }] },
    })
    expect(button('Remettre des fonds')).toBeUndefined()
  }
  expect(p.run).not.toHaveBeenCalled()
})

it('enregistre un taux privé décimal et permet de suivre de nouveau le taux entreprise', async () => {
  const p = fixture('rates')
  render(p)
  expect(button('Enregistrer le taux').disabled).toBe(true)
  fill('0')
  expect(button('Enregistrer le taux').disabled).toBe(true)
  fill('16,3')
  expect(text()).toContain('entraîneruneperte')
  fill('16,75')
  await submit(pin)
  expect(p.run).toHaveBeenCalledExactlyOnceWith('setClientRate', { rate: 16.75, pin })
  expect(text('[role=status]')).toContain('Tauxpardéfautenregistré')
  agree()
  expect(host.querySelector('form input:not([type])')).toBeNull()
  await submit(pin)
  expect(p.run).toHaveBeenLastCalledWith('setClientRate', { rate: null, pin })
})

it('filtre les écritures privées et masque les montants du journal, des détails et des historiques', () => {
  const p = fixture('cash')
  render(p)
  expect(text()).toContain('32975000GNF')
  expect(text()).toContain('175000GNF')
  enter('select', 'private')
  expect(text()).not.toContain('TR-A')
  expect(text()).toContain('PRV-01')
  click('PRV-01')
  expect(p.go).toHaveBeenCalledWith('profits', undefined)
  enter('select', 'company')
  expect(text()).toContain('TR-A')
  expect(text()).not.toContain('PRV-01')
  for (const page of ['cash', 'profits', 'orders']) {
    render({ ...p, hidden: true, page, selected: page === 'orders' ? 'order' : undefined })
    expect(text()).toContain('••••GNF')
    expect(text()).not.toMatch(/\d(?:GNF|FCFA)/)
  }
})
