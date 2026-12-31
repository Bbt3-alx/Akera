// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { logout } from '../auth/api'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import { AppApiError } from '../../shared/api/types'
import { useManagerProfile, type Profile } from './profileAccess'
import ManagerProfile from './ManagerProfile'
import * as images from './profileImage'
import AppearanceMenu from './AppearanceMenu'

const { get, patch, post } = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }))
vi.mock('../../shared/api/http', () => ({ http: { get, patch, post } }))
type PinStatus = { data: { configured?: boolean }; isSuccess: boolean }
const pinStatus = vi.hoisted(() => vi.fn((): PinStatus => ({ data: { configured: true }, isSuccess: true })))
vi.mock('../security/hooks', () => ({ useTransactionPinStatus: pinStatus }))
vi.mock('../auth/api', () => ({ logout: vi.fn() }))

const user = {
  id: 'user',
  firstName: 'Awa',
  lastName: 'Test',
  isVerified: true,
  email: 'awa@example.test',
}
const initial: Profile = {
  companyId: 'kalo',
  userId: user.id,
  preferredName: 'Awa K.',
  phone: '+00012345678',
  avatar: '',
  theme: null,
  revision: 1,
  notifications: { team: true, transfers: true, treasury: true, checks: true },
  lastLogin: null,
}
const go = vi.fn()
let host: HTMLDivElement, root: Root, client: QueryClient

function Test({ selected }: { selected?: string }) {
  const access = useManagerProfile('kalo', user.id)
  if (selected === 'menu') return (
    <div className="akm-profile-panel">
      <AppearanceMenu access={access} />
    </div>
  )
  return (
    <ManagerProfile
      selected={selected}
      access={access}
      user={user}
      initials="AT"
      go={go}
    />
  )
}
async function render(selected?: string) {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Test selected={selected} />
      </QueryClientProvider>,
    ),
  )
  await settle()
}
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(20)
  })
}
const field = (name: string) => host.querySelector<HTMLInputElement>('input[name=' + name + ']')!
const modify = (name: 'preferredName' | 'phone') =>
  host.querySelector<HTMLButtonElement>(
    name === 'phone' ? '[aria-label="Modifier le téléphone"]' : '[aria-label="Modifier le nom d’usage"]',
  )!
const displayed = (name: 'preferredName' | 'phone') => modify(name).previousElementSibling?.textContent
const openField = (name: 'preferredName' | 'phone') => act(() => modify(name).click())
const type = (name: string, value: string) =>
  act(() => {
    const input = field(name)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.trimStart().startsWith(label))!
  await act(async () => button.click())
  await settle()
}
beforeEach(async () => {
  HTMLDialogElement.prototype.showModal ??= vi.fn()
  HTMLDialogElement.prototype.close ??= vi.fn()
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  useAuthStore.setState({ accessToken: 'synthetic' })
  useCompaniesStore.setState({ activeCompanyId: 'kalo' })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30000 } } })
  get.mockReset().mockResolvedValue(initial)
  post.mockReset()
  patch
    .mockReset()
    .mockImplementation(async (_: string, changes: Partial<Profile>) => ({
      ...initial,
      ...changes,
      revision: initial.revision + 1,
    }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await render()
})
afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
  host.remove()
  client.clear()
  useCompaniesStore.setState({ activeCompanyId: null })
  useAuthStore.setState({ accessToken: null, notice: undefined })
  window.sessionStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
it('affiche le nom du compte et le rôle à côté du portrait dans les rubriques du profil', async () => {
  for (const section of [undefined, 'notifications', 'security']) {
    await render(section)
    expect([...host.querySelectorAll('.personal-nav button')].map((b) => b.textContent))
      .toEqual(['Identité', 'Notifications', 'Sécurité'])
    expect(host.textContent).not.toContain('Apparence')
    expect(host.textContent).not.toContain('Entreprises associées')
    expect(host.textContent).not.toContain('Mes entreprises')
    const heading = host.querySelector('.personal-heading')!
    expect(heading.querySelector('.akm-portrait')?.textContent).toBe('AT')
    expect(heading.querySelector('h1')?.textContent).toBe('Awa Test')
    expect(heading.querySelector('h1 + .personal-role')?.textContent).toBe('Gestionnaire')
    expect(host.querySelectorAll('h1')).toHaveLength(1)
  }
  expect(patch).not.toHaveBeenCalled()
})
const editEmail = () => host.querySelector<HTMLButtonElement>('[aria-label="Modifier l’adresse e-mail"]')!
const challenge = { challengeId: 'test-secret-id', delivery: 'console', expiresAt: '2031-02-16T17:10:00Z' }
const openEmail = () => act(() => editEmail().click())
async function sendCode() {
  openEmail()
  type('newEmail', 'Autre@EXAMPLE.test')
  type('currentPassword', 'Mot de passe fictif')
  post.mockResolvedValueOnce(challenge)
  await click('Envoyer le code')
}
it('ne modifie pas le compte tant que le code de la nouvelle adresse n’est pas accepté', async () => {
  expect(field('newEmail')).toBeNull()
  await sendCode()
  expect(post).toHaveBeenCalledWith(
    '/manager/kalo/profile/email/request',
    { newEmail: 'autre@example.test', currentPassword: 'Mot de passe fictif' },
    expect.anything(),
  )
  expect(field('currentPassword')).toBeNull()
  expect(host.querySelector('.personal-contact strong')?.textContent).toBe(user.email)
  expect(host.querySelector('dialog')?.textContent).toContain('journal local')
  expect(host.textContent).not.toContain(challenge.challengeId)
  expect(document.activeElement).toBe(field('verificationCode'))
  type('verificationCode', '000000')
  post.mockRejectedValueOnce(new AppApiError({ message: 'détail privé', statusCode: 400 }))
  await click('Valider le changement')
  expect(host.textContent).toContain('incorrect ou expiré')
  expect(host.textContent).not.toContain('détail privé')
  expect(field('verificationCode').value).toBe('')
  expect(useAuthStore.getState().accessToken).toBe('synthetic')
  type('verificationCode', '042167')
  post.mockResolvedValueOnce({ message: 'OK' })
  await click('Valider le changement')
  expect(post).toHaveBeenLastCalledWith(
    '/manager/kalo/profile/email/confirm',
    { challengeId: challenge.challengeId, verificationCode: '042167' },
    expect.anything(),
  )
  expect(patch).not.toHaveBeenCalled()
  expect(host.querySelector('dialog')).toBeNull()
  expect(useAuthStore.getState()).toMatchObject({ accessToken: null, notice: 'emailChanged' })
  expect(useCompaniesStore.getState().activeCompanyId).toBeNull()
})
it('valide la saisie, ne conserve ni le code ni le mot de passe à la fermeture', async () => {
  openEmail()
  expect(document.activeElement).toBe(field('newEmail'))
  type('newEmail', 'invalide')
  await click('Envoyer le code')
  expect(host.textContent).toContain('adresse e-mail valide')
  type('newEmail', user.email.toUpperCase())
  await click('Envoyer le code')
  expect(host.textContent).toContain('différente')
  expect(post).not.toHaveBeenCalled()
  await click('Annuler')
  await sendCode()
  type('verificationCode', 'abc')
  await click('Valider le changement')
  expect(post).toHaveBeenCalledTimes(1)
  await click('Corriger l’adresse')
  expect(field('verificationCode')).toBeNull()
  expect(field('currentPassword').value).toBe('')
  expect(field('newEmail').value).toBe('autre@example.test')
  await click('Annuler')
  expect(host.querySelector('dialog')).toBeNull()
  expect(document.activeElement).toBe(editEmail())
  expect(host.textContent).not.toContain('autre@example.test')
  expect(host.textContent).toContain(user.email)
})
it.each([
  [400, 'CURRENT_PASSWORD_INVALID', 'incorrect'],
  [429, 'EMAIL_COOLDOWN', 'une minute'],
  [429, 'EMAIL_RATE_LIMITED', 'Trop de tentatives'],
  [503, 'EMAIL_SEND_ERROR', 'non confirmé'],
  [403, 'COMPANY_ACCESS_DENIED', 'indisponible'],
] as const)('refuse une demande %s %s sans exposer de détail serveur', async (statusCode, errorCode, text) => {
  openEmail()
  type('newEmail', 'autre@example.test')
  type('currentPassword', 'Exemple de test')
  post.mockRejectedValueOnce(new AppApiError({ statusCode, errorCode, message: 'privé' }))
  await click('Envoyer le code')
  expect(host.textContent).toContain(text)
  expect(host.textContent).not.toContain('privé')
  expect(field('verificationCode')).toBeNull()
  if (statusCode !== 403) expect(field('currentPassword').value).toBe('')
})
it('ne confirme pas deux fois et ne verrouille pas une nouvelle session', async () => {
  await sendCode()
  type('verificationCode', '123456')
  let complete!: () => void
  post.mockReturnValueOnce(new Promise((resolve) => { complete = () => resolve({ message: 'OK' }) }))
  await click('Valider le changement')
  act(() => field('verificationCode').form!.requestSubmit())
  expect(post).toHaveBeenCalledTimes(2)
  act(() => useAuthStore.setState({ accessToken: 'autre' }))
  await act(async () => complete())
  expect(useAuthStore.getState().accessToken).toBe('autre')
  expect(host.querySelector('dialog')).toBeNull()
})

it('garde la photo en lecture seule et limite la suppression à la fenêtre de confirmation', async () => {
  const avatar = 'A'.repeat(9216)
  vi.spyOn(images, 'paintProfileImage').mockReturnValue(true)
  get.mockResolvedValueOnce({ ...initial, avatar })
  await act(async () => { await client.refetchQueries() })
  await settle()
  const trigger = host.querySelector<HTMLButtonElement>('[aria-label="Modifier la photo de profil"]')!
  expect(host.querySelector('input[type=file]')).toBeNull()
  expect(host.textContent).not.toContain('Retirer')
  expect(trigger.previousElementSibling?.querySelector('canvas')).toBeTruthy()
  act(() => trigger.click())
  expect(host.querySelector('dialog h2')?.textContent).toBe('Modifier la photo de profil')
  expect(host.querySelector('dialog input[type=file]')?.getAttribute('accept')).toBe('image/jpeg,image/png')
  expect(host.querySelector('dialog button[type=submit]')?.hasAttribute('disabled')).toBe(true)
  await click('Retirer')
  expect(host.querySelector('.personal-preview canvas')).toBeNull()
  expect(host.querySelector('.personal-heading canvas')).toBeTruthy()
  await click('Annuler')
  expect(patch).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(trigger)
  act(() => trigger.click())
  await click('Retirer')
  await click('Enregistrer')
  expect(patch.mock.calls[0][1]).toEqual({ revision: 1, avatar: '' })
  expect(host.querySelector('dialog')).toBeNull()
  expect(host.querySelector('.personal-heading canvas')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})
it('affiche les deux valeurs puis ouvre uniquement le champ demandé et rend le focus à l’annulation', async () => {
  expect(field('preferredName')).toBeNull()
  expect(field('phone')).toBeNull()
  expect(displayed('preferredName')).toBe(initial.preferredName)
  expect(displayed('phone')).toBe(initial.phone)
  expect(host.querySelector('.personal-actions')).toBeNull()
  for (const name of ['preferredName', 'phone'] as const) {
    expect(modify(name).textContent?.trim()).toBe('Modifier')
    openField(name)
    expect(host.querySelector('dialog input')).toBe(field(name))
    expect(document.activeElement).toBe(field(name))
    expect(field(name).value).toBe(initial[name])
    expect(field(name === 'phone' ? 'preferredName' : 'phone')).toBeNull()
    if (name === 'phone') type(name, '+00011112222')
    await click('Annuler')
    expect(field(name)).toBeNull()
    expect(displayed(name)).toBe(initial[name])
    expect(document.activeElement).toBe(modify(name))
  }
  expect(patch).not.toHaveBeenCalled()
})
it('affiche les valeurs manquantes et enregistre uniquement le nom d’usage saisi', async () => {
  get.mockResolvedValueOnce({ ...initial, preferredName: '', phone: '' })
  await act(async () => { await client.refetchQueries() })
  await settle()
  expect(displayed('preferredName')).toBe('Non renseigné')
  expect(displayed('phone')).toBe('Non renseigné')
  openField('preferredName')
  expect(field('preferredName').value).toBe('')
  type('preferredName', '  Kadi  ')
  patch.mockResolvedValueOnce({ ...initial, preferredName: 'Kadi', phone: '', revision: 2 })
  await click('Enregistrer')
  expect(patch.mock.calls[0][1]).toEqual({ preferredName: 'Kadi', revision: 1 })
  expect(field('preferredName')).toBeNull()
  expect(displayed('preferredName')).toBe('Kadi')
  expect(displayed('phone')).toBe('Non renseigné')
  expect(document.activeElement).toBe(modify('preferredName'))
})
it('préserve la saisie entre rubriques puis ne transmet que les champs modifiés', async () => {
  expect(get).toHaveBeenCalledWith(
    '/manager/kalo/profile',
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  )
  expect(host.textContent).toContain('Adresse vérifiée')
  openField('preferredName')
  type('preferredName', '  Kadi   D.  ')
  await render('preferences')
  expect(field('preferredName')).toBeNull()
  await render()
  expect(field('preferredName').value).toBe('  Kadi   D.  ')
  await click('Enregistrer')
  expect(patch).toHaveBeenCalledWith(
    '/manager/kalo/profile',
    { preferredName: 'Kadi D.', revision: 1 },
    expect.anything(),
  )
  expect(field('preferredName')).toBeNull()
  expect(field('phone')).toBeNull()
  expect(displayed('preferredName')).toBe('Kadi D.')
  expect(displayed('phone')).toBe(initial.phone)
  openField('phone')
  type('phone', '+000 98 76 54 32')
  patch.mockResolvedValueOnce({ ...initial, preferredName: 'Kadi D.', phone: '+00098765432', revision: 3 })
  await click('Enregistrer')
  expect(patch.mock.calls[1][1]).toEqual({ phone: '+00098765432', revision: 2 })
  expect(displayed('preferredName')).toBe('Kadi D.')
  expect(displayed('phone')).toBe('+00098765432')
  expect(document.activeElement).toBe(modify('phone'))
  expect(host.textContent).toContain('Profil enregistré')
  expect(go).not.toHaveBeenCalled()
})
it('bloque le numéro invalide, conserve les modifications en conflit et permet de recharger', async () => {
  openField('phone')
  type('phone', '12')
  await click('Enregistrer')
  expect(patch).not.toHaveBeenCalled()
  expect(host.textContent).toContain('8 à 15 chiffres')
  type('phone', '')
  patch.mockRejectedValueOnce(new AppApiError({ message: 'texte privé', statusCode: 409 }))
  await click('Enregistrer')
  expect(host.textContent).toContain('modifié ailleurs')
  expect(host.textContent).not.toContain('texte privé')
  expect(field('phone').value).toBe('')
  get.mockResolvedValueOnce({ ...initial, revision: 2, phone: '+00011112222' })
  await click('Recharger le profil')
  expect(field('phone')).toBeNull()
  expect(displayed('phone')).toBe('+00011112222')
})
it('ne relance pas une écriture en cours, garde les choix confirmés après une erreur', async () => {
  await render('preferences')
  let reject!: (e: Error) => void
  patch.mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail
    }),
  )
  const toggle = host.querySelector<HTMLInputElement>('[role=switch]')!
  await act(async () => {
    toggle.click()
    toggle.click()
  })
  expect(patch).toHaveBeenCalledTimes(1)
  expect(patch.mock.calls[0][1]).toEqual({
    revision: 1,
    notifications: { ...initial.notifications, transfers: false },
  })
  await act(async () => reject(Error('interruption')))
  expect(toggle.checked).toBe(true)
  expect(host.textContent).toContain('non confirmé')
  await act(async () => toggle.click())
  await settle()
  expect(toggle.checked).toBe(false)
  expect(host.textContent).toContain('Préférences de notification enregistrées.')
  expect(patch.mock.calls[1][1]).not.toHaveProperty('theme')
})
it('conserve la saisie du profil en consultant les notifications', async () => {
  openField('preferredName')
  type('preferredName', 'Awa D.')
  await render('notifications')
  expect(host.querySelector('.personal-nav [aria-pressed=true]')?.textContent).toBe('Notifications')
  expect(host.querySelectorAll('[role=switch]')).toHaveLength(4)
  await render()
  expect(field('preferredName').value).toBe('Awa D.')
  expect(patch).not.toHaveBeenCalled()
})
it('garde une rubrique active pour les anciens liens sans sélecteur de thème dans le profil', async () => {
  await render('appearance')
  expect(host.querySelector('.personal-nav [aria-pressed=true]')?.textContent).toBe('Identité')
  expect(displayed('preferredName')).toBe(initial.preferredName)
  expect(host.querySelector('[aria-label="Thème"]')).toBeNull()
  await render('preferences')
  expect(host.querySelector('.personal-nav [aria-pressed=true]')?.textContent).toBe('Notifications')
  expect(host.querySelectorAll('[role=switch]')).toHaveLength(4)
  expect(host.querySelector('[aria-label="Thème"]')).toBeNull()
  expect(patch).not.toHaveBeenCalled()
})
it('enregistre le mode système dans Mon compte et le conserve après consultation du profil', async () => {
  await render('menu')
  await click('Apparence')
  await click('Valeur par défaut du système')
  expect(patch).toHaveBeenCalledWith(
    '/manager/kalo/profile',
    { theme: 'system', revision: 1 },
    expect.anything(),
  )
  expect(host.querySelector('[role=menuitemradio][aria-checked=true]')?.getAttribute('aria-label'))
    .toBe('Valeur par défaut du système')
  await click('Valeur par défaut du système')
  expect(patch).toHaveBeenCalledTimes(1)
  expect(go).not.toHaveBeenCalled()
  await render()
  expect(host.textContent).not.toContain('Apparence')
  await render('menu')
  expect(host.querySelector('.akm-appearance small')?.textContent).toBe('Système')
})

it('conserve le thème confirmé après un conflit et permet de relire le profil dans le sous-menu', async () => {
  get.mockResolvedValueOnce({ ...initial, theme: 'dark' })
  await act(async () => { await client.refetchQueries() })
  await render('menu')
  await click('Apparence')
  patch.mockRejectedValueOnce(new AppApiError({ statusCode: 409, message: 'privé' }))
  await click('Mode clair')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('modifié ailleurs')
  expect(host.querySelector('[aria-checked=true]')?.textContent).toBe('Mode sombre')
  expect(host.textContent).not.toContain('privé')
  get.mockResolvedValueOnce({ ...initial, theme: 'light', revision: 2 })
  await click('Recharger le profil')
  expect(host.querySelector('[aria-checked=true]')?.textContent).toBe('Mode clair')
  expect(host.querySelector('[role=alert]')).toBeNull()
})

it.each([
  [false, 'Créer', 'À configurer'],
  [true, 'Modifier', 'Configuré'],
] as const)('ouvre la fenêtre du PIN (configuré : %s) depuis le lien %s sous %s', async (configured, action, status) => {
  pinStatus.mockReturnValueOnce({ data: { configured }, isSuccess: true })
  await render('security')
  const links = host.querySelectorAll<HTMLButtonElement>('.personal-contact .link[aria-label$="le PIN de transaction"]')
  expect(links).toHaveLength(1)
  const link = links[0]
  expect(link.previousElementSibling?.textContent).toBe(status)
  expect(link.textContent?.trim()).toBe(action)
  expect(link.getAttribute('aria-label')).toBe(action + ' le PIN de transaction')
  expect(link.getAttribute('aria-haspopup')).toBe('dialog')
  act(() => link.click())
  expect(document.activeElement).toBe(link)
  expect(go).toHaveBeenCalledWith('security')
  expect(post).not.toHaveBeenCalled()
  expect(patch).not.toHaveBeenCalled()
})
it('ne propose pas de créer un PIN quand le statut reçu est incomplet', async () => {
  pinStatus.mockReturnValueOnce({ data: {}, isSuccess: true })
  await render('security')
  expect(host.textContent).toContain('Statut du PIN indisponible.')
  expect(host.querySelector('[aria-label$="le PIN de transaction"]')).toBeNull()
  expect(host.textContent).not.toContain('À configurer')
})
async function openLogout() {
  await render('security')
  const trigger = [...host.querySelectorAll<HTMLButtonElement>('button.link.personal-edit')]
    .find((button) => button.textContent?.trim() === 'Se déconnecter')!
  expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
  expect(host.querySelector('dialog')).toBeNull()
  act(() => trigger.click())
  const dialog = host.querySelector<HTMLDialogElement>('.personal-editor dialog')!
  expect(dialog.querySelector('h2')?.textContent).toBe('Se déconnecter ?')
  expect(logout).not.toHaveBeenCalled()
  return { trigger, dialog }
}
it.each(['Annuler', 'Échap', 'Fermer'])('conserve la session et rend le focus après %s', async (action) => {
  const { trigger, dialog } = await openLogout()
  const cancel = dialog.querySelector<HTMLButtonElement>('.personal-dialog-actions .btn:not(.primary)')!
  expect(cancel.textContent?.trim()).toBe('Annuler')
  expect(document.activeElement).toBe(cancel)
  act(() => {
    if (action === 'Échap') dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
    else if (action === 'Fermer') dialog.querySelector<HTMLButtonElement>('[aria-label="Fermer"]')!.click()
    else cancel.click()
  })
  expect(host.querySelector('dialog')).toBeNull()
  expect(document.activeElement).toBe(trigger)
  expect(logout).not.toHaveBeenCalled()
  expect(useAuthStore.getState().accessToken).toBe('synthetic')
})
it('ne demande la déconnexion qu’une fois après un double clic de confirmation', async () => {
  const { dialog } = await openLogout()
  const confirm = dialog.querySelector<HTMLButtonElement>('.personal-dialog-actions .btn.primary')!
  expect(confirm.textContent?.trim()).toBe('Se déconnecter')
  let finish!: () => void
  vi.mocked(logout).mockReturnValueOnce(new Promise<void>((resolve) => { finish = resolve }))
  act(() => {
    confirm.click()
    confirm.click()
  })
  expect(confirm.disabled).toBe(true)
  act(() => { dialog.dispatchEvent(new Event('cancel', { cancelable: true })) })
  expect(dialog.isConnected).toBe(true)
  await act(async () => finish())
  expect(logout).toHaveBeenCalledOnce()
  expect(host.querySelector('dialog')).toBeNull()
})
it('permet de réessayer si la demande de déconnexion échoue avant le verrouillage', async () => {
  const { dialog } = await openLogout()
  const confirm = dialog.querySelector<HTMLButtonElement>('button[type=submit]')!
  vi.mocked(logout).mockRejectedValueOnce(new Error('détail privé')).mockResolvedValueOnce(undefined)
  await act(async () => confirm.click())
  expect(dialog.querySelector('[role=alert]')?.textContent).toContain('Réessayez')
  expect(dialog.textContent).not.toContain('détail privé')
  expect(confirm.disabled).toBe(false)
  await act(async () => confirm.click())
  expect(logout).toHaveBeenCalledTimes(2)
  expect(host.querySelector('dialog')).toBeNull()
})

const submitPassword = 'Enregistrer le mot de passe'
const editPassword = () => host.querySelector<HTMLButtonElement>('[aria-label="Modifier le mot de passe"]')!
async function openPassword() {
  await render('security')
  act(() => editPassword().click())
}
function escapePassword() {
  // Escape on a native modal dispatches a cancel event, which jsdom does not synthesize.
  act(() => { host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true })) })
}
function fillPassword(next = 'Nouveau fictif été 42') {
  type('currentPassword', 'Actuel fictif 12')
  type('newPassword', next)
  type('confirmPassword', next)
}
it('ouvre le mot de passe depuis Modifier dans Sécurité et rend le focus après Échap', async () => {
  await render('security')
  const trigger = editPassword()
  expect(trigger.textContent?.trim()).toBe('Modifier')
  expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
  expect(host.querySelector('dialog, input[type=password]')).toBeNull()
  act(() => trigger.click())
  const dialog = host.querySelector('dialog')!
  const title = dialog.querySelector('h2')!
  expect(title.textContent).toBe('Modifier le mot de passe')
  expect(dialog.getAttribute('aria-labelledby')).toBe(title.id)
  expect(dialog.querySelectorAll('input[type=password]')).toHaveLength(3)
  expect(document.activeElement).toBe(field('currentPassword'))
  fillPassword()
  escapePassword()
  expect(host.querySelector('dialog, input[type=password]')).toBeNull()
  expect(document.activeElement).toBe(trigger)
  expect(post).not.toHaveBeenCalled()
  act(() => trigger.click())
  for (const name of ['currentPassword', 'newPassword', 'confirmPassword']) {
    expect(field(name).value).toBe('')
  }
})
it('masque les mots de passe, cible le champ à corriger et efface la saisie à l’annulation', async () => {
  await openPassword()
  expect(document.activeElement).toBe(field('currentPassword'))
  expect(field('currentPassword').autocomplete).toBe('current-password')
  expect(field('newPassword').autocomplete).toBe('new-password')
  expect(host.querySelectorAll('[type=password]')).toHaveLength(3)
  await click(submitPassword)
  expect(host.textContent).toContain('Saisissez votre mot de passe actuel')
  fillPassword('Actuel fictif 12')
  await click(submitPassword)
  expect(host.textContent).toContain('différent de l’actuel')
  fillPassword('☀️')
  await click(submitPassword)
  expect(field('newPassword').getAttribute('aria-invalid')).toBe('true')
  fillPassword('é'.repeat(37))
  await click(submitPassword)
  expect(host.textContent).toContain('Raccourcissez')
  fillPassword()
  type('confirmPassword', 'Une autre valeur')
  await click(submitPassword)
  expect(document.activeElement).toBe(field('confirmPassword'))
  expect(host.textContent).toContain('ne correspondent pas')
  expect(post).not.toHaveBeenCalled()
  await click('Annuler')
  expect(document.activeElement).toBe(editPassword())
  expect(host.querySelector('dialog, input[type=password]')).toBeNull()
  act(() => editPassword().click())
  expect(field('newPassword').value).toBe('')
  expect(host.querySelector('dialog [role=alert]')).toBeNull()
})
it('transmet une seule fois les valeurs intactes et verrouille la session en cas de succès', async () => {
  await openPassword()
  const next = '  Mot de passe fictif <>  '
  fillPassword(next)
  let finish!: () => void
  post.mockReturnValueOnce(new Promise((resolve) => {
    finish = () => resolve({ message: 'OK' })
  }))
  await click(submitPassword)
  expect(host.textContent).toContain('Modification…')
  expect(field('newPassword').readOnly).toBe(true)
  expect(host.querySelector('dialog button[aria-label="Fermer"]:disabled')).toBeTruthy()
  expect(host.querySelector('dialog button[type=submit]:disabled')).toBeTruthy()
  escapePassword()
  expect(host.querySelector('dialog #change-password')).toBeTruthy()
  act(() => { field('newPassword').form!.requestSubmit() })
  expect(post).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledWith(
    '/manager/kalo/profile/password',
    { currentPassword: 'Actuel fictif 12', newPassword: next, confirmPassword: next },
    { timeout: 15000 },
  )
  expect(patch).not.toHaveBeenCalled()
  expect(JSON.stringify(client.getQueryData(['managerProfile', 'kalo', user.id]))).not.toContain(next)
  await act(async () => finish())
  expect(useAuthStore.getState()).toMatchObject({ accessToken: null, notice: 'passwordChanged' })
  expect(useCompaniesStore.getState().activeCompanyId).toBeNull()
  expect(host.querySelector('dialog, input[type=password]')).toBeNull()
})
it.each([
  [400, 'CURRENT_PASSWORD_INVALID', 'actuel est incorrect'],
  [422, 'PASSWORD_REUSED', 'différent de l’actuel'],
  [429, 'RATE_LIMITED', 'Trop de tentatives'],
  [0, 'TIMEOUT', 'Modification non confirmée'],
  [403, 'COMPANY_ACCESS_DENIED', 'profil est indisponible'],
] as const)('traite %s sans afficher le contenu privé renvoyé', async (statusCode, errorCode, expected) => {
  await openPassword()
  fillPassword()
  post.mockRejectedValueOnce(new AppApiError({ statusCode, errorCode, message: 'détail privé' }))
  await click(submitPassword)
  expect(host.textContent).toContain(expected)
  expect(host.textContent).not.toContain('détail privé')
  if (statusCode === 403) expect(host.querySelector('dialog')).toBeNull()
  else expect(host.querySelector('dialog [role=alert]')?.textContent).toContain(expected)
  if (statusCode === 400) {
    expect(document.activeElement).toBe(field('currentPassword'))
    expect(field('currentPassword').value).toBe('')
  }
  expect(post).toHaveBeenCalledTimes(1)
  expect(useAuthStore.getState().accessToken).toBe('synthetic')
})
it('une réponse tardive ne ferme pas une nouvelle session', async () => {
  await openPassword()
  fillPassword()
  let finish!: () => void
  post.mockReturnValueOnce(new Promise((resolve) => {
    finish = () => resolve({ message: 'OK' })
  }))
  await click(submitPassword)
  act(() => useAuthStore.setState({ accessToken: 'other-session' }))
  await act(async () => finish())
  expect(useAuthStore.getState().accessToken).toBe('other-session')
  expect(field('newPassword')).toBeNull()
})
it.each(['session', 'company', 'refusal', 'foreign response'])(
  'masque le profil en cas de changement ou refus (%s)',
  async (mode) => {
    openField('phone')
    expect(field('phone').value).toBe(initial.phone)
    if (mode === 'company') act(() => useCompaniesStore.setState({ activeCompanyId: 'beta' }))
    else if (mode === 'session') act(() => useAuthStore.setState({ accessToken: 'new-session' }))
    else if (mode === 'refusal') {
      patch.mockRejectedValueOnce(new AppApiError({ message: 'secret', statusCode: 403 }))
      type('phone', '')
      await click('Enregistrer')
    } else {
      get.mockResolvedValueOnce({ ...initial, userId: 'another-user' })
      await act(async () => {
        await client.refetchQueries()
      })
      await settle()
    }
    expect(field('phone')).toBeNull()
    expect(host.querySelector('.personal-heading')).toBeNull()
    expect(host.querySelector('.personal-contact')).toBeNull()
    expect(host.textContent).not.toContain(initial.preferredName)
    expect(host.textContent).not.toContain(initial.phone)
    expect(host.querySelector('h1')?.textContent).toBe('Mon profil')
    expect(host.textContent).not.toContain('Awa Test')
    expect(host.textContent).not.toContain(user.email)
    expect(host.textContent).toContain('indisponible')
  },
)
