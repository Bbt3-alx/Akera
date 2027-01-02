// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ManagerHome from './ManagerHome'
import type { ManagerState } from './types'

let host: HTMLElement, root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2027-01-02T12:00:00Z'))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function render(hidden = false, openedAt = '2026-12-31', flat = false) {
  const state = {
    openedAt,
    cash: { main: 1800 },
    movements: flat
      ? []
      : [
          { cashId: 'main', at: '2027-01-02T00:00:00Z', amount: -200 },
          { cashId: 'main', at: '2027-01-01T23:59:00Z', amount: 1000 },
          { cashId: 'other', at: '2027-01-01T00:00:00Z', amount: 9999 },
        ],
    transfers: [],
    transits: [],
    incidents: [],
    reserves: { free: 0, held: 0, reserved: 0 },
  } as unknown as ManagerState
  act(() =>
    root.render(
      <ManagerHome
        state={state}
        hidden={hidden}
        page="home"
        pending={false}
        firstName=""
        quick={vi.fn()}
        go={vi.fn()}
        goBack={vi.fn()}
        toggleHidden={vi.fn()}
        run={vi.fn()}
      />,
    ),
  )
}
const plot = () => host.querySelector<HTMLElement>('[role="slider"]')!
const tip = () => host.querySelector('.balance-tip')?.textContent?.replace(/\s/g, '')
function point(type: string, clientX: number, pointerType = 'mouse') {
  const el = plot()
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(80, 0, 400, 158))
  act(() => {
    el.dispatchEvent(new PointerEvent(type, { clientX, pointerType, bubbles: true }))
  })
}
function press(key: string) {
  act(() => {
    plot().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })
}

it('suit le jour le plus proche et garde le solde courant distinct de la lecture', () => {
  render()
  expect(tip()).toBeUndefined()
  point('pointermove', 81)
  expect(tip()).toContain('31déc.2026')
  expect(tip()).toContain('1000FCFA')
  point('pointermove', 260)
  expect(tip()).toContain('1janv.2027')
  expect(tip()).toContain('2000FCFA')
  expect(host.querySelector('.bal-left .value')?.textContent?.replace(/\s/g, '')).toBe('1800FCFA')
  point('pointermove', 480)
  expect(tip()).toContain('1800FCFA')
  point('pointerout', 481)
  expect(tip()).toBeUndefined()
})

it('donne accès au solde daté au clavier, y compris aux deux bornes', () => {
  render()
  act(() => plot().focus())
  expect(tip()).toContain('1800FCFA')
  press('ArrowLeft')
  expect(plot().getAttribute('aria-valuetext')?.replace(/\s/g, '')).toContain('2000FCFA')
  press('Home')
  press('ArrowLeft')
  expect(tip()).toContain('1000FCFA')
  press('End')
  press('ArrowRight')
  expect(tip()).toContain('1800FCFA')
  press('Escape')
  expect(tip()).toBeUndefined()
  press('ArrowLeft')
  act(() => plot().blur())
  expect(tip()).toBeUndefined()
})

it('conserve le jour touché sur une courbe plate et retire toute lecture lors du masquage', () => {
  render(false, '2026-12-31', true)
  point('pointerdown', 80, 'touch')
  point('pointerout', 80, 'touch')
  expect(tip()).toContain('31déc.2026')
  expect(tip()).toContain('1800FCFA')
  point('pointercancel', 80, 'touch')
  expect(tip()).toBeUndefined()
  point('pointerdown', 180, 'touch')
  render(true)
  expect(plot()).toBeNull()
  expect(tip()).toBeUndefined()
  expect(host.textContent?.replace(/\s/g, '')).not.toContain('1800')
  render()
  expect(tip()).toBeUndefined()
})

it('garde le message de démarrage tant qu’un seul solde est disponible', () => {
  render(false, '2027-01-02')
  expect(plot()).toBeNull()
  expect(host.textContent).toContain('après deux jours')
})
