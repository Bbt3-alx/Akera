// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import Team from './Team'
import type { LocalMember } from './teamTypes'
import type { Props } from './types'

let host: HTMLDivElement, root: Root
const run = vi.fn()
const active: LocalMember = {
  id: 'fatou',
  name: 'Fatou Touré',
  email: 'fatou@example.test',
  invitedAt: '2026-01-04T17:00:00Z',
  acceptedAt: '2026-01-05T17:00:00Z',
  updatedAt: '2026-01-05T17:00:00Z',
  permissions: ['transfer', 'repay'],
  status: 'active',
}

function render(members: LocalMember[], privateRevision = 0, selected?: string) {
  const props = {
    state: { team: { members }, name: 'Moussa', privateRevision },
    page: 'team',
    selected,
    run,
  } as unknown as Props
  act(() => root.render(<Team {...props} />))
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLDialogElement.prototype.showModal ??= vi.fn()
  HTMLDialogElement.prototype.close ??= vi.fn()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  run.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const input = (key: string) => host.querySelector<HTMLInputElement>('input[name="' + key + '"]')!
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((btn) => btn.textContent?.trim() === text)!
const click = (text: string) => act(() => button(text).click())
const submit = () =>
  act(async () => {
    host.querySelector('form')!.requestSubmit()
  })

it('choisit les droits dès l’invitation et conserve les choix si le PIN est refusé', async () => {
  render([])
  click('Inviter')
  const choices = [...host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')]
  expect(choices.map((choice) => choice.value)).toEqual([
    'transfer',
    'rate',
    'advance',
    'repay',
    'order',
    'reports',
  ])
  expect(choices.every((choice) => !choice.checked)).toBe(true)
  input('name').value = active.name
  input('email').value = active.email
  input('pin').value = '987654'
  await submit()
  expect(run).not.toHaveBeenCalled()
  expect(host.querySelector('[role=alert]')?.textContent).toContain('au moins une permission')
  run.mockRejectedValueOnce(new Error('PIN incorrect.'))
  act(() => {
    choices[0].click()
    choices[3].click()
  })
  await submit()
  expect(run).toHaveBeenCalledWith('inviteCollaborator', {
    name: active.name,
    email: active.email,
    permissions: active.permissions,
    pin: '987654',
  })
  expect(input('pin').value).toBe('')
  expect(host.querySelector('[role=alert]')?.textContent).toBe('PIN incorrect.')
  expect(choices.filter((choice) => choice.checked)).toHaveLength(2)
  run.mockResolvedValueOnce({ id: active.id })
  input('pin').value = '012345'
  await submit()
  render(
    [
      {
        ...active,
        status: 'invited',
        acceptedAt: undefined,
        invitationCode: 'code-test',
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      },
    ],
    1,
  )
  expect(button('Invitations').getAttribute('aria-pressed')).toBe('true')
  expect(host.querySelector<HTMLInputElement>('dialog input[readonly]')?.value).toBe('code-test')
})

it('retire le code à expiration tout en laissant renouveler ou révoquer l’invitation', () => {
  vi.useFakeTimers()
  render(
    [
      {
        ...active,
        status: 'invited',
        acceptedAt: undefined,
        invitationCode: 'expire',
        expiresAt: new Date(Date.now() + 1500).toISOString(),
      },
    ],
    1,
    active.id,
  )
  expect(button('Copier le code')).toBeTruthy()
  act(() => {
    vi.advanceTimersByTime(1501)
  })
  expect(button('Copier le code')).toBeUndefined()
  expect(host.querySelector('dialog')?.textContent).toContain('Expirée')
  expect(button('Renouveler l’invitation')).toBeTruthy()
  expect(button('Révoquer l’invitation')).toBeTruthy()
  expect(button('Réactiver l’accès')).toBeUndefined()
})

it('recherche sans accent et bloque une modification périmée pendant la saisie', async () => {
  const other: LocalMember = { ...active, id: 'aminata', name: 'Aminata', email: 'ami@example.test' }
  render([active, other])
  const search = host.querySelector<HTMLInputElement>('#eqSearch')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'TOURE')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(host.querySelectorAll('tbody tr')).toHaveLength(1)
  act(() => host.querySelector<HTMLButtonElement>('.eq-person')!.click())
  click('Modifier les droits')
  input('pin').value = '012345'
  render([{ ...active, permissions: ['repay'] }, other], 1)
  expect(button('Enregistrer').disabled).toBe(true)
  expect(host.querySelector('[role=alert]')?.textContent).toContain('Les données ont changé')
  await submit()
  expect(run).not.toHaveBeenCalled()
})

it.each([
  ['active', 'Suspendre l’accès', 'suspend'],
  ['suspended', 'Réactiver l’accès', 'activate'],
] as const)(
  'demande le motif et le PIN pour une décision sur un compte %s',
  async (status, label, operation) => {
    render([{ ...active, status }], 0, active.id)
    click(label)
    input('reason').value = 'Décision du titulaire'
    input('pin').value = '012345'
    run.mockResolvedValueOnce({ id: active.id })
    await submit()
    expect(run).toHaveBeenCalledWith('editCollaborator', {
      id: active.id,
      operation,
      pin: '012345',
      reason: 'Décision du titulaire',
    })
  },
)
