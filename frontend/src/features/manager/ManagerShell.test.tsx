// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import ManagerShell from './ManagerShell'
import Treasury from './Treasury'
import { emptyRegister as state } from './managerFixture'

vi.mock('../auth/hooks', () => ({
  useMe: () => ({ data: { user: { firstName: 'Awa' }, memberships: [] } }),
}))

let host: HTMLDivElement, root: Root

const go = vi.fn()
const goBack = vi.fn()
const run = vi.fn().mockResolvedValue({})
function render(page: string) {
  const props = { state, page, pending: false, go, goBack, run, hidden: false, toggleHidden: vi.fn() }
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <ManagerShell {...props}>
          {['exchange', 'results'].includes(page) && <Treasury {...props} />}
        </ManagerShell>
      </QueryClientProvider>,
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

it('les deux logos ouvrent l’accueil', () => {
  render('settings')
  const buttons = [...host.querySelectorAll('button')]
  const logos = buttons.filter((b) => b.getAttribute('aria-label')?.includes('Accueil · Kalo'))
  expect(logos).toHaveLength(2)
  for (const logo of logos) act(() => logo.click())
  expect(go.mock.calls).toEqual([
    ['home', undefined],
    ['home', undefined],
  ])
})

it('garde Mes entreprises dans Mon compte sans doublon dans les paramètres', () => {
  render('settings')
  expect(host.querySelector('main')!.textContent).not.toContain('Mes entreprises')
  act(() => host.querySelector<HTMLButtonElement>('header [aria-label^="Profil de "]')!.click())
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Mon compte"] button')]
  act(() => buttons.find((button) => button.textContent?.startsWith('Mes entreprises'))!.click())
  expect(go).toHaveBeenLastCalledWith('settings', 'companies')
})

it('garde Sécurité du compte sans raccourci PIN dans les paramètres du gestionnaire', () => {
  render('settings')
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('main button')]
  expect(buttons.some((button) => button.textContent === 'PIN de transaction')).toBe(false)
  act(() => buttons.find((button) => button.textContent === 'Sécurité du compte')!.click())
  expect(go).toHaveBeenCalledWith('profile', 'security')
})

it.each(['light', 'dark'])('conserve le thème %s sans bouton de bascule dans Paramètres', (theme) => {
  window.localStorage.setItem('akera.manager.theme', theme)
  try {
    render('settings')
    expect(host.querySelector('.akm')?.getAttribute('data-theme')).toBe(theme)
    const settings = host.querySelector('main')!
    expect(settings.textContent).toContain('Sécurité du compte')
    expect(settings.textContent).not.toContain('Passer en mode')
  } finally {
    window.localStorage.removeItem('akera.manager.theme')
  }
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

it.each(['transactions', 'advances', 'results', 'audit', 'settings', 'rates'])(
  'affiche un seul retour dans la page %s',
  (page) => {
    render(page)
    const controls = [...host.querySelectorAll<HTMLButtonElement>('main button')].filter(
      (b) => b.textContent === 'Retour',
    )
    expect(controls).toHaveLength(1)
    act(() => controls[0].click())
    expect(goBack).toHaveBeenCalledOnce()
  },
)

it('revient à la liste vide ou au change selon l’origine du premier ajout d’acheteur', () => {
  HTMLDialogElement.prototype.showModal ??= vi.fn()
  HTMLDialogElement.prototype.close ??= vi.fn()
  const click = (label: string, scope = 'main') => {
    const buttons = host.querySelectorAll<HTMLButtonElement>(scope + ' button')
    act(() => [...buttons].find((b) => b.textContent === label)!.click())
  }
  render('exchange')
  click('Acheteurs')
  click('Ajouter un acheteur', 'dialog')
  click('Retour', 'dialog')
  expect(host.querySelector('dialog h2')?.textContent).toBe('Acheteurs')
  click('Retour', 'dialog')
  click('Nouveau change')
  expect(host.querySelector('dialog h2')?.textContent).toBe('Nouvel acheteur')
  click('Retour', 'dialog')
  expect(host.querySelector('dialog')).toBeNull()
  expect(goBack).not.toHaveBeenCalled()
})
