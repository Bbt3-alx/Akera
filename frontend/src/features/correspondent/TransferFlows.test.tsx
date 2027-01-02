// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Clients from './Clients'
import Shell from './Shell'
import Transactions from './Transactions'
import Transfer from './Transfer'
import type { Client, ClientReceipt, PrivateTerms } from './finance'
import type { Props, State, Transfer as TransferRow } from './types'

vi.mock('../manager/profileAccess', () => ({ useManagerProfile: () => ({ theme: 'light' }) }))
vi.mock('../security/hooks', () => ({ useTransactionPinStatus: () => ({ data: { configured: true } }) }))

const client: Client = {
  id: 'first',
  name: 'Ibrahim Sylla',
  phone: '+224 600 000 001',
  debt: 19_900_000,
  address: '',
  notes: '',
  unresolved: [],
}
const other: Client = { ...client, id: 'second', phone: '+224 600 000 002', debt: 2_000_000 }
const transfer: TransferRow = {
  id: 'one',
  ref: 'TR-001',
  client: client.name,
  beneficiary: 'Aminata Camara',
  at: '2026-01-01T00:00:00.000Z',
  total: 1_000_000,
  initial: 1_000_000,
  paid: 400_000,
  rate: 16.4,
  companyShare: 16_400_000,
  held: 0,
  history: [],
  status: 'partial',
  previous: 0,
  advance: true,
  canReveal: true,
  correspondentId: 'moussa',
}
const terms: PrivateTerms = {
  clientId: client.id,
  fixed: transfer.total,
  currency: 'FCFA',
  rate: 16.5,
  gross: 16_500_000,
  repaid: 5_000_000,
  debt: 11_500_000,
  refund: 0,
  potential: 100_000,
  earned: 30_303,
  available: 30_303,
  pending: 1,
  withdrawn: 0,
  allocated: 0,
  covered: 0,
  recovered: 0,
  loss: 0,
  incomplete: false,
}
const pin = '123456'
function fixture(page: string, selected?: string) {
  const state: State = {
    companyId: 'company',
    userId: 'user',
    companyName: 'MDA Transfert',
    name: 'Moussa',
    memberId: 'moussa',
    revision: 1,
    privateRevision: 1,
    fixedRate: true,
    clientRate: 16.5,
    settings: { rate: 16.4, roundGNF: 1, roundFCFA: 1 },
    transfers: [
      { ...transfer, id: 'three', ref: 'TR-003', at: '2026-01-03T00:00:00.000Z' },
      { ...transfer, id: 'two', ref: 'TR-002', at: '2026-01-02T00:00:00.000Z' },
      { ...transfer },
    ],
    advances: [
      {
        id: 'A',
        transferId: 'one',
        correspondentId: 'moussa',
        client: client.name,
        at: transfer.at,
        due: 8_200_000,
      },
    ],
    payments: [],
    orders: [],
    refunds: [],
    held: 0,
    available: 0,
    locked: 0,
    refund: 0,
    journal: [],
    finance: {
      clients: [structuredClone(client), structuredClone(other)],
      receipts: [],
      movements: [],
      privateTerms: {
        one: { ...terms },
        two: { ...terms, debt: 8_400_000 },
        three: { ...terms, debt: 2_000_000, clientId: other.id },
      },
      available: 2_000_000,
      pending: 1,
      physical: 2_000_000,
      privateCash: 2_000_000,
      debt: client.debt + other.debt,
      incomplete: 0,
    },
    team: { members: [] },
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
    refresh: vi.fn().mockResolvedValue(state),
  } satisfies Props
}
let host: HTMLDivElement, root: Root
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
const render = (p: Props) =>
  act(() =>
    root.render(
      p.page === 'new' ? (
        <Transfer {...p} />
      ) : p.page === 'transactions' ? (
        <Transactions {...p} />
      ) : (
        <Clients {...p} />
      ),
    ),
  )
const click = (selector: string) => act(() => node(selector).click())
const button = (label: string) =>
  Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes(label))!
const choose = (label: string) => act(() => button(label).click())
const text = (selector: string) => node(selector).textContent?.replace(/\s/g, '')
const enter = (selector: string, value: string) =>
  act(() => {
    const input = node(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')!.set!.call(input, value)
    input.dispatchEvent(
      new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    )
  })
const submit = async (selector = 'dialog form') =>
  act(async () => {
    host.querySelector<HTMLFormElement>(selector)!.requestSubmit()
  })
const withPin = async () => {
  enter('[name=pin]', pin)
  await submit()
}

it('calcule depuis chaque devise, conserve la saisie et crée une collecte sans fiche', async () => {
  const p = fixture('new')
  p.run.mockResolvedValue({ id: 'one', code: 'TX-00000001', ref: transfer.ref, receiptId: 'receipt' })
  render(p)
  enter('[name=client]', 'Kadi')
  enter('[name=beneficiary]', transfer.beneficiary)
  enter('[name=GNF]', '16500000')
  expect((node('[name=FCFA]') as HTMLInputElement).value.replace(/\s/g, '')).toBe('1000000')
  enter('[name=FCFA]', '1000000')
  expect(text('dl')).toContain('16400000GNF')
  expect(text('dl')).toContain('100000GNF')
  await submit('.akc-transfer')
  expect(p.run).not.toHaveBeenCalled()
  await withPin()
  expect(p.run).toHaveBeenCalledExactlyOnceWith('collectTransfer', {
    pin,
    beneficiary: transfer.beneficiary,
    amount: 1_000_000,
    currency: 'FCFA',
    clientRate: 16.5,
    expectedRate: 16.4,
    coverage: 0,
    acceptLoss: false,
    client: 'Kadi',
    advance: false,
  })
  expect(text('dialog')).toContain('TX-00000001')
  expect(text('dialog')).toContain('Reçudetransfert')
  const closed = { ...transfer, canReveal: false, status: 'paid', paid: transfer.total } as TransferRow
  render({ ...p, state: { ...p.state, transfers: [closed] } })
  expect(text('dialog')).not.toContain('TX-00000001')
  render(p)
  expect(text('dialog')).not.toContain('TX-00000001')
})

it('attend un taux disponible puis demande un accord avant de confirmer le montant fixé', async () => {
  const p = fixture('new', client.id)
  render({ ...p, state: { ...p.state, settings: { ...p.state.settings, rate: 0 } } })
  enter('[name=beneficiary]', transfer.beneficiary)
  enter('[name=GNF]', '16500000')
  expect(button('Vérifier le transfert').disabled).toBe(true)
  expect(text('.akc-transfer')).toContain('Tauxentrepriseindisponible')
  render(p)
  await submit('.akc-transfer')
  expect(node('[name=pin]')).toBeNull()
  expect(text('dialog')).toContain('1000000FCFA')
  choose('Accepter les conditions')
  expect(node('[name=pin]')).not.toBeNull()
  expect(p.run).not.toHaveBeenCalled()
})

it('bloque l’avance sans fiche, puis affiche la dette du bon homonyme sans perdre le montant', async () => {
  const p = fixture('new')
  render(p)
  enter('[name=beneficiary]', transfer.beneficiary)
  enter('[name=GNF]', '16500000')
  choose('Avance client')
  expect(button('Vérifier le transfert').disabled).toBe(true)
  choose('Choisir ou créer')
  choose(other.phone)
  expect(text('.akc-transfer')).toContain('2000000GNF')
  await submit('.akc-transfer')
  expect(text('dialog')).toContain('18500000GNF')
  await withPin()
  expect(p.run).toHaveBeenCalledWith(
    'collectTransfer',
    expect.objectContaining({
      pin,
      advance: true,
      clientId: other.id,
      amount: 16_500_000,
      currency: 'GNF',
    }),
  )
})

it('crée la fiche en cours de saisie sans PIN et reprend le transfert avec le bon client', async () => {
  const p = fixture('new')
  const created = { ...client, id: 'new-client', name: 'Kadi', phone: '+224 600 000 003', debt: 0 }
  p.run.mockImplementationOnce(async () => {
    p.state.finance.clients.push(created)
    return { id: created.id }
  })
  render(p)
  enter('[name=client]', created.name)
  enter('[name=beneficiary]', transfer.beneficiary)
  enter('[name=FCFA]', '1000000')
  choose('Avance client')
  choose('Choisir ou créer')
  choose('Créer une fiche')
  expect(node('[name=pin]')).toBeNull()
  expect(button('Créer la fiche').disabled).toBe(true)
  enter('[name=phone]', created.phone)
  await submit()
  expect(p.run).toHaveBeenCalledExactlyOnceWith('saveClient', {
    name: created.name,
    phone: created.phone,
    address: '',
    notes: '',
  })
  expect(text('.akc-person')).toContain(created.name)
  expect((node('[name=FCFA]') as HTMLInputElement).value).toBe('1000000')
  await submit('.akc-transfer')
  expect(text('dialog')).toContain('16500000GNF')
  await withPin()
  expect(p.run).toHaveBeenLastCalledWith(
    'collectTransfer',
    expect.objectContaining({
      clientId: created.id,
      beneficiary: transfer.beneficiary,
      advance: true,
      amount: 1_000_000,
      pin,
    }),
  )
})

it('efface le PIN refusé, empêche le double envoi et permet une nouvelle saisie', async () => {
  const p = fixture('transactions', 'one')
  p.run.mockRejectedValueOnce(new Error('PIN incorrect.')).mockResolvedValueOnce({ code: 'TX-98765432' })
  render(p)
  choose('Afficher le code')
  enter('[name=pin]', pin)
  await act(async () => {
    const form = host.querySelector<HTMLFormElement>('dialog form')!
    form.requestSubmit()
    form.requestSubmit()
  })
  expect(p.run).toHaveBeenCalledTimes(1)
  expect(text('dialog')).toContain('PINincorrect.')
  expect((node('[name=pin]') as HTMLInputElement).value).toBe('')
  await withPin()
  expect(text('dialog')).toContain('TX-98765432')
  expect(p.run).toHaveBeenCalledTimes(2)
})

it('suspend seulement la fiche dont une ancienne avance reste à identifier', () => {
  const p = fixture('clients')
  p.state.transfers.push({ ...transfer, id: 'legacy', externalRef: 'OLD-241' })
  p.state.finance.clients[0].unresolved = ['OLD-241']
  render(p)
  choose(client.phone)
  expect(button('Encaisser un remboursement')).toBeUndefined()
  choose('À compléter · OLD-241')
  expect(button('Compléter le dossier')).toBeDefined()
  click('[aria-label=Fermer]')
  choose(other.phone)
  expect(button('Encaisser un remboursement')).toBeDefined()
})

it('redemande un accord sur une republication puis sur une perte, sans déplacer le montant fixé', async () => {
  const p = fixture('new', client.id)
  render(p)
  enter('[name=beneficiary]', transfer.beneficiary)
  enter('[name=FCFA]', '1000000')
  await submit('.akc-transfer')
  enter('[name=pin]', pin)
  render({ ...p, state: { ...p.state, revision: 2 } })
  expect(node('[name=pin]')).toBeNull()
  choose('Accepter les conditions')
  expect((node('[name=pin]') as HTMLInputElement).value).toBe('')
  render({ ...p, state: { ...p.state, revision: 3, settings: { ...p.state.settings, rate: 16.6 } } })
  expect(text('dialog')).toContain('Perteàcouvrir100000GNF')
  choose('Accepter les conditions')
  expect(button('Confirmer la collecte').disabled).toBe(true)
  click('dialog [type=checkbox]')
  await withPin()
  expect(p.run).toHaveBeenCalledWith(
    'collectTransfer',
    expect.objectContaining({
      pin,
      expectedRate: 16.6,
      clientRate: 16.5,
      amount: 1_000_000,
      coverage: 100_000,
      acceptLoss: true,
    }),
  )
})

it('garde la page, les filtres et le focus, masque le code puis invalide la consultation après suspension', async () => {
  const p = fixture('transactions')
  p.state.transfers = Array.from({ length: 12 }, (_, i) => ({
    ...transfer,
    id: String(i),
    ref: 'TEST-' + i,
  }))
  p.run.mockResolvedValue({ code: 'TX-12345678', ref: 'TEST-10' })
  render(p)
  enter('[type=search]', 'TEST-')
  choose('Synthèse')
  expect(text('.akc-totals')).toContain('12000000FCFA')
  click('[aria-label="Page suivante"]')
  const row = node('.who')
  row.focus()
  click('.who')
  expect(text('dialog')).toContain('600000FCFA')
  expect(text('dialog')).not.toContain('TX-')
  choose('Afficher le code')
  await withPin()
  expect(p.run).toHaveBeenCalledWith('revealCode', { pin, transferId: '10' })
  expect(text('dialog')).toContain('TX-12345678')
  render({
    ...p,
    state: { ...p.state, transfers: p.state.transfers.map((t) => ({ ...t, status: 'suspended' })) },
  })
  expect(text('dialog')).not.toContain('TX-')
  render(p)
  expect(text('dialog')).not.toContain('TX-')
  expect(node('[name=pin]')).toBeDefined()
  click('[aria-label=Fermer]')
  expect(document.activeElement).toBe(row)
  expect(text('.pagination')).toContain('Page2sur2')
  expect((node('[type=search]') as HTMLInputElement).value).toBe('TEST-')
})

it('interdit le remplacement après versement et avertit du trop-versé avant la demande', async () => {
  const p = fixture('transactions', 'one')
  render(p)
  choose('Correction ou annulation')
  expect(node('option[value=replace]')).toBeNull()
  enter('dialog select', 'amount')
  enter('[name=total]', '350000')
  expect(text('dialog')).toContain('Trop-verséde50000FCFA')
  enter('textarea', 'Montant erroné')
  await withPin()
  expect(p.run).toHaveBeenCalledWith('requestChange', {
    transferId: 'one',
    pin,
    kind: 'amount',
    reason: 'Montant erroné',
    total: 350_000,
  })
})

const cashReceipt: ClientReceipt = {
  id: 'cash',
  ref: 'CLI-001',
  kind: 'cash',
  at: transfer.at,
  transferId: transfer.id,
  transferRef: transfer.ref,
  client: transfer.client,
  beneficiary: transfer.beneficiary,
  total: transfer.total,
  gross: 16_500_000,
  amount: 16_500_000,
  balance: 0,
  allocations: [],
}

it('renvoie vers Mobile Money sans code ni correction et conserve le reçu et la restitution', () => {
  const p = fixture('transactions', 'one')
  p.state.transfers = [
    {
      ...transfer,
      mobileId: 'mm-1',
      advance: false,
      status: 'pending',
      paid: 0,
      history: [{ label: 'Dépôt demandé', actor: 'Moussa', at: transfer.at }],
    },
  ]
  p.state.finance.receipts = [cashReceipt]
  p.state.finance.privateTerms.one = { ...terms, debt: 0, repaid: cashReceipt.amount }
  render(p)
  expect(button('Afficher le code')).toBeUndefined()
  expect(button('Correction ou annulation')).toBeUndefined()
  expect(button('Reçu de transfert')).toBeTruthy()
  expect(node('dialog').textContent).toContain('Dépôt demandé')
  choose('Voir l’opération Mobile Money')
  expect(p.go).toHaveBeenCalledWith('mobileMoney', 'mm-1')

  p.state.transfers[0].status = 'cancelled'
  p.state.finance.privateTerms.one.refund = cashReceipt.amount
  render(p)
  expect(button('Reçu de transfert')).toBeTruthy()
  choose('Restituer')
  expect(button('Confirmer la restitution')).toBeTruthy()
  expect(p.run).not.toHaveBeenCalled()
})

it('conserve le brut encaissé avant et après la restitution intégrale du comptant annulé', () => {
  const p = fixture('transactions', 'one')
  const cancelled: TransferRow = {
    ...transfer,
    advance: false,
    status: 'cancelled',
    initial: 100_000,
    total: 100_000,
    paid: 0,
    held: 1_640_000,
    companyShare: 1_640_000,
    canReveal: false,
  }
  p.state.transfers = [cancelled]
  const cash = { ...cashReceipt, total: cancelled.total, gross: 1_650_000, amount: 1_650_000 }
  p.state.finance.receipts = [cash]
  p.state.finance.privateTerms.one = {
    ...terms,
    gross: 0,
    repaid: cash.amount,
    refund: cash.amount,
    debt: 0,
    potential: 0,
    available: 0,
  }
  render(p)
  expect(text('dialog dl')).toContain('Soldeannulé100000FCFA')
  expect(text('dialog dl')).toContain('Encaissementbrut1650000GNF')
  expect(text('dialog dl')).toContain('Àrestituerauclient1650000GNF')
  expect(text('dialog dl')).not.toContain('Restituéauclient')

  p.state.finance.privateTerms.one.refund = 0
  cancelled.held = 0
  cancelled.companyShare = 0
  p.state.finance.receipts.unshift({ ...cash, id: 'refund', ref: 'CLI-002', kind: 'refund', gross: 0 })
  render(p)
  expect(text('dialog dl')).toContain('Encaissementbrut1650000GNF')
  expect(text('dialog dl')).toContain('Restituéauclient1650000GNF')
  expect(text('dialog dl')).not.toContain('Àrestituerauclient')
  expect(button('Restituer')).toBeUndefined()
  render({ ...p, hidden: true })
  expect(text('dialog dl')).not.toContain('1650000')
  expect(p.run).not.toHaveBeenCalled()
})

it('distingue le reçu initial du comptant corrigé et ne présente pas une avance comme une collecte', () => {
  const p = fixture('transactions', 'one')
  p.state.transfers = [{ ...transfer, advance: false, total: 800_000 }]
  p.state.finance.privateTerms.one = { ...terms, gross: 13_200_000, repaid: 13_200_000, debt: 0 }
  p.state.finance.receipts = [cashReceipt]
  render(p)
  expect(text('dialog dl')).toContain('Encaissementinitial16500000GNF')
  expect(text('dialog dl')).toContain('Encaissementbrut13200000GNF')
  render(fixture('transactions', 'one'))
  expect(text('dialog dl')).toContain('Detteautauxclient16500000GNF')
  expect(text('dialog dl')).not.toContain('Encaissementbrut')
})

it('distingue le montant à rendre de la part entreprise et bloque une restitution non couverte', async () => {
  const p = fixture('transactions', 'one')
  p.state.transfers = [{ ...transfer, status: 'cancelled', canReveal: false }]
  p.state.finance.privateTerms.one.refund = 1_650_000
  p.state.refunds = [
    {
      transferId: 'one',
      id: 'refund',
      amount: 1_640_000,
      paid: 0,
      at: transfer.at,
      correspondentId: 'moussa',
      covered: false,
    },
  ]
  render(p)
  expect(button('Afficher le code')).toBeUndefined()
  choose('Restituer')
  expect(text('dialog')).toContain('1650000GNF')
  expect(text('dialog')).toContain('Partprivée10000GNF')
  expect(button('Confirmer la restitution').disabled).toBe(true)
  render({ ...p, state: { ...p.state, refunds: [{ ...p.state.refunds[0], covered: true }] } })
  click('dialog [type=checkbox]')
  await withPin()
  expect(p.run).toHaveBeenCalledWith('refundTransfer', { transferId: transfer.id, pin })
})

it('répartit sur les deux plus anciennes avances de la fiche et refuse un excès manuel', async () => {
  const p = fixture('clients', client.id)
  // Dates identiques dans le registre repris, du plus récent au plus ancien.
  p.state.transfers[1].at = transfer.at
  render(p)
  choose('Encaisser un remboursement')
  enter('[name=amount]', '12000000')
  expect(text('dialog')).toContain('Affecté11500000GNF')
  expect(text('dialog')).toContain('Affecté500000GNF')
  expect(text('dialog')).toContain('Detteaprèsencaissement7900000GNF')
  choose('Modifier')
  expect(node('[name=amount-three]')).toBeNull()
  enter('[name=amount-one]', '12000000')
  expect(button('Confirmer l’encaissement').disabled).toBe(true)
  choose('Par ancienneté')
  await withPin()
  expect(p.run).toHaveBeenCalledWith('repayAdvance', {
    transferId: 'one',
    pin,
    amount: 12_000_000,
    allocations: [
      { transferId: 'one', amount: 11_500_000 },
      { transferId: 'two', amount: 500_000 },
    ],
  })
})

it('permet un apport et une affectation de bénéfices sans doubler la part entreprise', async () => {
  const p = fixture('advances', 'one')
  p.state.advances[0].unrecoverable = true
  render(p)
  choose('Couvrir l’impayé')
  enter('[name=profit]', '2000000')
  expect(text('dialog')).toContain('Apportpersonnelenespèces6200000GNF')
  await withPin()
  expect(p.run).toHaveBeenCalledWith('coverAdvance', {
    transferId: 'one',
    pin,
    amount: 8_200_000,
    profit: 2_000_000,
  })
})

it('distingue la couverture de la part entreprise du remboursement tardif du client', () => {
  const p = fixture('advances')
  Object.assign(p.state.advances[0], { unrecoverable: true, due: 0 })
  const terms = p.state.finance.privateTerms.one
  Object.assign(terms, { covered: 8_200_000, repaid: 8_250_000, debt: 8_250_000 })
  render(p)
  enter('select[aria-label="Filtrer les dossiers"]', 'default')
  expect(text('.akc-index-line')).toContain('Impayésignalé')
  choose(transfer.ref)
  expect(text('dialog')).toContain('Impayésignalé')
  expect(button('Couvrir l’impayé')).toBeUndefined()
  expect(button('Encaisser un remboursement')).toBeDefined()

  Object.assign(terms, { repaid: terms.gross, debt: 0, recovered: 8_200_000 })
  render(p)
  expect(node('.akc-index-line')).toBeNull()
  expect(text('dialog')).toContain('Impayérégularisé')
  expect(text('dialog')).not.toContain('Impayésignalé')
  expect(button('Encaisser un remboursement')).toBeUndefined()
  click('dialog [aria-label="Fermer"]')
  choose('Effacer les filtres')
  expect(button(transfer.ref).textContent).toContain('Impayé régularisé')
  expect(p.state.advances[0].unrecoverable).toBe(true)
  expect(p.run).not.toHaveBeenCalled()
})

it('ne présente pas un impayé comme régularisé quand la dette client est inconnue', () => {
  const p = fixture('advances')
  Object.assign(p.state.advances[0], { unrecoverable: true, due: 0 })
  delete p.state.finance.privateTerms.one
  render(p)
  enter('select[aria-label="Filtrer les dossiers"]', 'default')
  expect(button(transfer.ref).textContent).toContain('À compléter')
  expect(button(transfer.ref).textContent).not.toContain('Impayé régularisé')
})

it('ne déduit ni le brut ni les retraits privés des chiffres de reprise', async () => {
  const p = fixture('advances', 'one')
  delete p.state.finance.privateTerms.one
  render(p)
  choose('Compléter le dossier')
  expect((node('[name=gross]') as HTMLInputElement).value).toBe('')
  expect((node('[name=withdrawn]') as HTMLInputElement).value).toBe('')
  choose('Choisir ou créer')
  choose(client.phone)
  enter('[name=clientRate]', '16,5')
  enter('[name=gross]', '16500000')
  enter('[name=repaid]', '0')
  click('dialog [type=checkbox]')
  await withPin()
  expect(p.run).toHaveBeenCalledWith('reconcileTransfer', {
    transferId: 'one',
    clientId: client.id,
    pin,
    reference: 'TR-001',
    clientRate: 16.5,
    gross: 16_500_000,
    repaid: 0,
  })
})

it('ramène le focus à la ligne après le code, même si le montant a ouvert la fiche', async () => {
  const p = fixture('transactions')
  p.run.mockResolvedValue({ code: 'TX-12345678' })
  render(p)
  enter('[type=search]', 'TR-002')
  const row = node('tbody .who')
  click('tbody .num')
  choose('Afficher le code')
  expect(document.activeElement).toBe(node('[name=pin]'))
  await withPin()
  expect(document.activeElement).toBe(button('Copier'))
  click('dialog .akm-back')
  expect(document.activeElement).toBe(button('Afficher le code'))
  choose('Afficher le code')
  await withPin()
  node('dialog [aria-label=Fermer]').focus()
  click('dialog [aria-label=Fermer]')
  expect(document.activeElement).toBe(row)
  expect((node('[type=search]') as HTMLInputElement).value).toBe('TR-002')
  expect(node('dialog')).toBeNull()
})

it('revient au filtre quand la transaction ouverte ne fait plus partie des résultats', () => {
  const p = fixture('transactions')
  render(p)
  enter('[aria-label="État"]', 'partial')
  click('tbody .status')
  render({
    ...p,
    state: { ...p.state, transfers: p.state.transfers.map((t) => ({ ...t, status: 'paid' })) },
  })
  click('dialog [aria-label=Fermer]')
  expect(document.activeElement).toBe(node('[type=search]'))
})

it('place le curseur dans la recherche après ouverture du dialogue, au clic et par Ctrl+K', () => {
  const p = fixture('transactions')
  // Reproduit le choix du premier bouton par showModal dans le navigateur.
  const open = vi.spyOn(HTMLDialogElement.prototype, 'showModal').mockImplementation(function (
    this: HTMLDialogElement,
  ) {
    this.open = true
    this.querySelector('button')?.focus()
  })
  const user = { id: 'user', firstName: 'Moussa', lastName: 'Diallo', email: 'm@example.test', isVerified: true }
  act(() => root.render(<Shell {...p} user={user} notice="" />))
  const trigger = node('[aria-label="Rechercher dans Akera"]')
  trigger.focus()
  act(() => trigger.click())
  expect(document.activeElement).toBe(node('dialog.sheet.center .akm-finder [role=combobox]'))
  click('dialog [aria-label=Fermer]')
  expect(document.activeElement).toBe(trigger)
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))
  })
  expect(document.activeElement).toBe(node('dialog.sheet.center .akm-finder [role=combobox]'))
  open.mockRestore()
})

it('parcourt les transferts dans la recherche centrée et ouvre le résultat sélectionné', () => {
  const p = fixture('transactions')
  const user = { id: 'user', firstName: 'Moussa', lastName: 'Diallo', email: 'm@example.test', isVerified: true }
  act(() => root.render(<Shell {...p} user={user} notice="" />))
  click('button[aria-label="Rechercher dans Akera"]')
  const input = node('dialog.sheet.center [role=combobox]')
  const selected = () => node('dialog [role=option][aria-selected=true]')
  const press = (key: string) =>
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    })
  expect(input.getAttribute('aria-expanded')).toBe('false')
  enter('dialog input', 'TR-00')
  expect(host.querySelectorAll('dialog [role=option]')).toHaveLength(3)
  expect(selected().textContent).toContain('TR-003')
  press('ArrowDown')
  expect(document.activeElement).toBe(input)
  expect(selected().textContent).toContain('TR-002')
  expect(input.getAttribute('aria-activedescendant')).toBe(selected().id)
  press('Enter')
  expect(p.go).toHaveBeenCalledExactlyOnceWith('transactions', 'two')
  expect(host.querySelector('dialog')).toBeNull()
})

it('consomme Entrée dans la recherche pour ne pas activer aussi le bouton de retour du focus', () => {
  const p = fixture('transactions')
  const user = { id: 'user', firstName: 'Moussa', lastName: 'Diallo', email: 'm@example.test', isVerified: true }
  act(() => root.render(<Shell {...p} user={user} notice="" />))
  const mask = node('[aria-label="Masquer les soldes"]')
  mask.focus()
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))
  })
  enter('dialog input', 'Caisse')
  const key = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, bubbles: true })
  act(() => {
    node('dialog input').dispatchEvent(key)
  })
  expect(key.defaultPrevented).toBe(true)
  expect(p.go).toHaveBeenCalledExactlyOnceWith('cash', undefined)
  expect(document.activeElement).toBe(mask)
  expect(p.toggleHidden).not.toHaveBeenCalled()
})
