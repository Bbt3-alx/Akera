// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import PeriodPicker from './PeriodPicker'
import { daysPeriod, monthPeriod, periodPresets, utcToday } from './period'

it('compte des jours UTC inclusifs et le lundi comme premier jour de la semaine', () => {
  const now = '2027-01-03'
  expect(daysPeriod(0, now)).toEqual({ from: '', to: '' })
  expect(daysPeriod(7, now)).toEqual({ from: '2026-12-28', to: now })
  const p = Object.fromEntries(periodPresets(now))
  expect(p['Cette semaine']).toEqual({ from: '2026-12-28', to: now })
  expect(p['Semaine dernière']).toEqual({ from: '2026-12-21', to: '2026-12-27' })
  expect(p['Trimestre précédent']).toEqual({ from: '2026-10-01', to: '2026-12-31' })
  expect(p['Année dernière']).toEqual({ from: '2026-01-01', to: '2026-12-31' })
  expect(p['Mois dernier']).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  expect(p['Ce trimestre']).toEqual({ from: '2027-01-01', to: now })
  expect(p['Ce mois-ci']).toEqual({ from: '2027-01-01', to: now })
})

it('comprend le 29 février et limite les périodes ouvertes au jour courant', () => {
  expect(monthPeriod(2024, 1, '2024-03-01')).toEqual({ from: '2024-02-01', to: '2024-02-29' })
  expect(daysPeriod(2, '2024-03-01')).toEqual({ from: '2024-02-29', to: '2024-03-01' })
  expect(monthPeriod(2024, 1, '2024-02-24')).toEqual({ from: '2024-02-01', to: '2024-02-24' })
  const p = Object.fromEntries(periodPresets('2024-04-01'))
  expect(p['Trimestre précédent']).toEqual({ from: '2024-01-01', to: '2024-03-31' })
  expect(p['Cette semaine']).toEqual({ from: '2024-04-01', to: '2024-04-01' })
})

describe('Choix de la période', () => {
  let host: HTMLDivElement
  let root: Root
  const change = vi.fn()
  const get = (selector: string) => host.querySelector<HTMLElement>(selector)!
  const trigger = () => get('.report-period-trigger')
  const month = (name: string) => get('button[aria-label="' + name + '"]') as HTMLButtonElement
  const button = (name: string) =>
    [...host.querySelectorAll('dialog button')].find(
      (b) => b.textContent === name,
    )! as HTMLButtonElement
  const input = (position: number) => host.querySelectorAll('input')[position]
  const click = (node: HTMLElement) => act(() => node.click())
  const date = (position: number, value: string) =>
    act(() => {
      const el = input(position)
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2027-01-02T00:05:00Z'))
    change.mockClear()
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
    act(() => root.render(<PeriodPicker value={daysPeriod(30)} onChange={change} />))
    click(trigger())
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('affiche deux années et applique une sélection inversée entre décembre et janvier', () => {
    expect(utcToday()).toBe('2027-01-02')
    expect(host.querySelectorAll('.period-year')).toHaveLength(2)
    expect(month('février 2027').disabled).toBe(true)
    click(month('janvier 2027'))
    click(month('septembre 2026'))
    expect(input(0).value).toBe('2026-09-01')
    expect(input(1).value).toBe('2027-01-02')
    expect(host.querySelectorAll('[aria-pressed=true]')).toHaveLength(5)
    expect(change).not.toHaveBeenCalled()
    click(button('Appliquer'))
    expect(change).toHaveBeenCalledWith({ from: '2026-09-01', to: '2027-01-02' })
    expect(host.querySelector('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger())
  })

  it('conserve le début de sélection pendant un changement d’année et accepte une date exacte', () => {
    click(month('Année précédente'))
    click(month('octobre 2025'))
    click(month('Année suivante'))
    click(month('janvier 2027'))
    expect(input(0).value).toBe('2025-10-01')
    date(0, '2025-10-21')
    date(1, '2025-10-20')
    expect(button('Appliquer').disabled).toBe(true)
    date(1, '2027-01-03')
    expect(button('Appliquer').disabled).toBe(true)
    date(1, '2026-12-31')
    click(button('Appliquer'))
    expect(change).toHaveBeenCalledWith({ from: '2025-10-21', to: '2026-12-31' })
  })

  it('admet un seul mois, puis toute la période via Réinitialiser', () => {
    click(month('février 2026'))
    click(button('Appliquer'))
    expect(change).toHaveBeenCalledWith({ from: '2026-02-01', to: '2026-02-28' })
    click(trigger())
    click(button('Réinitialiser'))
    expect(change).toHaveBeenCalledTimes(1)
    click(button('Appliquer'))
    expect(change).toHaveBeenLastCalledWith({ from: '', to: '' })
  })

  it('sélectionne un raccourci sans valider les modifications en cas d’annulation', () => {
    const select = host.querySelector('select')!
    expect(document.activeElement).toBe(select)
    act(() => {
      select.value = 'Trimestre précédent'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(input(0).value).toBe('2026-10-01')
    expect(input(1).value).toBe('2026-12-31')
    click(button('Annuler'))
    click(trigger())
    expect(input(0).value).toBe('2026-12-04')
    expect(change).not.toHaveBeenCalled()
  })

  it('déplace le focus avec les flèches et restitue le focus après Échap', () => {
    const first = month('mars 2026')
    act(() => {
      first.focus()
      first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    expect(document.activeElement).toBe(month('juin 2026'))
    act(() => {
      get('dialog').dispatchEvent(new Event('cancel', { cancelable: true }))
    })
    expect(document.activeElement).toBe(trigger())
    expect(change).not.toHaveBeenCalled()
  })
})
