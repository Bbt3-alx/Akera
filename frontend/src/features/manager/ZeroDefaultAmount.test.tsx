// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MemberFields, RuleFields, type OpeningData } from './OpeningFields'
import OpeningPayments from './OpeningPayments'

let form: HTMLFormElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  form = document.createElement('form')
  document.body.append(form)
  root = createRoot(form)
})

afterEach(() => {
  act(() => root.unmount())
  form.remove()
  vi.unstubAllGlobals()
})

function field(label: string) {
  return [...form.querySelectorAll('label')]
    .find((l) => l.textContent?.includes(label))!
    .querySelector('input')!
}

function type(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

it('masque le seuil nul au focus sans modifier les règles ni empêcher la validation', () => {
  const rules = { rate: 16.4, threshold: 0, roundFCFA: 1, roundGNF: 100 }
  const onChange = vi.fn()
  const render = () => act(() => root.render(<RuleFields value={rules} onChange={onChange} />))
  render()
  const threshold = field('Seuil')
  expect(threshold.value).toBe('0')
  act(() => threshold.focus())
  render()
  expect(threshold.value).toBe('')
  expect(form.checkValidity()).toBe(true)
  act(() => field('Multiple en GNF').focus())
  expect(threshold.value).toBe('0')
  expect(field('Multiple en GNF').value).toBe('100')
  expect(onChange).not.toHaveBeenCalled()
})

it.each([4, 5])(
  'préserve les montants saisis et rétablit le zéro après effacement (étape %i)',
  (step) => {
    function Editor() {
      const [data, setData] = useState<OpeningData>({
        name: 'Kalo',
        address: 'Bamako',
        contact: '123',
        baseCurrency: 'FCFA',
        mode: 'resume',
        settings: { rate: 16.4, threshold: 0, roundGNF: 1, roundFCFA: 1 },
        cost: 16,
        estimated: false,
        cash: 0,
        members: [
          {
            id: '1',
            name: 'Test',
            permissions: ['pay'],
            status: 'invited',
            email: 'test@example.test',
            role: step === 4 ? 'employee' : 'correspondent',
            cash: 0,
            gnf: 0,
          },
        ],
      })
      return (
        <MemberFields step={step} data={data} update={(patch) => setData({ ...data, ...patch })} />
      )
    }
    act(() => root.render(<Editor />))
    const input = field('Test')
    act(() => input.focus())
    expect(input.value).toBe('')
    type(input, '0')
    expect(input.value).toBe('0')
    type(input, '250000')
    act(() => input.blur())
    act(() => input.focus())
    expect(input.value).toBe('250000')
    type(input, '')
    expect(input.value).toBe('')
    act(() => input.blur())
    expect(input.value).toBe('0')
    type(input, '-1')
    expect(input.validity.rangeUnderflow).toBe(true)
    type(input, '1.5')
    expect(input.validity.stepMismatch).toBe(true)
  },
)

it('distingue le zéro du registre, un montant encore inconnu et un cumul calculé', () => {
  const onChange = vi.fn()
  const advance = { key: 'av', paid: '0', held: '0' }
  const render = (installments: object[]) =>
    act(() =>
      root.render(
        <OpeningPayments
          step={5}
          members={[]}
          onChange={onChange}
          value={{ advances: [{ ...advance, installments }] }}
        />,
      ),
    )
  render([])
  const paid = field('Déjà versé')
  const held = field('Part entreprise')
  act(() => paid.focus())
  expect(paid.value).toBe('')
  act(() => held.focus())
  expect(paid.value).toBe('0')
  expect(held.value).toBe('')
  act(() => field('Montant initial').focus())
  expect(held.value).toBe('0')
  expect(field('Montant initial').value).toBe('')
  expect(field('Montant initial').validity.valueMissing).toBe(true)
  render([{ key: 'p1', at: '', amount: '', proof: '', reference: '', actor: '' }])
  act(() => paid.focus())
  expect(paid.readOnly).toBe(true)
  expect(paid.value).toBe('0')
  expect(onChange).not.toHaveBeenCalled()
})
