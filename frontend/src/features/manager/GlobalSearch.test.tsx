// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import { emptyRegister } from './managerFixture'
import GlobalSearch from './GlobalSearch'
import type { ManagerState } from './types'

const get = vi.hoisted(() => vi.fn())
vi.mock('../../shared/api/http', () => ({ http: { get } }))

const book: ManagerState = {
  ...emptyRegister,
  members: [
    {
      id: 'm1',
      name: 'Awa',
      role: 'manager',
      userId: 'user1',
      status: 'active',
      email: 'a@example.test',
      permissions: [],
      gnf: 0,
    },
    {
      id: 'm2',
      name: 'Awa Diallo',
      role: 'employee',
      userId: 'user2',
      status: 'active',
      email: 'b@example.test',
      permissions: [],
      gnf: 0,
    },
  ],
}
const go = vi.fn()
const close = vi.fn()
let host: HTMLDivElement, root: Root
const input = () => host.querySelector('input')!
const rows = () => host.querySelectorAll<HTMLElement>('[role=option]')
const render = (userId?: string) =>
  act(() => root.render(<GlobalSearch companyId="kalo" userId={userId} go={go} close={close} />))
const type = (value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input(), value)
    input().dispatchEvent(new Event('input', { bubbles: true }))
  })
const tick = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(260)
  })
}
const key = (key: string) =>
  act(() => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  useAuthStore.setState({ accessToken: 'fake' })
  useCompaniesStore.setState({ activeCompanyId: 'kalo' })
  get.mockReset().mockResolvedValue(book)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  render('user1')
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useAuthStore.setState({ accessToken: null })
  useCompaniesStore.setState({ activeCompanyId: null })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('annonce la saisie, le chargement et les résultats, puis ouvre la bonne fiche au clavier', async () => {
  expect(get).not.toHaveBeenCalled()
  type('Aw')
  type('Awa')
  expect(host.textContent).toContain('Recherche en cours')
  await tick()
  expect(get).toHaveBeenCalledTimes(1)
  expect(get).toHaveBeenCalledWith(
    '/manager/kalo',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect(rows()).toHaveLength(2)
  expect(input().getAttribute('aria-activedescendant')).toBe(rows()[0].id)
  key('ArrowUp')
  expect(rows()[1].getAttribute('aria-selected')).toBe('true')
  key('Enter')
  expect(go).toHaveBeenCalledWith('team', 'm2')
  key('Escape')
  expect(close).toHaveBeenCalledOnce()
  type('introuvable')
  await tick()
  expect(host.textContent).toContain('Aucun résultat')
})

it.each([
  { ...book, companyId: 'autre' },
  { ...book, legacy: true },
  { revision: 1, role: 'employee', memberId: 'm2', permissions: ['pay'] },
  { ...book, members: [{ ...book.members[0], status: 'suspended' }] },
])(
  'retire toute réponse antérieure si le registre ne correspond plus au contexte',
  async (response) => {
    type('Awa')
    await tick()
    expect(rows()).toHaveLength(2)
    get.mockResolvedValueOnce(response)
    type('Diallo')
    expect(rows()).toHaveLength(0)
    await tick()
    expect(host.querySelector('[role=alert]')).toBeTruthy()
    expect(host.textContent).not.toContain('Awa')
    key('Enter')
    expect(go).not.toHaveBeenCalled()
  },
)

it('ignore une réponse tardive même si le transport ne respecte pas l’annulation', async () => {
  let resolve!: (book: ManagerState) => void
  get.mockReturnValueOnce(
    new Promise<ManagerState>((done) => {
      resolve = done
    }),
  )
  type('Awa')
  await tick()
  type('Inconnu')
  expect(get.mock.calls[0][1].signal.aborted).toBe(true)
  await tick()
  await act(async () => resolve(book))
  expect(rows()).toHaveLength(0)
  expect(host.textContent).toContain('Aucun résultat')
})

it('ne conserve rien à la révocation, au changement de compte ou d’entreprise', async () => {
  type('Awa')
  await tick()
  render()
  expect(host.textContent).not.toContain('Awa')
  render('user1')
  type('Awa')
  await tick()
  expect(rows()).toHaveLength(2)
  act(() => useCompaniesStore.setState({ activeCompanyId: 'autre' }))
  expect(rows()).toHaveLength(0)
  act(() => useCompaniesStore.setState({ activeCompanyId: 'kalo' }))
  expect(input().value).toBe('')
  type('Awa')
  await tick()
  act(() => useAuthStore.setState({ accessToken: 'session2' }))
  expect(rows()).toHaveLength(0)
  expect(input()).toBeNull()
})

it('ne révèle pas le message du serveur et relance la lecture sur demande', async () => {
  get.mockRejectedValueOnce(new Error('Awa Diallo existe dans une autre entreprise'))
  type('Diallo')
  await tick()
  expect(host.textContent).not.toContain('Awa')
  act(() => host.querySelector('button')!.click())
  await tick()
  expect(rows()).toHaveLength(1)
  expect(document.activeElement).toBe(input())
})
