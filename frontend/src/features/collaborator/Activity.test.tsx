// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import Activity from './Activity'
import type { Activity as Row, State } from './types'

const first = 'abcd10000000000000000000'
const second = 'abcd20000000000000000000'
function entry(actorKey: string, kind: Row['kind'], amount: number): Row {
  const ref = kind + (actorKey === first ? '-1' : '-2')
  return {
    id: ref,
    at: '2026-12-31T12:00:00.000Z',
    ref,
    actorKey,
    actor: 'Awa Diallo',
    name: 'Client fictif',
    mine: actorKey === first,
    kind,
    status: 'done',
    amount,
  }
}

it('sépare les homonymes, leurs événements et leurs totaux, même après réordonnancement', () => {
  const rows = [
    entry(first, 'cash', 1000),
    entry(second, 'advance', 5000),
    entry(first, 'name', 0),
    entry(second, 'default', 0),
    entry(first, 'order', 200),
    entry(second, 'order', 300),
    entry(second, 'repayment', 450),
    entry(first, 'refund', 125),
  ]
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const el = document.createElement('div')
  const root = createRoot(el)
  const render = (activity: Row[]) =>
    act(() =>
      root.render(
        <Activity
          reports
          state={{ activity } as State}
          hidden={false}
          navigate={vi.fn()}
          receipt={vi.fn()}
        />,
      ),
    )
  const metrics = () =>
    Array.from(el.querySelectorAll('.local-metrics strong'), (node) =>
      node.textContent?.replace(/\s/g, ''),
    )
  const ledger = () => el.querySelector('.local-ledger')!.textContent!
  try {
    render(rows)
    act(() => el.querySelector<HTMLButtonElement>('button[aria-expanded]')!.click())
    const select = Array.from(el.querySelectorAll('select')).find((node) =>
      node.closest('label')?.textContent?.startsWith('Auteur'),
    )!
    const options = () => Object.fromEntries(Array.from(select.options, (o) => [o.value, o.text]))
    const labels = options()
    expect(labels).toEqual({
      '': 'Toute l’équipe',
      [first]: 'Awa Diallo · ABCD1',
      [second]: 'Awa Diallo · ABCD2',
    })
    const choose = (value: string) =>
      act(() => {
        select.value = value
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
    choose(first)
    expect(metrics()).toEqual(['1', '1000GNF', '200GNF', '125GNF'])
    expect(ledger()).toContain('Nom corrigé')
    expect(ledger()).toContain(labels[first])
    expect(ledger()).not.toContain(labels[second])
    render([...rows].reverse())
    expect(options()).toEqual(labels)
    expect(select.value).toBe(first)
    choose(second)
    expect(metrics()).toEqual(['1', '450GNF', '300GNF', '0GNF'])
    expect(ledger()).toContain('Impayé signalé')
    expect(ledger()).toContain(labels[second])
    expect(ledger()).not.toContain(labels[first])
    choose('')
    expect(metrics()).toEqual(['2', '1450GNF', '500GNF', '125GNF'])
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
