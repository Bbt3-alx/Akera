// @vitest-environment jsdom
import { act } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { logout } from '../auth/api'
import AccountPopover from './AccountPopover'
import * as image from './profileImage'
import ManagerShell from './ManagerShell'
import { emptyRegister } from './managerFixture'

vi.mock('../auth/api', () => ({ logout: vi.fn() }))
vi.mock('../auth/hooks', () => ({
  useMe: () => ({
    data: {
      user: { firstName: 'Awa', lastName: 'Koné', email: 'awa@example.test' },
      memberships: [
        { companyId: 'other', companyName: 'Autre société' },
        { companyId: 'active', companyName: 'Entreprise active' },
      ],
    },
  }),
}))

let host: HTMLDivElement, root: Root
const go = vi.fn()
const button = (selector: string) => host.querySelector<HTMLButtonElement>(selector)!
const trigger = () => button('header [aria-label="Profil de Awa · Gestionnaire"]')
const panel = () => host.querySelector<HTMLElement>('[role="dialog"]')
const choices = () => Array.from(panel()!.querySelectorAll<HTMLButtonElement>('.choice'))
const click = (node: HTMLElement) => act(() => node.click())
const press = (key: string) =>
  act(() => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  })

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= vi.fn()
  HTMLDialogElement.prototype.close ??= vi.fn()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <ManagerShell
          state={{ ...emptyRegister, companyId: 'active' }}
          page="transactions"
          pending={false}
          hidden={false}
          toggleHidden={vi.fn()}
          go={go}
          goBack={vi.fn()}
          run={vi.fn()}
        />
      </QueryClientProvider>,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('ancre Mon compte dans la barre et conserve les destinations du gestionnaire', () => {
  expect(trigger().getAttribute('aria-haspopup')).toBe('dialog')
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
  click(trigger())
  expect(trigger().parentElement?.contains(panel())).toBe(true)
  expect(trigger().getAttribute('aria-controls')).toBe(panel()!.id)
  expect(trigger().getAttribute('aria-expanded')).toBe('true')
  expect(panel()!.getAttribute('aria-label')).toBe('Mon compte')
  expect(panel()!.querySelector('.akm-profile-identity .akm-portrait')?.textContent).toBe('AK')
  expect(panel()!.textContent).toContain('Awa Koné')
  expect(panel()!.querySelector('.akm-profile-identity')?.textContent).not.toContain('Gestionnaire')
  expect(panel()!.querySelector('.akm-profile-identity > small')?.textContent).toBe('awa@example.test')
  expect(panel()!.textContent).not.toContain('Autre société')
  expect(choices().map((item) => item.textContent)).toEqual([
    'Mon profil',
    'Notifications',
    'Sécurité',
    'PIN de transaction',
    'Mes entreprisesEntreprise active',
    'ApparenceMode sombre',
    'Se déconnecter',
  ])
  for (const i of [0, 1, 2, 4]) {
    click(choices()[i])
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(trigger())
    click(trigger())
  }
  expect(go.mock.calls).toEqual([
    ['profile', undefined],
    ['profile', 'notifications'],
    ['profile', 'security'],
    ['settings', 'companies'],
  ])
  expect(logout).not.toHaveBeenCalled()
})

function openLogout() {
  trigger().focus()
  press('ArrowUp')
  const item = choices().at(-1)!
  expect(item.textContent).toBe('Se déconnecter')
  expect(item.getAttribute('aria-haspopup')).toBe('dialog')
  click(item)
  expect(panel()).toBeNull()
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
  const dialog = host.querySelector<HTMLDialogElement>('.personal-editor dialog')!
  expect(dialog.querySelector('h2')?.textContent).toBe('Se déconnecter ?')
  const cancel = button('dialog .personal-dialog-actions .btn:not(.primary)')
  expect(cancel.textContent?.trim()).toBe('Annuler')
  expect(document.activeElement).toBe(cancel)
  expect(logout).not.toHaveBeenCalled()
  expect(go).not.toHaveBeenCalled()
  return { dialog, cancel }
}

it.each(['Annuler', 'Échap'])('conserve la session et revient à l’avatar après %s', (action) => {
  const { dialog, cancel } = openLogout()
  if (action === 'Annuler') click(cancel)
  else act(() => { dialog.dispatchEvent(new Event('cancel', { cancelable: true })) })
  expect(host.querySelector('dialog')).toBeNull()
  expect(panel()).toBeNull()
  expect(document.activeElement).toBe(trigger())
  expect(logout).not.toHaveBeenCalled()
  expect(go).not.toHaveBeenCalled()
})

it('déconnecte depuis Mon compte uniquement après confirmation explicite', async () => {
  openLogout()
  const confirm = button('dialog .personal-dialog-actions .btn.primary')
  expect(confirm.textContent?.trim()).toBe('Se déconnecter')
  await act(async () => confirm.click())
  expect(logout).toHaveBeenCalledOnce()
  expect(go).not.toHaveBeenCalled()
})

it('garde uniquement la flèche d’Apparence dans le panneau et la coche du thème dans le sous-menu', () => {
  click(trigger())
  const appearance = button('.akm-appearance .choice')
  expect(panel()!.querySelectorAll('svg')).toHaveLength(1)
  expect(appearance.querySelector('svg')).not.toBeNull()
  click(appearance)
  const submenu = panel()!.querySelector('[role=menu]')!
  expect(submenu.querySelectorAll('svg')).toHaveLength(1)
  expect(submenu.querySelector('[aria-checked=true] svg')).not.toBeNull()
})

it('ouvre les paramètres depuis l’engrenage, sans doublon dans Mon compte', () => {
  expect(host.querySelector('header [aria-label="Mode clair"]')).toBeNull()
  click(trigger())
  expect(panel()!.textContent).not.toContain('Paramètres')
  click(button('header [aria-label="Paramètres"]'))
  expect(panel()).toBeNull()
  expect(go).toHaveBeenCalledWith('settings', undefined)
})

it('le survol ouvre Apparence sans voler le focus et tolère le passage vers le sous-menu', () => {
  vi.useFakeTimers()
  click(trigger())
  const appearance = button('.akm-appearance .choice')
  const pointer = (target: Element, type: string) => act(() => {
    target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType: 'mouse' }))
  })
  pointer(appearance, 'pointerover')
  expect(document.activeElement).toBe(choices()[0])
  expect(appearance.getAttribute('aria-expanded')).toBe('true')
  const submenu = panel()!.querySelector('[role=menu]')!
  pointer(appearance, 'pointerout')
  act(() => { vi.advanceTimersByTime(100) })
  pointer(submenu, 'pointerover')
  act(() => { vi.advanceTimersByTime(250) })
  expect(submenu.isConnected).toBe(true)
  expect(submenu.textContent).toContain('Profil indisponible')
  pointer(submenu, 'pointerout')
  act(() => { vi.advanceTimersByTime(250) })
  expect(appearance.getAttribute('aria-expanded')).toBe('false')
  expect(panel()).not.toBeNull()
  expect(go).not.toHaveBeenCalled()
})

it('sépare les flèches du sous-menu et les deux niveaux de fermeture avec Échap', () => {
  click(trigger())
  const appearance = button('.akm-appearance .choice')
  appearance.focus()
  press('ArrowRight')
  const themes = [...panel()!.querySelectorAll('[role=menuitemradio]')]
  expect(themes.map((item) => item.getAttribute('aria-label'))).toEqual([
    'Valeur par défaut du système', 'Mode sombre', 'Mode clair',
  ])
  expect(document.activeElement).toBe(themes[1])
  press('ArrowDown')
  expect(document.activeElement).toBe(themes[2])
  press('Home')
  expect(document.activeElement).toBe(themes[0])
  press('Escape')
  expect(document.activeElement).toBe(appearance)
  expect(panel()!.querySelector('[role=menu]')).toBeNull()
  press('Escape')
  expect(document.activeElement).toBe(trigger())
  expect(panel()).toBeNull()
  expect(go).not.toHaveBeenCalled()
})

it('ouvre le PIN dans une fenêtre indépendante et restitue le focus sans naviguer', () => {
  click(trigger())
  const pin = choices().find((b) => b.textContent === 'PIN de transaction')!
  expect(pin.getAttribute('aria-haspopup')).toBe('dialog')
  click(pin)
  expect(panel()).toBeNull()
  expect(host.querySelector('dialog h2')?.textContent).toBe('PIN de transaction')
  click(button('dialog [aria-label="Fermer"]'))
  expect(host.querySelector('dialog')).toBeNull()
  expect(document.activeElement).toBe(trigger())
  expect(go).not.toHaveBeenCalled()
})

it('affiche la même photo dans le panneau et la barre puis revient aux initiales après retrait', () => {
  const paint = vi.spyOn(image, 'paintProfileImage').mockReturnValue(true)
  const render = (avatar: string) =>
    act(() =>
      root.render(
        <AccountPopover
          expanded
          initials="AK"
          avatar={avatar}
          firstName="Awa"
          lastName="Koné"
          email="awa@example.test"
          company="Entreprise active"
          items={[]}
          onOpen={vi.fn()}
          onClose={vi.fn()}
          onRequestLogout={vi.fn()}
          go={go}
        />,
      ),
    )
  const photo = 'A'.repeat(48 * 48 * 4)
  render(photo)
  expect(paint).toHaveBeenCalledWith(host.querySelector('.round canvas'), photo)
  expect(paint).toHaveBeenCalledWith(panel()!.querySelector('.akm-profile-identity canvas'), photo)
  expect(paint).toHaveBeenCalledTimes(2)
  render('')
  expect(host.querySelector('canvas')).toBeNull()
  expect(panel()!.querySelector('.akm-portrait')?.textContent).toBe('AK')
})

it('parcourt les commandes au clavier et restitue le focus à l’avatar avec Échap', () => {
  trigger().focus()
  press('ArrowDown')
  const buttons = choices()
  expect(document.activeElement).toBe(buttons[0])
  press('ArrowUp')
  expect(document.activeElement).toBe(buttons.at(-1))
  press('ArrowDown')
  expect(document.activeElement).toBe(buttons[0])
  press('ArrowDown')
  expect(document.activeElement).toBe(buttons[1])
  press('End')
  expect(document.activeElement).toBe(buttons.at(-1))
  press('Home')
  expect(document.activeElement).toBe(buttons[0])
  press('Escape')
  expect(panel()).toBeNull()
  expect(document.activeElement).toBe(trigger())
  press('ArrowUp')
  expect(document.activeElement).toBe(choices().at(-1))
  click(trigger())
  expect(panel()).toBeNull()
  expect(document.activeElement).toBe(trigger())
  expect(go).not.toHaveBeenCalled()
  expect(logout).not.toHaveBeenCalled()
})

it('ferme au deuxième clic, au clic extérieur et à la sortie du focus sans le reprendre', () => {
  click(trigger())
  click(trigger())
  expect(panel()).toBeNull()
  click(trigger())
  click(panel()!.querySelector('h2')!)
  expect(panel()).not.toBeNull()
  act(() => {
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  })
  expect(panel()).toBeNull()
  expect(document.activeElement).toBe(trigger())
  click(trigger())
  const outside = button('main button')
  act(() => outside.focus())
  expect(panel()).toBeNull()
  expect(document.activeElement).toBe(outside)
  click(trigger())
  click(document.body)
  expect(panel()).toBeNull()
  expect(go).not.toHaveBeenCalled()
  expect(logout).not.toHaveBeenCalled()
})

it('revient à l’avatar par Maj+Tab et accepte Échap après un clic sur le texte', () => {
  click(trigger())
  expect(document.activeElement).toBe(choices()[0])
  act(() => {
    choices()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
  })
  expect(panel()).toBeNull()
  expect(document.activeElement).toBe(trigger())
  click(trigger())
  act(() => choices()[0].blur())
  press('Escape')
  expect(panel()).toBeNull()
  expect(document.activeElement).toBe(trigger())
})
