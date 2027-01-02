// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Orders, { type DelegatedOrder } from './Orders'
import Treasury from '../correspondent/Treasury'
import type { Props as OwnerProps } from '../correspondent/types'

const at = '2026-12-31T12:00:00.000Z'
const order: DelegatedOrder = {
  id: 'rt',
  at,
  ref: 'RT-01',
  recipient: 'Bakary',
  actor: 'Gestionnaire',
  correspondentId: 'm',
  amount: 30_000_000,
  sent: 0,
  cancelled: false,
  deliveries: [],
  claimRequired: true,
}
const claim = {
  id: 'claim',
  at,
  mine: true,
  actor: 'Aïssatou',
  status: 'active' as const,
  verifyAt: '2026-12-31T12:05:00.000Z',
}
const run = vi.fn<
  (action: string, payload: Record<string, unknown>) => Promise<{ claimId: string }>
>(async () => ({ claimId: claim.id }))
const props = { hidden: false, run, selected: order.id, refresh: vi.fn() }
let root: Root
let el: HTMLDivElement

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(at))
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
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
})

afterEach(() => {
  act(() => root.unmount())
  el.remove()
  vi.clearAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function render(o: DelegatedOrder, hidden = false) {
  act(() => root.render(<Orders {...props} hidden={hidden} orders={[o]} />))
}
const button = (label: string) =>
  Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(label))
const click = async (label: string) => {
  await act(async () => {
    button(label)!.click()
  })
}
function enter(selector: string, value: string) {
  act(() => {
    const field = el.querySelector(selector)!
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value)
    field.dispatchEvent(
      new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    )
  })
}
async function begin() {
  render(order)
  expect(el.querySelector('form')).toBeNull()
  await click('Commencer la remise')
  expect(run).toHaveBeenCalledWith('orderClaim', { id: order.id, token: expect.any(String) })
  render({ ...order, claim })
  return run.mock.calls[0][1].token
}

it('attend la prise en charge, contrôle le reliquat, l’attestation et le PIN avant une remise partielle', async () => {
  const token = await begin()
  enter('form input[inputmode=numeric]', '31000000')
  expect(button('Confirmer la remise')!.disabled).toBe(true)
  enter('form input[inputmode=numeric]', '10000000')
  act(() => el.querySelector<HTMLInputElement>('form input[type=checkbox]')!.click())
  expect(button('Abandonner avant remise')!.disabled).toBe(true)
  enter('input[name=pin]', '251680')
  await click('Confirmer la remise')
  expect(run).toHaveBeenCalledWith('orderDeliver', {
    id: 'rt',
    claimId: 'claim',
    token,
    amount: 10_000_000,
    attested: true,
    pin: '251680',
  })
  render({ ...order, sent: 10_000_000 })
  expect(el.textContent).toContain('Remise enregistrée')
  expect(button('Commencer la remise')).toBeDefined()
  expect(el.querySelector('input[name=pin]')).toBeNull()
})

it('exige une confirmation explicite pour abandonner avant remise, sans débit', async () => {
  const token = await begin()
  await click('Abandonner avant remise')
  expect(run).toHaveBeenCalledTimes(1)
  await click('Je n’ai rien remis')
  expect(run).toHaveBeenCalledWith('orderRelease', { id: 'rt', claimId: 'claim', token })
})

it('la perte de l’onglet, les autres utilisateurs et une vérification ne donnent aucun droit de remise', async () => {
  render({ ...order, claim })
  expect(el.textContent).toContain('onglet d’origine')
  expect(el.querySelector('form')).toBeNull()
  render({ ...order, claim: { ...claim, mine: false, actor: undefined } })
  expect(el.textContent).toContain('Remise en cours')
  expect(el.textContent).not.toContain(claim.actor)
  render({ ...order, claim: { ...claim, status: 'review' } })
  expect(el.textContent).toContain('Remise à vérifier')
  expect(button('Commencer la remise')).toBeUndefined()
  expect(el.querySelector('form')).toBeNull()
  await click('Actualiser la fiche')
  expect(props.refresh).toHaveBeenCalledOnce()
  expect(run).not.toHaveBeenCalled()
})

it('au délai de vérification, retire la saisie sans réessai ni libération automatique', async () => {
  await begin()
  expect(el.querySelector('form')).not.toBeNull()
  act(() => vi.advanceTimersByTime(300_000))
  expect(el.querySelector('form')).toBeNull()
  expect(el.textContent).toContain('Remise à vérifier')
  expect(run).toHaveBeenCalledOnce()
})

it('sépare Mes remises de l’historique des collègues et masque les montants', () => {
  const deliveries = [
    { id: 'd1', at, amount: 10_000_000, actor: 'Aïssatou', mine: true },
    { id: 'd2', at, amount: 20_000_000, actor: 'Ibrahima', mine: false },
  ]
  act(() =>
    root.render(
      <Orders {...props} mine hidden orders={[{ ...order, sent: order.amount, deliveries }]} />,
    ),
  )
  expect(el.querySelectorAll('.akc-row')).toHaveLength(1)
  expect(el.textContent).not.toContain('Ibrahima')
  expect(el.textContent?.replace(/\s/g, '')).not.toMatch(/000000/)
  expect(button('Commencer la remise')).toBeUndefined()
})

it('la fiche du titulaire exige le résultat, un motif et son PIN, puis distingue auteur et vérificateur', async () => {
  const review = { ...claim, mine: false, status: 'review' }
  function show(current: object) {
    const options = {
      ...props,
      state: { orders: [current], locked: 30_000_000 },
      page: 'orders',
    } as unknown as OwnerProps
    act(() => root.render(<Treasury {...options} />))
  }
  show({ ...order, claim: review })
  expect(el.textContent).toContain('Remise à vérifier')
  enter('form select', 'none')
  expect(button('Libérer l’ordre')!.disabled).toBe(true)
  enter('form select', 'paid')
  enter('form input[inputmode=numeric]', '10000000')
  enter('form textarea', 'Caisse contrôlée')
  enter('input[name=pin]', '251680')
  await click('Régulariser la remise')
  expect(run).toHaveBeenCalledWith('orderResolve', {
    id: 'rt',
    claimId: 'claim',
    amount: 10_000_000,
    reason: 'Caisse contrôlée',
    pin: '251680',
  })
  show({
    ...order,
    sent: 10_000_000,
    verifications: [
      {
        id: 'v',
        at,
        claimedAt: at,
        actor: 'Aïssatou',
        verifiedBy: 'Moussa',
        amount: 10_000_000,
        reason: 'Caisse contrôlée',
      },
    ],
  })
  expect(el.textContent).toContain('Espèces remises par Aïssatou')
  expect(el.textContent).toContain('Vérification par Moussa')
  expect(el.textContent).toContain('Disponible')
})
