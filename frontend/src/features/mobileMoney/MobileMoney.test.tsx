// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import MobileMoney from './MobileMoney'
import type { MobileOperation, MobileProps } from './types'

const request: MobileOperation = {
  id: 'deposit',
  ref: 'MM-FICTIF',
  companyName: 'Entreprise test',
  source: 'request',
  provider: 'wave',
  kind: 'deposit',
  phone: '+221700000001',
  amount: 15000,
  status: 'pending',
  at: '2027-01-01T10:00:00Z',
  correspondentName: 'Établissement exemple',
}
const confirmed: MobileOperation = {
  ...request,
  id: 'done',
  ref: 'MM-PAYE',
  status: 'confirmed',
  operatorRef: 'OM-TEST-42',
  provider: 'orange',
  confirmedAt: '2027-01-01T11:00:00Z',
}
const run = vi.fn()
const proof = vi.fn()
let host: HTMLElement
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
  run.mockReset().mockResolvedValue({ id: request.id })
  proof.mockReset()
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})
function render(
  role: MobileProps['role'],
  operations: MobileOperation[] = [],
  hidden = false,
  clientRate = 16.5,
  cash = 15000,
) {
  const quote = {
    clientRate,
    roundGNF: 100,
    ...(role === 'partner' ? { expectedRate: 16.4 } : { offerVersion: 'Version fictive' }),
  }
  act(() =>
    root.render(
      <MobileMoney
        run={run}
        role={role}
        data={{ operations }}
        cash={role === 'manager' ? cash : undefined}
        quote={role !== 'manager' ? quote : undefined}
        pending={false}
        hidden={hidden}
        proof={proof}
      />,
    ),
  )
}
const node = (selector: string) => host.querySelector<HTMLElement>(selector)!
const btn = (name: string) =>
  Array.from(host.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === name || b.ariaLabel === name,
  )
function click(name: string) {
  act(() => btn(name)!.click())
}
function input(name: string, value: string) {
  const el = node(name.startsWith('.') ? name : '[name="' + name + '"]')
  act(() => {
    const select = el instanceof HTMLSelectElement
    const proto = select ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(select ? 'change' : 'input', { bubbles: true }))
  })
}
async function submit() {
  await act(async () => {
    node('dialog form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
}
function pin() {
  input('pin', String(Math.floor(100000 + Math.random() * 900000)))
}
function fill() {
  if (node('[name="client"]')) input('client', 'Client fictif')
  input('provider', 'wave')
  input('phone', '+221 (70) 000-00-01')
  input('amount', '15 000')
}

it.each(['partner', 'collaborator'] as const)(
  'demande de dépôt %s après vérification et saisie du PIN',
  async (role) => {
    render(role)
    expect(btn('Opération au guichet')).toBeUndefined()
    click('Demander un dépôt')
    expect(node('[name="kind"]')).toBeNull()
    expect(node('[name="operatorRef"]')).toBeNull()
    fill()
    input('phone', '123')
    await submit()
    expect(node('[role="alert"]').textContent).toContain('8 à 15')
    input('phone', request.phone)
    input('amount', '1e4')
    await submit()
    expect(node('[role="alert"]').textContent).toContain('entier positif')
    input('amount', '15000')
    expect(node('dialog').textContent?.replace(/\s/g, '')).toContain('247500GNF')
    await submit()
    expect(node('dialog').textContent).toContain(request.phone)
    expect(node('dialog').textContent?.replace(/\s/g, '')).toContain('15000FCFA')
    await submit()
    expect(run).not.toHaveBeenCalled()
    pin()
    await submit()
    expect(run).toHaveBeenCalledTimes(1)
    expect(run).toHaveBeenCalledWith('requestMobile', {
      provider: 'wave',
      phone: request.phone,
      amount: 15000,
      client: 'Client fictif',
      clientRate: 16.5,
      ...(role === 'partner'
        ? { expectedRate: 16.4, coverage: 0, acceptLoss: false }
        : { offerVersion: 'Version fictive' }),
      pin: expect.stringMatching(/^\d{6}$/),
    })
    expect(node('dialog')).toBeNull()
    expect(node('[role="status"]').textContent).toContain('envoyée')
  },
)

it.each(['deposit', 'withdrawal'])(
  'enregistre un %s au guichet uniquement après le récapitulatif',
  async (kind) => {
    render('manager')
    click('Opération au guichet')
    fill()
    input('provider', 'orange')
    input('kind', kind)
    input('operatorRef', '#?!')
    await submit()
    expect(node('[role="alert"]').textContent).toContain('référence')
    input('operatorRef', 'OM-FICTIF')
    await submit()
    expect(node('dialog').textContent).toContain('OM-FICTIF')
    expect(node('dialog').textContent).toContain(
      kind === 'deposit' ? 'Entrée en caisse principale' : 'Sortie de caisse principale',
    )
    expect(run).not.toHaveBeenCalled()
    click('Retour')
    expect((node('[name="operatorRef"]') as HTMLInputElement).value).toBe('OM-FICTIF')
    await submit()
    pin()
    await submit()
    expect(run).toHaveBeenCalledWith('postMobile', {
      provider: 'orange',
      phone: request.phone,
      amount: request.amount,
      operatorRef: 'OM-FICTIF',
      kind,
      pin: expect.any(String),
    })
  },
)

it('exige la référence de dépôt, efface le PIN après erreur et bloque un second envoi', async () => {
  render('manager', [request])
  act(() => node('button.mm-line').click())
  expect(btn('Aperçu du justificatif')).toBeUndefined()
  click('Dépôt effectué')
  expect(node('dialog').textContent).toContain('Sortie de caisse principale')
  pin()
  await submit()
  expect(run).not.toHaveBeenCalled()
  input('operatorRef', 'WAVE-FICTIF')
  run.mockRejectedValueOnce(new Error('Référence déjà enregistrée.'))
  pin()
  await submit()
  expect(node('[role="alert"]').textContent).toContain('Référence déjà')
  expect((node('[name="pin"]') as HTMLInputElement).value).toBe('')
  let release!: () => void
  run.mockReturnValueOnce(
    new Promise<void>((resolve) => {
      release = resolve
    }),
  )
  pin()
  await submit()
  expect(btn('Vérification…')!.disabled).toBe(true)
  await submit()
  expect(run).toHaveBeenCalledTimes(2)
  expect(run).toHaveBeenLastCalledWith('confirmMobile', {
    id: request.id,
    operatorRef: 'WAVE-FICTIF',
    pin: expect.any(String),
  })
  await act(async () => release())
  expect(node('dialog')).toBeNull()
})

it('transmet un motif de refus et ne propose aucun justificatif pour un refus', async () => {
  render('manager', [request])
  act(() => node('button.mm-line').click())
  click('Refuser')
  input('reason', 'Numéro à vérifier')
  pin()
  await submit()
  expect(run).toHaveBeenCalledWith('rejectMobile', {
    id: request.id,
    reason: 'Numéro à vérifier',
    pin: expect.any(String),
  })
  render('manager', [{ ...request, status: 'rejected', reason: 'Numéro à vérifier' }])
  act(() => node('button.mm-line').click())
  expect(node('dialog').textContent).toContain('Numéro à vérifier')
  expect(btn('Aperçu du justificatif')).toBeUndefined()
  expect(btn('Dépôt effectué')).toBeUndefined()
})

it('recherche par téléphone et référence, filtre les statuts et respecte le masquage', () => {
  render('partner', [request, confirmed])
  input('.mm-filters input', '70 000-00')
  expect(host.querySelectorAll('button.mm-line')).toHaveLength(2)
  input('.mm-filters select', 'pending')
  expect(host.querySelectorAll('button.mm-line')).toHaveLength(1)
  act(() => node('button.mm-line').click())
  expect(btn('Dépôt effectué')).toBeUndefined()
  expect(btn('Aperçu du justificatif')).toBeUndefined()
  act(() => node('dialog header button').click())
  input('.mm-filters input', 'om-test')
  expect(host.textContent).toContain('Aucune opération ne correspond')
  input('.mm-filters select', '')
  act(() => node('button.mm-line').click())
  click('Aperçu du justificatif')
  expect(proof).toHaveBeenCalledWith('done')
  render('partner', [confirmed], true)
  act(() => node('button.mm-line').click())
  expect(host.textContent?.replace(/\s/g, '')).not.toContain('15000')
  expect(btn('Aperçu du justificatif')).toBeUndefined()
  expect(btn('Demander un dépôt')!.disabled).toBe(true)
})

it('retire la confirmation si une autre session a déjà traité la demande', () => {
  render('manager', [request])
  act(() => node('button.mm-line').click())
  click('Dépôt effectué')
  pin()
  render('manager', [{ ...request, status: 'confirmed', operatorRef: 'FICTIF' }])
  expect(node('[name="pin"]')).toBeNull()
  expect(btn('Aperçu du justificatif')).toBeDefined()
  expect(run).not.toHaveBeenCalled()
})

it('impose le consentement du titulaire à la perte et protège les conditions déjà relues', async () => {
  render('partner', [], false, 16)
  click('Demander un dépôt')
  fill()
  await submit()
  expect(node('dialog').textContent?.replace(/\s/g, '')).toContain('6000GNF')
  pin()
  await submit()
  expect(run).not.toHaveBeenCalled()
  act(() => node('[name=acceptLoss]').click())
  pin()
  render('partner', [], false, 16.1)
  expect(node('dialog [role="alert"]').textContent).toContain('conditions ont changé')
  expect(node('[name="pin"]')).toBeNull()
  click('Retour')
  await submit()
  act(() => node('[name=acceptLoss]').click())
  pin()
  await submit()
  expect(run).toHaveBeenCalledWith(
    'requestMobile',
    expect.objectContaining({ clientRate: 16.1, coverage: 4500, acceptLoss: true }),
  )
})

it('bloque un débit au-delà du solde disponible et préserve le refus et les entrées', async () => {
  render('manager', [request], false, 16.5, 100)
  act(() => node('button.mm-line').click())
  expect(btn('Dépôt effectué')!.disabled).toBe(true)
  expect(btn('Refuser')!.disabled).toBe(false)
  expect(node('[role="alert"]').textContent).toContain('Solde insuffisant')
  act(() => node('dialog header button').click())
  click('Opération au guichet')
  fill()
  input('kind', 'withdrawal')
  input('operatorRef', 'TEST-1')
  await submit()
  expect(node('[name="pin"]')).toBeNull()
  expect(node('[role="alert"]').textContent).toContain('Solde insuffisant')
  click('Retour')
  input('kind', 'deposit')
  await submit()
  expect(node('[name="pin"]')).not.toBeNull()
  expect(run).not.toHaveBeenCalled()
})

it('associe la demande au transfert et masque le montant encaissé', () => {
  const row = { ...request, client: 'Client fictif', gross: 247500, transferRef: 'TR-FACTICE' }
  render('partner', [row])
  act(() => node('button.mm-line').click())
  expect(node('dialog').textContent).toContain('TR-FACTICE')
  expect(node('dialog').textContent).toContain('Client fictif')
  expect(node('dialog').textContent?.replace(/\s/g, '')).toContain('247500GNF')
  render('partner', [row], true)
  expect(node('dialog').textContent?.replace(/\s/g, '')).not.toContain('247500')
})

it.each(['close', 'proof'])(
  'ouvre uniquement un détail autorisé et préserve la sélection pour le justificatif (%s)',
  (action) => {
    const dismiss = vi.fn()
    const props: MobileProps = {
      role: 'partner',
      data: { operations: [confirmed] },
      run,
      proof,
      hidden: false,
      pending: false,
      onDismissSelection: dismiss,
    }
    act(() => root.render(<MobileMoney key="1" {...props} initialSelection="unknown" />))
    expect(node('dialog')).toBeNull()
    act(() => root.render(<MobileMoney key="2" {...props} initialSelection={confirmed.id} />))
    expect(node('dialog').textContent).toContain(confirmed.ref)
    if (action === 'proof') click('Aperçu du justificatif')
    else act(() => node('dialog header button').click())
    expect(node('dialog')).toBeNull()
    expect(dismiss).toHaveBeenCalledTimes(action === 'proof' ? 0 : 1)
    expect(proof).toHaveBeenCalledTimes(action === 'proof' ? 1 : 0)
  },
)
