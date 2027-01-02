// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Providers } from '../../app/providers'
import { http } from '../../shared/api/http'
import { queryClient } from '../../shared/api/queryClient'
import { useAuthStore } from '../auth/store'
import { AUTH_ME_QUERY_KEY } from '../auth/hooks'
import { useCompaniesStore } from '../companies/store'
import { CompanySelectPage } from '../companies/pages/CompanySelectPage'
import JoinEstablishment from './Access'
import Account from './Account'
import Workspace from './Workspace'
import { focusManager } from '@tanstack/react-query'
import { joinUrl, localApi, spacePath } from './accessData'
import { pinRefreshKey } from './localProfile'

const adapter = http.defaults.adapter
const user = {
  id: 'local-user',
  firstName: 'Awa',
  lastName: 'Test',
  email: 'awa@example.test',
  isVerified: true,
}
const offered = {
  companyId: '1'.repeat(24),
  memberId: 'owner-a',
  ownerName: 'Moussa',
  companyName: 'MDA Test',
  collaboratorId: 'local-a',
  permissions: ['repay', 'order'],
}
const another = { ...offered, memberId: 'owner-b', ownerName: 'Oumar', collaboratorId: 'local-b' }
const base = localApi + '/' + offered.companyId + '/' + offered.memberId
const pinReady = vi.fn()
let host: HTMLElement
let root: Root
let calls: { url: string; method: string; payload?: Record<string, unknown> }[]
let changed: boolean, configured: boolean
let suspended = false
let waitingForWorkspace: Promise<void> | undefined

function delayWorkspace() {
  let finish!: () => void
  waitingForWorkspace = new Promise<void>((resolve) => {
    finish = resolve
  })
  return async () => {
    waitingForWorkspace = undefined
    await act(async () => finish())
    await settle()
  }
}

function Destination() {
  const { memberId } = useParams()
  return <p>Ouverture de {memberId}</p>
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25))
  })
}
async function show(path: string, withMembership = false) {
  const memberships = withMembership
    ? [
        {
          companyId: offered.companyId,
          companyName: offered.companyName,
          membershipId: 'other',
          role: 'partner',
          status: 'active',
        },
      ]
    : []
  queryClient.setQueryData(AUTH_ME_QUERY_KEY, { user, memberships })
  queryClient.setQueryData(['myInvitations'], [])
  await act(() =>
    root.render(
      <Providers>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={joinUrl} element={<JoinEstablishment />} />
            <Route path="/select-company" element={<CompanySelectPage />} />
            <Route path="/app" element={<p>Accès direct</p>} />
            <Route path="/collaborateur/:companyId/:memberId" element={<Destination />} />
            <Route path="/guichet" element={<Workspace {...offered} />} />
            <Route
              path="/compte"
              element={
                <div className="akm">
                  <Account {...offered} onPinReady={pinReady} />
                </div>
              }
            />
          </Routes>
        </MemoryRouter>
      </Providers>,
    ),
  )
  await settle()
}
const field = (key: string) => host.querySelector<HTMLInputElement>('input[name="' + key + '"]')!
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label))
  expect(button).toBeDefined()
  await act(async () => button!.click())
  await settle()
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false
      },
    },
  })
  localStorage.clear()
  sessionStorage.clear()
  useAuthStore.getState().setAccessToken('local')
  useCompaniesStore.getState().clearActiveCompanyId()
  suspended = changed = configured = false
  waitingForWorkspace = undefined
  calls = []
  pinReady.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  http.defaults.adapter = async (config) => {
    const url = config.url!
    const method = config.method!
    calls.push({ url, method, payload: config.data ? JSON.parse(config.data) : undefined })
    if (url === base) await waitingForWorkspace
    let data: unknown
    if (url === localApi + '/preview') data = offered
    if (url === localApi + '/accept')
      data = changed ? { success: false, code: 409, message: 'Modifié' } : offered
    if (url === localApi + '/spaces') data = [offered, another]
    if (url === base)
      data = suspended
        ? { success: false, code: 403, message: 'Accès interrompu' }
        : {
            ...offered,
            userId: user.id,
            name: 'Awa',
            revision: 1,
            privateRevision: 1,
            permissions: changed ? ['repay'] : ['repay', 'reports'],
            clients: [],
            debts: [],
            receipts: [],
            transfers: [],
            orders: [],
            activity: changed
              ? []
              : [
                  {
                    id: 'x',
                    actorKey: 'b',
                    kind: 'repayment',
                    amount: 100,
                    at: '2026-12-02T18:00:00Z',
                    name: 'Client du collègue',
                    ref: 'RE-2',
                    mine: false,
                    actor: 'Binta',
                    status: 'done',
                  },
                ],
          }
    if (url === base + '/recover')
      data = {
        applied: true,
        ref: 'CLI-42',
        state: {
          ...offered,
          userId: user.id,
          name: 'Awa',
          revision: 1,
          privateRevision: 2,
          clients: [],
          debts: [],
          orders: [],
          receipts: [],
          transfers: [],
          activity: [],
        },
      }
    if (url === base + '/profile')
      data = {
        companyId: offered.companyId,
        userId: user.id,
        preferredName: '',
        phone: '',
        avatar: '',
        theme: 'light',
        revision: 0,
        notifications: { checks: true, team: true, treasury: true, transfers: true },
        lastLogin: null,
      }
    if (url === base + '/pin') {
      if (method === 'post') configured = true
      data = { configured }
    }
    if (url === '/company-invitations/mine') data = { success: true, data: [] }
    if (!data) throw Error('Unexpected ' + url)
    return { config, data, status: 200, statusText: 'OK', headers: {} }
  }
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
  http.defaults.adapter = adapter
  focusManager.setFocused(undefined)
  queryClient.clear()
  useAuthStore.getState().clearAccessToken()
  useCompaniesStore.getState().clearActiveCompanyId()
  vi.unstubAllGlobals()
})

it('centre la recherche au clic et limite les résultats aux droits de ce guichet', async () => {
  configured = true
  await show('/guichet')
  const trigger = host.querySelector<HTMLButtonElement>('button[aria-label="Rechercher dans Akera"]')!
  trigger.focus()
  await act(() => trigger.click())
  const input = host.querySelector<HTMLInputElement>('dialog.sheet.center .akm-finder [role=combobox]')!
  expect(input).toBe(document.activeElement)
  const search = (term: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, term)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const options = () => host.querySelectorAll('dialog [role=option]')
  expect(options()).toHaveLength(0)
  search('Nouveau transfert')
  expect(options()).toHaveLength(0)
  search('RE-2')
  expect(options()).toHaveLength(1)
  expect(options()[0].textContent).toContain('Client du collègue')
  await act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  expect(host.querySelector('dialog')).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

it('masque le rapport et la recherche avant la réponse du serveur puis évacue les lignes révoquées', async () => {
  configured = true
  await show('/guichet?vue=reports')
  expect(host.textContent).toContain('Client du collègue')
  await act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))
  })
  expect(document.activeElement).toBe(host.querySelector('dialog.sheet.center [role=combobox]'))
  changed = true
  async function wake() {
    await act(() => {
      focusManager.setFocused(false)
      focusManager.setFocused(true)
    })
    await settle()
  }
  const resume = delayWorkspace()
  await wake()
  expect(host.textContent).toContain('Vérification des accès')
  expect(host.querySelector('dialog')?.closest('[hidden][inert]')).toBeTruthy()
  expect(host.querySelector('main .local-ledger')?.closest('[hidden][inert]')).toBeTruthy()
  await resume()
  expect(host.querySelector('dialog')).toBeNull()
  expect(host.textContent).not.toContain('Client du collègue')
  expect(host.querySelector('h1')?.textContent).toContain('Bonjour')
  const key = ['collaborator', user.id, offered.companyId, offered.memberId]
  expect(queryClient.getQueryData(key)).toMatchObject({ permissions: ['repay'], activity: [] })
  suspended = true
  await wake()
  expect(host.textContent).toContain('Établissement indisponible')
  expect(queryClient.getQueryData(key)).toBeNull()
})
it('vérifie une tentative interrompue uniquement dans son espace, sans rejouer le débit', async () => {
  const key = ['akera.local.attempt', user.id, offered.companyId, offered.memberId].join('/')
  const other = key.replace(offered.memberId, another.memberId)
  localStorage.setItem(key, 'tentative-locale')
  localStorage.setItem(other, 'tentative-autre')
  await show('/guichet')
  expect(host.textContent).toContain('Vérifier la dernière tentative')
  await click('Vérifier le résultat')
  expect(calls.filter((r) => r.method === 'post')).toEqual([
    { url: base + '/recover', method: 'post', payload: { commandId: 'tentative-locale' } },
  ])
  expect(host.textContent).toContain('CLI-42')
  expect(localStorage.getItem(key)).toBeNull()
  expect(localStorage.getItem(other)).toBe('tentative-autre')
})

it('revalide le PIN sur un simple retour de fenêtre et conserve le filtre si les droits restent identiques', async () => {
  await show('/guichet?vue=reports')
  expect(host.textContent).toContain('Créer mon PIN')
  const field = host.querySelector<HTMLInputElement>('main input[type=search]')!
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Binta')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  configured = true
  const resume = delayWorkspace()
  await act(() => {
    window.dispatchEvent(new Event('focus'))
  })
  expect(host.textContent).toContain('Vérification des accès')
  await resume()
  expect(host.textContent).not.toContain('Créer mon PIN')
  expect(host.textContent).toContain('Client du collègue')
  expect(field.isConnected).toBe(true)
  expect(field.value).toBe('Binta')
  expect(field.closest('[inert]')).toBeNull()
})

it('revalide le PIN dans un autre onglet sans utiliser les données du signal', async () => {
  await show('/guichet')
  expect(host.textContent).toContain('Créer mon PIN')
  const signal = async () => {
    await act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: pinRefreshKey, newValue: 'refresh' }))
    })
    await settle()
  }
  await signal()
  expect(host.textContent).toContain('Créer mon PIN')
  configured = true
  await signal()
  expect(host.textContent).not.toContain('Créer mon PIN')
})

it('masque la journée restaurée pendant une reprise de la page avec suspension', async () => {
  await show('/guichet')
  const resume = delayWorkspace()
  await act(() => {
    focusManager.setFocused(false)
  })
  expect(host.querySelector('.local-summary')?.closest('[hidden][inert]')).toBeTruthy()
  suspended = true
  await act(() => {
    focusManager.setFocused(true)
  })
  expect(host.querySelector('.local-summary')?.closest('[hidden][inert]')).toBeTruthy()
  await resume()
  expect(host.textContent).toContain('Établissement indisponible')
  expect(host.querySelector('.local-summary')).toBeNull()
})

it('ne présente pas une ancienne journée en cache avant la première lecture', async () => {
  queryClient.setQueryData(['collaborator', user.id, offered.companyId, offered.memberId], {
    ...offered,
    userId: user.id,
    name: 'Ancienne',
    activity: [],
    orders: [],
    transfers: [],
    debts: [],
    clients: [],
    receipts: [],
  })
  const resume = delayWorkspace()
  await show('/guichet')
  expect(host.textContent).not.toContain('Ancienne')
  expect(host.querySelector('.local-summary')).toBeNull()
  await resume()
  expect(host.textContent).toContain('Bonjour, Awa')
})

it('shows the holder and permissions before accepting a private invitation', async () => {
  await show(joinUrl)
  field('invitationCode').value = 'fictif'
  await click('Vérifier l’invitation')
  expect(host.textContent).toContain('Moussa')
  expect(host.textContent).toContain('Encaisser un remboursement')
  expect(host.textContent).not.toContain('Accorder une avance')
  expect(calls.map((row) => row.url)).toEqual([localApi + '/preview'])
  await click('Accepter l’invitation')
  expect(calls.at(-1)?.payload).toEqual({ invitationCode: 'fictif', preview: offered })
  expect(host.textContent).toContain('Ouverture de owner-a')
  expect(useCompaniesStore.getState().activeCompanyId).toBeNull()
  expect(
    JSON.stringify([...Object.values(localStorage), ...Object.values(sessionStorage)]),
  ).not.toContain('fictif')
})

it('clears the old preview when the holder changes the permissions', async () => {
  changed = true
  await show(joinUrl)
  field('invitationCode').value = 'fictif'
  await click('Vérifier l’invitation')
  await click('Accepter l’invitation')
  expect(host.textContent).toContain('Les conditions ont changé')
  expect(host.textContent).not.toContain('Moussa')
  expect(field('invitationCode').value).toBe('')
})

it.each([false, true])(
  'selects an establishment independently of company membership (%s)',
  async (withMembership) => {
    await show('/select-company', withMembership)
    expect(host.textContent).toContain('Établissement de Moussa')
    expect(host.textContent).toContain('Établissement de Oumar')
    expect(spacePath(offered)).not.toEqual(spacePath(another))
    await click('Oumar')
    expect(host.textContent).toContain('Ouverture de owner-b')
    expect(useCompaniesStore.getState().activeCompanyId).toBeNull()
  },
)

it('uses only the collaborator account scope to set a PIN', async () => {
  await show('/compte')
  expect(host.textContent).toContain('Mes autorisations')
  expect(host.textContent).toContain(user.email)
  await click('Créer mon PIN')
  field('next').value = '012345'
  field('confirmation').value = '654321'
  field('password').value = 'personnel'
  await click('Enregistrer le PIN')
  expect(host.textContent).toContain('identiques')
  expect(calls.some((row) => row.method === 'post')).toBe(false)
  field('confirmation').value = '012345'
  await click('Enregistrer le PIN')
  expect(calls.filter((row) => row.method === 'post')).toEqual([
    {
      url: base + '/pin',
      method: 'post',
      payload: { currentPassword: 'personnel', transactionPin: '012345' },
    },
  ])
  expect(pinReady).toHaveBeenCalledOnce()
  expect(host.textContent).toContain('Changer mon PIN')
})
