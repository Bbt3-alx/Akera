// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppApiError } from '../../shared/api/types'
import { useCompaniesStore } from '../companies/store'
import type { AuthUser } from '../auth/types'
import type { Props } from './types'
import Workspace from './Workspace'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('../../shared/api/http', () => ({ http }))
let shell: Props
vi.mock('./Shell', () => ({
  default: (props: Props & { notice: string }) => {
    shell = props
    return (
      <div data-counter={props.state.companyId}>
        {props.state.name}
        {props.notice}
        {props.children}
      </div>
    )
  },
}))

const user: AuthUser = {
  id: 'moussa',
  firstName: 'Moussa',
  lastName: 'Diallo',
  email: 'moussa@example.test',
  isVerified: true,
}
const state = {
  companyId: 'kalo',
  userId: user.id,
  name: 'Moussa',
  revision: 5,
  privateRevision: 2,
  transfers: [],
}
const attempt = 'akera.correspondent.attempt/moussa/kalo'
const url = '/manager/kalo/correspondent'
const payload = { pin: '012345', amount: 7500 }
let host: HTMLDivElement, root: Root, client: QueryClient

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  HTMLDialogElement.prototype.showModal ??= vi.fn()
  HTMLDialogElement.prototype.close ??= vi.fn()
  useCompaniesStore.getState().setActiveCompanyId(state.companyId)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  http.get.mockReset().mockResolvedValue(state)
  http.post.mockReset()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  client.clear()
  useCompaniesStore.getState().clearActiveCompanyId()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function open(path = '/app/dashboard') {
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Workspace companyId="kalo" user={user} />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  )
  await flush()
}
const flush = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(20)
  })
async function recover() {
  await act(async () => host.querySelector<HTMLButtonElement>('dialog button.primary')!.click())
  await flush()
}

it('envoie la commande avec les deux révisions et empêche une double validation', async () => {
  await open()
  http.post.mockResolvedValueOnce({ result: { ref: 'OP-1' }, state: { ...state, privateRevision: 3 } })
  await act(async () => {
    const first = shell.run('withdrawProfit', payload)
    await expect(shell.run('withdrawProfit', payload)).rejects.toThrow()
    await expect(first).resolves.toEqual({ ref: 'OP-1' })
  })
  await flush()
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(http.post).toHaveBeenCalledWith(
    url + '/commands',
    {
      commandId: expect.stringMatching(/^[\da-f-]{36}$/),
      action: 'withdrawProfit',
      revision: state.revision,
      privateRevision: state.privateRevision,
      payload,
    },
    expect.anything(),
  )
  expect(localStorage.getItem(attempt)).toBeNull()
  expect(shell.state.privateRevision).toBe(3)
  expect(shell.pending).toBe(false)
})

it.each([
  ['INVALID_TRANSACTION_PIN', 'PIN incorrect', 401],
  ['TRANSACTION_PIN_NOT_CONFIGURED', 'Créez d’abord votre PIN', 403],
] as const)(
  'indique le refus du PIN sans conserver de tentative pour %s',
  async (errorCode, message, statusCode) => {
    await open('/app/security/transaction-pin')
    expect(shell.page).toBe('pin')
    http.post.mockRejectedValueOnce(new AppApiError({ statusCode, message: 'Refus', errorCode }))
    await act(async () => {
      await expect(shell.run('withdrawProfit', payload)).rejects.toThrow(message)
    })
    expect(host.querySelector('dialog')).toBeNull()
    expect(localStorage.getItem(attempt)).toBeNull()
    expect(host.textContent).not.toContain(payload.pin)
  },
)

it('relit le registre après un conflit sans réexécuter la commande', async () => {
  await open()
  http.post.mockRejectedValueOnce(new AppApiError({ statusCode: 409, message: 'Droits modifiés' }))
  http.get.mockResolvedValueOnce({ ...state, privateRevision: 4 })
  await act(async () => {
    await expect(shell.run('editCollaborator', { pin: payload.pin })).rejects.toThrow('Droits modifiés')
  })
  await flush()
  expect(shell.state.privateRevision).toBe(4)
  expect(http.post).toHaveBeenCalledTimes(1)
  expect(localStorage.getItem(attempt)).toBeNull()
})

it('garde uniquement la référence après coupure et retrouve le transfert sans le ressaisir', async () => {
  await open('/app/dashboard?vue=new')
  http.post.mockRejectedValueOnce(new Error('Déconnexion'))
  await act(async () => {
    await expect(shell.run('collectTransfer', payload)).rejects.toThrow()
  })
  const commandId = http.post.mock.calls[0][1].commandId
  expect(localStorage.getItem(attempt)).toBe(commandId)
  expect(JSON.stringify(localStorage)).not.toContain(payload.pin)
  expect(host.querySelector('dialog h2')?.textContent).toContain('Vérifier')
  await act(async () => {
    await expect(shell.run('collectTransfer', payload)).rejects.toThrow()
  })
  http.post.mockResolvedValueOnce({
    applied: true,
    action: 'collectTransfer',
    ref: 'TR-1',
    id: 't1',
    state: { ...state, transfers: [{ ref: 'TR-1', id: 't1' }] },
  })
  await recover()
  expect(http.post).toHaveBeenCalledTimes(2)
  expect(http.post).toHaveBeenLastCalledWith(url + '/recover', { commandId }, expect.anything())
  expect(shell.page).toBe('transactions')
  expect(shell.selected).toBe('t1')
  expect(host.textContent).toContain('TR-1')
  expect(host.querySelector('dialog')).toBeNull()
  expect(localStorage.getItem(attempt)).toBeNull()
})

it('isole les tentatives par compte et entreprise et libère la saisie après vérification négative', async () => {
  const anotherUser = 'akera.correspondent.attempt/fatou/kalo'
  const anotherCompany = 'akera.correspondent.attempt/moussa/autre'
  localStorage.setItem(anotherUser, 'fatou-seule')
  localStorage.setItem(anotherCompany, 'autre-entreprise')
  localStorage.setItem(attempt, 'ma-tentative')
  await open()
  http.post.mockResolvedValueOnce({ applied: false, state })
  await recover()
  expect(http.post).toHaveBeenCalledWith(
    url + '/recover',
    { commandId: 'ma-tentative' },
    expect.anything(),
  )
  expect(localStorage.getItem(anotherUser)).toBe('fatou-seule')
  expect(localStorage.getItem(anotherCompany)).toBe('autre-entreprise')
  expect(localStorage.getItem(attempt)).toBeNull()
  expect(host.textContent).toContain('reprendre')
  expect(host.querySelector('dialog')).toBeNull()
})

it('maintient la protection si la reprise reçoit les données d’un autre établissement', async () => {
  localStorage.setItem(attempt, 'à-vérifier')
  await open()
  http.post.mockResolvedValueOnce({
    applied: true,
    state: { ...state, companyId: 'autre', name: 'Étranger' },
  })
  await recover()
  expect(localStorage.getItem(attempt)).toBe('à-vérifier')
  expect(host.querySelector('dialog [role=alert]')).not.toBeNull()
  expect(host.textContent).not.toContain('Étranger')
})

it('retrouve la fiche de l’invitation déjà enregistrée après une coupure', async () => {
  localStorage.setItem(attempt, 'invitation')
  await open()
  http.post.mockResolvedValueOnce({ applied: true, action: 'inviteCollaborator', id: 'fatou', state })
  await recover()
  expect(shell.page).toBe('team')
  expect(shell.selected).toBe('fatou')
  expect(localStorage.getItem(attempt)).toBeNull()
})

it('ne présente pas un cache incohérent pendant le chargement', async () => {
  client.setQueryData(['correspondent', state.companyId, user.id], {
    ...state,
    userId: 'autre',
    name: 'Étranger',
  })
  http.get.mockReturnValueOnce(new Promise(() => {}))
  await open()
  expect(host.querySelector('[data-counter]')).toBeNull()
  expect(host.textContent).not.toContain('Étranger')
})

it.each([{ companyId: 'autre' }, { userId: 'fatou' }])(
  'refuse une ouverture hors périmètre %j',
  async (scope) => {
    http.get.mockResolvedValueOnce({ ...state, ...scope, name: 'Étranger' })
    await open()
    expect(host.querySelector('[data-counter]')).toBeNull()
    expect(host.querySelector('[role=alert]')).not.toBeNull()
    expect(host.textContent).not.toContain('Étranger')
  },
)

it('bloque tout envoi après un changement d’entreprise', async () => {
  await open()
  useCompaniesStore.getState().setActiveCompanyId('autre')
  await expect(shell.run('withdrawProfit', payload)).rejects.toThrow()
  expect(http.post).not.toHaveBeenCalled()
  expect(localStorage.getItem(attempt)).toBeNull()
})

it('bloque tout envoi si la référence de reprise ne peut pas être sauvegardée', async () => {
  await open()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('Stockage saturé')
  })
  await expect(shell.run('withdrawProfit', payload)).rejects.toThrow('stockage')
  expect(http.post).not.toHaveBeenCalled()
})
