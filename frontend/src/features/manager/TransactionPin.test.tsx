// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import { transactionPinKeys } from '../security/hooks'
import { AppApiError } from '../../shared/api/types'
import { TransactionPin } from './TransactionPin'

const api = vi.hoisted(() => ({
  getTransactionPinStatus: vi.fn(),
  setupTransactionPin: vi.fn(),
  changeTransactionPin: vi.fn(),
}))
vi.mock('../security/api', () => api)

let host: HTMLDivElement, root: Root, client: QueryClient
const close = vi.fn()
const key = [...transactionPinKeys.status('kalo'), 'user']
const field = (name: string) => host.querySelector<HTMLInputElement>('input[name=' + name + ']')!
const submit = () => host.querySelector('form')!.requestSubmit()
function expectDialogTitle(title: string) {
  const dialog = host.querySelector('dialog')!
  const heading = dialog.querySelector('h2')!
  expect(heading.textContent).toBe(title)
  expect(heading.id).not.toBe('')
  expect(dialog.getAttribute('aria-labelledby')).toBe(heading.id)
}
function fill() {
  if (field('current')) field('current').value = '091234'
  field('next').value = '012345'
  field('confirm').value = '012345'
  field('password').value = 'Mot de passe fictif'
}
async function render(configured?: boolean, modal = true) {
  if (configured !== undefined) client.setQueryData(key, { configured })
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <TransactionPin userId="user" companyId="kalo" onClose={modal ? close : undefined} />
    </QueryClientProvider>,
  ))
  await act(async () => { await vi.advanceTimersByTimeAsync(30) })
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  vi.resetAllMocks()
  HTMLDialogElement.prototype.showModal ??= vi.fn()
  HTMLDialogElement.prototype.close ??= vi.fn()
  useAuthStore.setState({ accessToken: 'fixture' })
  useCompaniesStore.setState({ activeCompanyId: 'kalo' })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30000 } } })
  api.getTransactionPinStatus.mockResolvedValue({ configured: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  client.clear()
  useAuthStore.setState({ accessToken: null })
  useCompaniesStore.setState({ activeCompanyId: null })
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
it.each([true, false])('affiche les champs du PIN dans la même fenêtre que le mot de passe (configuré : %s)', async (configured) => {
  await render(configured)
  expectDialogTitle(configured ? 'Modifier le PIN de transaction' : 'Créer le PIN de transaction')
  const form = host.querySelector('.personal-editor dialog .personal-credentials')!
  expect(form.querySelector('.duo')).toBeNull()
  expect(form.querySelector('.personal-dialog-actions .btn.primary')?.textContent)
    .toBe(configured ? 'Changer le PIN' : 'Créer mon PIN')
  expect(document.activeElement).toBe(field(configured ? 'current' : 'next'))
  const names = configured ? ['current', 'next', 'confirm', 'password'] : ['next', 'confirm', 'password']
  expect([...form.querySelectorAll('input')].map(input => input.name)).toEqual(names)
  for (const name of names) {
    const input = field(name)
    expect(input.labels?.[0]?.htmlFor).toBe(input.id)
    expect(input.type).toBe('password')
    if (name === 'password') expect(input.autocomplete).toBe('current-password')
    else {
      expect(input.inputMode).toBe('numeric')
      expect(input.maxLength).toBe(6)
      expect(input.pattern).toBe('[0-9]{6}')
    }
  }
})
it.each([true, false])('actualise le titre et le focus à la réception du statut (configuré : %s)', async (configured) => {
  let resolve!: (status: { configured: boolean }) => void
  api.getTransactionPinStatus.mockReturnValueOnce(new Promise((done) => { resolve = done }))
  await render()
  const dialog = host.querySelector('dialog')
  expectDialogTitle('PIN de transaction')
  expect(dialog?.querySelector('[role=status]')?.textContent).toContain('Vérification')
  await act(async () => {
    resolve({ configured })
    await vi.advanceTimersByTimeAsync(30)
  })
  expect(host.querySelector('dialog')).toBe(dialog)
  expectDialogTitle(configured ? 'Modifier le PIN de transaction' : 'Créer le PIN de transaction')
  expect(document.activeElement).toBe(field(configured ? 'current' : 'next'))
})
it('conserve le formulaire autonome sans ouvrir de fenêtre', async () => {
  await render(true, false)
  expect(host.querySelector('dialog')).toBeNull()
  expect(host.querySelectorAll('.duo input')).toHaveLength(2)
  expect(host.querySelector('.formfoot button')?.textContent).toBe('Changer le PIN')
})
it('crée un PIN sans transmettre la confirmation et actualise le statut de la personne', async () => {
  await render(false)
  expect(field('current')).toBeNull()
  fill()
  field('confirm').value = '222222'
  act(submit)
  expect(document.activeElement).toBe(field('confirm'))
  expect(field('confirm').getAttribute('aria-invalid')).toBe('true')
  expect(field('confirm').getAttribute('aria-describedby')).toBe(host.querySelector('[role=alert]')?.id)
  expect(api.setupTransactionPin).not.toHaveBeenCalled()
  field('confirm').value = '012345'
  api.setupTransactionPin.mockResolvedValue({ configured: true })
  await act(async () => submit())
  expect(api.setupTransactionPin).toHaveBeenCalledWith(
    { currentPassword: 'Mot de passe fictif', transactionPin: '012345' },
    { timeout: 15000 },
  )
  expect(api.changeTransactionPin).not.toHaveBeenCalled()
  expect(client.getQueryData(key)).toEqual({ configured: true })
  expect(host.textContent).toContain('PIN créé.')
  expectDialogTitle('PIN de transaction')
  expect(host.querySelector('input')).toBeNull()
  act(() => host.querySelector<HTMLButtonElement>('.panel-body button')!.click())
  expect(close).toHaveBeenCalledOnce()
})
it('évite le double envoi, garde la fenêtre pendant la confirmation et efface les champs après refus', async () => {
  await render(true)
  fill()
  let reject!: (e: Error) => void
  api.changeTransactionPin.mockReturnValueOnce(new Promise((_, fail) => { reject = fail }))
  act(() => {
    submit()
    submit()
  })
  expect(api.changeTransactionPin).toHaveBeenCalledOnce()
  expect(api.changeTransactionPin).toHaveBeenCalledWith(
    { currentPassword: 'Mot de passe fictif', currentTransactionPin: '091234', newTransactionPin: '012345' },
    { timeout: 15000 },
  )
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Fermer"]')!.click())
  expect(close).not.toHaveBeenCalled()
  await act(async () => reject(new AppApiError({
    statusCode: 401, errorCode: 'INVALID_CURRENT_PIN', message: 'privé',
  })))
  expect(host.textContent).toContain('Le PIN actuel est incorrect.')
  expectDialogTitle('Modifier le PIN de transaction')
  expect(document.activeElement).toBe(field('current'))
  expect(field('current').getAttribute('aria-invalid')).toBe('true')
  expect(field('current').getAttribute('aria-describedby')).toBe(host.querySelector('[role=alert]')?.id)
  expect(host.textContent).not.toContain('privé')
  expect([...host.querySelectorAll('input')].every((input) => !input.value)).toBe(true)
  fill()
  api.changeTransactionPin.mockResolvedValueOnce({ configured: true })
  await act(async () => submit())
  expect(host.textContent).toContain('PIN modifié.')
  expectDialogTitle('PIN de transaction')
  expect(client.getMutationCache().getAll()).toHaveLength(0)
})
it('ne propose pas de création lorsque le statut est indisponible', async () => {
  api.getTransactionPinStatus.mockRejectedValueOnce(Error('privé'))
  await render()
  expect(host.textContent).toContain('indisponible')
  expectDialogTitle('PIN de transaction')
  expect(host.querySelector('form')).toBeNull()
})
it.each(['session', 'company'])('retire les champs si le contexte change (%s)', async (mode) => {
  await render(true)
  fill()
  act(() => {
    if (mode === 'session') useAuthStore.setState({ accessToken: 'other' })
    else useCompaniesStore.setState({ activeCompanyId: 'beta' })
  })
  expect(host.querySelector('input')).toBeNull()
  expectDialogTitle('PIN de transaction')
  expect(api.changeTransactionPin).not.toHaveBeenCalled()
})
