// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ManagerShell from './ManagerShell'
import type { ManagerState } from './types'

vi.mock('../auth/hooks', () => ({
  useMe: () => ({ data: { user: { firstName: 'Awa' }, memberships: [] } }),
}))

let host: HTMLDivElement, root: Root
const state: ManagerState = {
  companyName: 'Kalo',
  companyId: 'kalo',
  members: [],
  settings: { rate: 16.4, roundGNF: 100, roundFCFA: 100, threshold: 0 },
  revision: 4,
  cash: { main: 0 },
  openingCash: { main: 0 },
  cost: 0,
  estimated: false,
  transfers: [],
  receipts: [],
  advances: [],
  incidents: [],
  refunds: [],
  payments: [],
  exchanges: [],
  orders: [],
  transits: [],
  movements: [],
  buyers: [],
  adjustments: [],
  priorities: [],
  reserves: { held: 0, reserved: 0, free: 0, locked: 0, global: 0, entries: [] },
  audit: [],
  checks: [],
}

const go = vi.fn()
const run = vi.fn().mockResolvedValue({})
function render(page: string) {
  act(() =>
    root.render(
      <ManagerShell
        state={state}
        page={page}
        pending={false}
        go={go}
        run={run}
        hidden={false}
        toggleHidden={vi.fn()}
      />,
    ),
  )
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('les deux logos ouvrent l’accueil et le changement d’entreprise reste accessible', () => {
  render('settings')
  const buttons = [...host.querySelectorAll('button')]
  const logos = buttons.filter((b) => b.getAttribute('aria-label')?.includes('Accueil · Kalo'))
  expect(logos).toHaveLength(2)
  for (const logo of logos) act(() => logo.click())
  expect(go.mock.calls).toEqual([
    ['home', undefined],
    ['home', undefined],
  ])
  act(() => buttons.find((b) => b.textContent === 'Mes entreprises')!.click())
  expect(go).toHaveBeenLastCalledWith('settings', 'companies')
})

it('enregistre le seuil à zéro même si le champ est encore actif à la validation', async () => {
  render('rates')
  const threshold = host.querySelector<HTMLInputElement>('input[name=threshold]')!
  const pin = host.querySelector<HTMLInputElement>('input[name=pin]')!
  pin.value = '123456'
  act(() => threshold.focus())
  expect(threshold.value).toBe('')
  await act(async () => host.querySelector('form')!.requestSubmit())
  expect(run).toHaveBeenCalledWith('settings', { ...state.settings, pin: '123456' })
})
