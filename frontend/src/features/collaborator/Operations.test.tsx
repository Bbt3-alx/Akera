/// <reference types="node" />
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { URL as NodeURL } from 'node:url'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Operations from './Operations'
import type { OperationProps, Permission, State, Transfer } from './types'

const at = '2026-10-08T10:00:00.000Z'
const pin = '123456'
const code = 'FAUX-0592'
const transfer: Transfer = {
  id: 'own',
  ref: 'TR-1',
  at,
  client: 'Mamadou',
  beneficiary: 'A. Diallo',
  status: 'pending',
  rate: 16.5,
  total: 1_000_000,
  paid: 0,
  advance: false,
  gross: 16_500_000,
  repaid: 16_500_000,
  debt: 0,
  reported: false,
  canReveal: true,
  canCorrect: true,
  canReport: false,
  history: [],
}
const all: Permission[] = ['transfer', 'rate', 'advance', 'repay', 'reports', 'order']
function fixture(page: OperationProps['page'], permissions: Permission[], selected?: string) {
  const state: State = {
    userId: 'user',
    memberId: 'member',
    companyId: 'company',
    name: 'Aïssatou',
    ownerName: 'Moussa',
    companyName: 'Fictive',
    permissions,
    revision: 4,
    privateRevision: 5,
    clientRate: 16.5,
    settings: { roundGNF: 1, roundFCFA: 100 },
    orders: [],
    activity: [],
    receipts: [],
    clients: [
      { id: 'a', name: 'Mamadou', phone: '600 00 00 01', debt: 19_900_000, unresolved: false },
      { id: 'b', name: 'Mamadou', phone: '600 00 00 02', debt: 5_000_000, unresolved: false },
    ],
    debts: [
      { clientId: 'a', transferId: 'old', ref: 'AV-1', debt: 11_500_000, at },
      { clientId: 'b', transferId: 'other', ref: 'AV-2', debt: 5_000_000, at },
      {
        clientId: 'a',
        transferId: 'recent',
        ref: 'AV-3',
        debt: 8_400_000,
        at: '2026-10-09T11:00:00.000Z',
      },
    ],
    transfers: [{ ...transfer }],
  }
  return {
    state,
    page,
    selected,
    hidden: false,
    pending: false,
    close: vi.fn(),
    navigate: vi.fn(),
    run: vi.fn().mockResolvedValue({}),
    receipt: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn().mockResolvedValue(state),
  } satisfies OperationProps
}

let root: Root
let host: HTMLDivElement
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
const render = (context: OperationProps) => act(() => root.render(<Operations {...context} />))
const content = (selector = '') =>
  (selector ? host.querySelector(selector) : host)?.textContent?.replace(/\s/g, '')
const input = (name: string) => host.querySelector<HTMLInputElement>('[name="' + name + '"]')!
const button = (label: string) =>
  Array.from(host.querySelectorAll('button')).find((el) => el.textContent?.includes(label))!
const click = async (label: string) =>
  act(async () => {
    button(label).click()
  })
const enter = (name: string, value: string) =>
  act(() => {
    const el = name === 'search' ? host.querySelector('input[type=search]')! : input(name)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
async function sign(label: string) {
  enter('pin', pin)
  await click(label)
}
function cashForm() {
  enter('client', 'Mamadou')
  enter('beneficiary', 'A. Diallo')
  enter('FCFA', '1 000 000')
}

it.each(['transfer', 'advance', 'simulate', 'repay', 'clients'] as const)(
  'refuse la saisie directe %s avec Rapports seul',
  (page) => {
    const props = fixture(page, ['reports'])
    render(props)
    expect(content()).toContain('plusaccès')
    expect(host.querySelector('input')).toBeNull()
    expect(props.run).not.toHaveBeenCalled()
  },
)

it('simule dans les deux sens avec Taux seul, sans identité, PIN, collecte ni information privée', () => {
  const props = fixture('simulate', ['rate'])
  render(props)
  enter('FCFA', '1000000')
  expect(input('GNF').value.replace(/\s/g, '')).toBe('16500000')
  enter('clientRate', '16,45')
  expect(input('GNF').value.replace(/\s/g, '')).toBe('16450000')
  enter('GNF', '16449999')
  expect(input('FCFA').value.replace(/\s/g, '')).toBe('999900')
  enter('GNF', '0')
  expect(input('FCFA').value).toBe('')
  expect(content()).toContain('Simulation')
  expect(content()).not.toMatch(/marge|entreprise|bénéfice|perte|confirmer/i)
  expect(
    host.querySelector(
      'input[name=client], input[name=beneficiary], input[name=pin], button[type=submit]',
    ),
  ).toBeNull()
  expect(props.run).not.toHaveBeenCalled()
  expect(props.refresh).not.toHaveBeenCalled()
})

it('laisse le nom long se répartir sur plusieurs lignes en préservant le libellé du récapitulatif', async () => {
  const styles = document.createElement('style')
  const source = new NodeURL('./operations.css', import.meta.url)
  styles.textContent = readFileSync(source, 'utf8')
  host.className = 'akm akc local-desk'
  document.head.append(styles)
  try {
    render(fixture('transfer', ['transfer']))
    cashForm()
    const beneficiary =
      'Mariama Fictive Camara Diallo au nom exceptionnellement long de la recette locale'
    enter('beneficiary', beneficiary)
    await click('Vérifier le transfert')
    const label = [...host.querySelectorAll('dialog dt')].find(
      (el) => el.textContent === 'Bénéficiaire',
    )!
    expect(label.nextElementSibling?.textContent).toBe(beneficiary)
    expect(getComputedStyle(label).flexShrink).toBe('0')
    expect(getComputedStyle(label).overflowWrap).toBe('normal')
  } finally {
    styles.remove()
  }
})

it('préserve le taux verrouillé, les noms longs et la collecte unique au comptant', async () => {
  const props = fixture('transfer', ['transfer'])
  const long = 'A. Diallo '.repeat(10).trim()
  props.run.mockResolvedValue({ id: 'own', ref: 'TR-1', code, receiptId: 'receipt-1' })
  render(props)
  expect(input('clientRate').readOnly).toBe(true)
  expect(button('Avance client')).toBeUndefined()
  expect(button('fiche client')).toBeUndefined()
  cashForm()
  enter('beneficiary', long)
  await click('Vérifier le transfert')
  expect(content('dialog')).toContain(long.replace(/\s/g, ''))
  expect(content('dialog')).toContain('16500000GNF')
  enter('pin', pin)
  const submit = button('Confirmer le transfert')
  await act(async () => {
    submit.click()
    submit.click()
  })
  expect(props.run).toHaveBeenCalledTimes(1)
  expect(props.run).toHaveBeenCalledWith('collectTransfer', {
    amount: 1_000_000,
    currency: 'FCFA',
    client: 'Mamadou',
    beneficiary: long,
    advance: false,
    clientRate: 16.5,
    pin,
  })
  expect(content()).toContain(code)
  await click('Reçu de transfert')
  expect(props.receipt).toHaveBeenCalledWith('receipt-1')
  render({ ...props, hidden: true })
  render(props)
  expect(content()).not.toContain(code)
  await click('Voir le transfert')
  expect(props.navigate).toHaveBeenCalledWith('detail', 'own')
})

it('la création d’une fiche seule ne modifie pas le devis, mais republier le taux impose une relecture', async () => {
  const props = fixture('transfer', ['transfer'])
  props.state.offerVersion = 'offre1'
  render(props)
  cashForm()
  props.state = { ...props.state, privateRevision: 6 }
  props.refresh.mockResolvedValue(props.state)
  render(props)
  await click('Vérifier le transfert')
  expect(input('pin')).toBeTruthy()
  props.state = { ...props.state, offerVersion: 'offre2' }
  render(props)
  expect(input('pin')).toBeNull()
  await click('Accepter les conditions')
  expect(input('pin')).toBeTruthy()
  expect(props.run).not.toHaveBeenCalled()
})

it('demande un accord renouvelé si le taux change, avant tout PIN', async () => {
  const props = fixture('transfer', ['transfer'])
  render(props)
  cashForm()
  props.state = { ...props.state, revision: 5, clientRate: 16.6 }
  props.refresh.mockResolvedValue(props.state)
  render(props)
  await click('Vérifier le transfert')
  expect(content('dialog')).toContain('16500000GNF')
  expect(content('dialog')).toContain('16600000GNF')
  expect(input('pin')).toBeNull()
  await click('Accepter les conditions')
  expect(content('dialog')).toContain('Tauxclient16,6')
  expect(input('pin')).toBeTruthy()
  expect(props.run).not.toHaveBeenCalled()
})

it('conserve le taux ajusté pour une seule opération et efface le PIN après un refus', async () => {
  const props = fixture('transfer', ['transfer', 'rate'])
  props.run.mockRejectedValue(new Error('Ce taux nécessite l’intervention de votre correspondant.'))
  render(props)
  cashForm()
  enter('clientRate', '16,45')
  await click('Vérifier le transfert')
  await sign('Confirmer le transfert')
  expect(input('pin').value).toBe('')
  expect(content('dialog')).toContain('Cetauxnécessite')
  expect(props.run.mock.calls[0][1]).toMatchObject({ clientRate: 16.45 })
  expect(props.run.mock.calls[0][1]).not.toHaveProperty('acceptLoss')
  render({ ...props, page: 'simulate' })
  render(props)
  expect(input('clientRate').value).toBe('16,5')
  expect(input('FCFA').value).toBe('')
})

it('permet une avance sans Transfert et impose une fiche avant signature', async () => {
  const props = fixture('advance', ['advance'])
  props.state.transfers[0] = {
    ...transfer,
    advance: true,
    repaid: 0,
    debt: 5_000_000,
    gross: 5_000_000,
  }
  props.run.mockResolvedValue({ id: 'own', ref: 'TR-1', receiptId: 'av-1', code })
  render(props)
  expect(button('Au comptant')).toBeUndefined()
  enter('GNF', '5000000')
  enter('beneficiary', 'A. Diallo')
  expect(button('Vérifier l’avance').disabled).toBe(true)
  await click('Choisir ou créer une fiche')
  enter('search', '600000002')
  expect(button('600 00 00 01')).toBeUndefined()
  await click('600 00 00 02')
  await click('Vérifier l’avance')
  expect(content('dialog')).toContain('Detteaprèsavance10000000GNF')
  await sign('Confirmer l’avance')
  expect(props.run).toHaveBeenCalledWith('collectTransfer', {
    amount: 5_000_000,
    currency: 'GNF',
    client: 'Mamadou',
    clientId: 'b',
    beneficiary: 'A. Diallo',
    advance: true,
    clientRate: 16.5,
    pin,
  })
  expect(content()).toContain(code)
  await click('Attestation d’avance')
  expect(props.receipt).toHaveBeenCalledWith('av-1')
})

it('crée une fiche au nom et au téléphone depuis la saisie mixte, sans modifier les autres clients', async () => {
  const props = fixture('transfer', ['transfer', 'advance'])
  props.run.mockResolvedValue({ id: 'new' })
  render(props)
  enter('client', 'Client fictif')
  await click('Avance client')
  await click('Choisir ou créer une fiche')
  await click('Créer une fiche client')
  expect(input('name').value).toBe('Client fictif')
  expect(button('Créer la fiche').disabled).toBe(true)
  enter('phone', '+224 600 11 22 33')
  await click('Créer la fiche')
  expect(props.run).toHaveBeenCalledWith('saveClient', {
    name: 'Client fictif',
    phone: '+224 600 11 22 33',
  })
})

it('répartit par ancienneté entre avances du même client et refuse l’excès ou les répartitions invalides', async () => {
  const props = fixture('repay', ['repay'], 'a')
  props.run.mockResolvedValue({ receiptId: 'payment' })
  render(props)
  expect(content('dialog')).not.toContain('AV-2')
  expect(button('Nouvelle avance')).toBeUndefined()
  enter('amount', '19900001')
  expect(button('Confirmer l’encaissement').disabled).toBe(true)
  enter('amount', '12000000')
  expect(content('dialog')).toContain('Affecté11500000GNF')
  expect(content('dialog')).toContain('Affecté500000GNF')
  expect(content('dialog')).toContain('Detteaprèsversement7900000GNF')
  await click('Modifier')
  enter('part-old', '11500001')
  expect(button('Confirmer l’encaissement').disabled).toBe(true)
  enter('part-old', '10000000')
  expect(button('Confirmer l’encaissement').disabled).toBe(true)
  enter('part-recent', '2000000')
  await sign('Confirmer l’encaissement')
  expect(props.run).toHaveBeenCalledWith('repayAdvance', {
    transferId: 'old',
    amount: 12_000_000,
    pin,
    allocations: [
      { transferId: 'old', amount: 10_000_000 },
      { transferId: 'recent', amount: 2_000_000 },
    ],
  })
  await click('Reçu de remboursement')
  expect(props.receipt).toHaveBeenCalledWith('payment')
})

it('bloque les avances ambiguës jusqu’à actualisation sans permettre un rattachement', async () => {
  const props = fixture('repay', all, 'b')
  props.state.clients[1].unresolved = true
  render(props)
  expect(content('dialog')).toContain('DemandezàMoussa')
  expect(input('amount')).toBeNull()
  await click('Actualiser les avances')
  expect(props.refresh).toHaveBeenCalledTimes(1)
  expect(props.run).not.toHaveBeenCalled()
  props.state.clients[1].unresolved = false
  render(props)
  enter('amount', '2000000')
  expect(content('dialog')).toContain('Detteaprèsversement3000000GNF')
  render({ ...props, hidden: true })
  expect(input('amount')).toBeNull()
  expect(content('dialog')).not.toContain('5000000')
})

it.each([false, true])(
  'retrouve le code initial avec PIN et rend le focus à la ligne (avance %s)',
  async (advance) => {
    const props = fixture('detail', [advance ? 'advance' : 'transfer'], 'own')
    props.state.transfers[0].advance = advance
    props.run.mockResolvedValue({ code })
    const trigger = document.createElement('button')
    host.before(trigger)
    trigger.focus()
    render(props)
    await click('Afficher le code')
    expect(document.activeElement).toBe(input('pin'))
    await sign('Afficher le code')
    expect(props.run).toHaveBeenCalledWith('revealCode', { transferId: 'own', pin })
    expect(content()).toContain(code)
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label=Fermer]')!.click())
    expect(props.close).toHaveBeenCalled()
    act(() => root.render(null))
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
    render(props)
    expect(content()).not.toContain(code)
    await click('Afficher le code')
    await click('Retour')
    expect(document.activeElement).toBe(button('Afficher le code'))
  },
)

it('redirige les dépôts personnels vers Mobile Money sans code ni correction, selon le droit', async () => {
  const props = fixture('detail', ['transfer'], 'own')
  props.state.transfers[0].mobileId = 'mm-1'
  props.state.transfers[0].history = [{ label: 'Dépôt demandé', actor: 'Awa', at }]
  render(props)
  expect(button('Afficher le code')).toBeUndefined()
  expect(button('Corriger une faute')).toBeUndefined()
  expect(content()).toContain('Dépôtdemandé')
  await click('Voir l’opération Mobile Money')
  expect(props.navigate).toHaveBeenCalledWith('mobileMoney', 'mm-1')
  props.state.permissions = ['reports']
  render(props)
  expect(button('Voir l’opération Mobile Money')).toBeUndefined()
  expect(props.run).not.toHaveBeenCalled()
})

it('retire le code dès le masquage, la suspension ou la perte du droit', async () => {
  const props = fixture('detail', ['transfer'], 'own')
  props.run.mockResolvedValue({ code })
  render(props)
  await click('Afficher le code')
  await sign('Afficher le code')
  expect(content()).toContain(code)
  render({ ...props, hidden: true })
  render(props)
  expect(content()).not.toContain(code)
  props.state.transfers[0].status = 'suspended'
  render(props)
  expect(button('Afficher le code')).toBeUndefined()
  props.state.transfers[0].status = 'pending'
  props.state.permissions = ['reports']
  render(props)
  expect(button('Afficher le code')).toBeUndefined()
})

it('limite la correction au nom de la même personne avant le premier versement', async () => {
  const props = fixture('detail', all, 'own')
  render(props)
  expect(content()).not.toMatch(/remplacer|annuler|corrigerlemontant|couvrir/i)
  await click('Corriger une faute')
  enter('beneficiary', 'Aïssatou Diallo')
  expect(button('Confirmer la correction').disabled).toBe(true)
  enter('reason', 'Prénom incomplet')
  await sign('Confirmer la correction')
  expect(props.run).toHaveBeenCalledWith('requestChange', {
    transferId: 'own',
    kind: 'name',
    beneficiary: 'Aïssatou Diallo',
    reason: 'Prénom incomplet',
    pin,
  })
  props.state.transfers[0] = { ...transfer, paid: 100, status: 'partial' }
  render(props)
  expect(button('Corriger une faute')).toBeUndefined()
  expect(button('Afficher le code')).toBeTruthy()
})

it('signale sa propre avance, sans couverture, et affiche la dette soldée après remboursement', async () => {
  const props = fixture('detail', ['advance'], 'own')
  props.state.transfers[0] = {
    ...transfer,
    advance: true,
    canReport: true,
    debt: 5_000_000,
    repaid: 0,
  }
  render(props)
  const invalid = vi.fn()
  const submitted = vi.fn()
  host.addEventListener('invalid', invalid, true)
  host.addEventListener('submit', submitted, true)
  await click('Signaler un impayé')
  expect(document.activeElement).toBe(input('pin'))
  expect(input('pin').value).toBe('')
  expect(invalid).not.toHaveBeenCalled()
  expect(submitted).not.toHaveBeenCalled()
  expect(props.run).not.toHaveBeenCalled()
  expect(host.querySelector('[role=alert]')).toBeNull()
  await sign('Confirmer le signalement')
  expect(props.run).toHaveBeenCalledWith('reportDefault', { transferId: 'own', pin })
  props.state.transfers[0] = {
    ...props.state.transfers[0],
    reported: false,
    debt: 0,
    repaid: 5_000_000,
  }
  render(props)
  expect(content('dl')).toContain('Dettesoldée')
  expect(content()).not.toContain('Ladetteresteouverte')
  expect(content('dl')).not.toContain('Impayésignalé')
  expect(button('Signaler un impayé')).toBeUndefined()
  expect(button('Couvrir')).toBeUndefined()
})

it('masque le taux et les deux montants dans une correction historique', () => {
  const props = fixture('detail', all, 'own')
  props.state.transfers[0].history = [
    { actor: 'Gestionnaire', at, label: 'Montant corrigé · 1000000 → 950000 FCFA' },
  ]
  render({ ...props, hidden: true })
  expect(content()).not.toMatch(/1000000|950000|16,5/)
  render(props)
  expect(content()).toContain('1000000→950000FCFA')
})

it('conserve l’encaissement historique et la décision après annulation sans restituer de fonds', () => {
  const props = fixture('detail', all, 'own')
  props.state.transfers[0] = {
    ...transfer,
    status: 'cancelled',
    gross: 0,
    refunded: false,
    repaid: 1_650_000,
    externalRef: 'HIST-8',
    history: [{ actor: 'Gestionnaire', at, label: 'Substitution refusée' }],
  }
  render(props)
  expect(content()).toContain('HIST-8')
  expect(content()).toContain('Substitutionrefusée')
  expect(content()).toContain('Encaissementbrut1650000GNF')
  expect(content()).toContain('RestitutionEnattente')
  expect(button('Restituer')).toBeUndefined()
  expect(button('Afficher le code')).toBeUndefined()
  props.state.transfers[0].refunded = true
  render(props)
  expect(content()).toContain('RestitutionConfirmée')
  render({ ...props, selected: 'other-user' })
  expect(content()).toContain('Transfertindisponible')
  expect(content()).not.toContain('TR-1')
})
