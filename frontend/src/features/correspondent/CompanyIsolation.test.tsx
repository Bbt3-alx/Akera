// @vitest-environment jsdom
import { act, Profiler } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { AppLayout } from '../../shared/components/AppLayout'
import { useCompaniesStore } from '../companies/store'

const { get, me } = vi.hoisted(() => ({ get: vi.fn(), me: vi.fn() }))
vi.mock('../../shared/api/http', () => ({ http: { get } }))
vi.mock('../auth/hooks', () => ({ useMe: me }))
vi.mock('../invitations/hooks', () => ({ useMyInvitations: () => ({}) }))
vi.mock('../transactions/sessionDraft', () => ({ useSessionDraft: () => null }))
vi.mock('../security/hooks', () => ({ useTransactionPinStatus: () => ({ data: { configured: true } }) }))

const user = { id: 'moussa', firstName: 'Moussa', lastName: 'Diallo', email: 'moussa@example.test' }

function membership(id: string) {
  return {
    membershipId: 'member-' + id,
    companyId: id,
    role: 'partner',
    status: 'active',
    company: {
      id,
      name: id,
      businessType: 'transfer',
      transferWorkflows: ['correspondent_collection'],
      enabledModules: ['correspondent_collections'],
      correspondentWorkspace: true,
    },
  }
}

function state(companyId: string, name: string, phone: string, debt: number) {
  return {
    companyId,
    companyName: companyId,
    userId: user.id,
    transfers: [],
    advances: [],
    refunds: [],
    orders: [],
    team: { members: [] },
    finance: {
      clients: [{ id: 'client-' + companyId, name, phone, debt, unresolved: [] }],
      privateTerms: {},
      receipts: [],
    },
  }
}

// Ignore cancellation deliberately so a late reply still reaches the request handler.
function delayed(data: ReturnType<typeof state>) {
  let finish!: () => void
  const promise = new Promise<typeof data>((resolve) => {
    finish = () => resolve(data)
  })
  return { promise, finish }
}

it.each(['avant', 'après'])(
  'isole le dossier lors du changement de société quand l’ancienne réponse arrive %s la nouvelle',
  async (order) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers()
    HTMLDialogElement.prototype.showModal ??= vi.fn()
    HTMLDialogElement.prototype.close ??= vi.fn()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const select = useCompaniesStore.getState().setActiveCompanyId
    const commits: string[] = []
    const record = () => {
      commits.push(host.textContent ?? '')
    }
    const flush = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(20)
      })
    try {
      me.mockReturnValue({ data: { user, memberships: [membership('fouta'), membership('kalo')] } })
      select('fouta')
      client.setQueryData(
        ['correspondent', 'fouta', user.id],
        state('fouta', 'Fatoumata', '+224620000001', 19_900_000),
      )
      const old = delayed(state('fouta', 'Mariama', '+224620000002', 8_400_000))
      const current = delayed(state('kalo', 'Binta', '+224620000003', 0))
      get.mockReset().mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <MemoryRouter initialEntries={['/app/dashboard?vue=clients&id=client-fouta']}>
              <Profiler id="company" onRender={record}>
                <AppLayout />
              </Profiler>
            </MemoryRouter>
          </QueryClientProvider>,
        )
      })
      await act(async () => vi.dynamicImportSettled())
      await flush()
      expect(host.querySelector('dialog')?.textContent).toContain('Fatoumata')
      expect(get.mock.calls[0][0]).toBe('/manager/fouta/correspondent')
      commits.length = 0
      act(() => select('kalo'))
      await flush()
      expect(get.mock.calls[0][1].signal.aborted).toBe(true)
      expect(get.mock.calls[1][0]).toBe('/manager/kalo/correspondent')
      expect(host.textContent).toContain('Ouverture de l’établissement')
      for (const reply of order === 'avant' ? [old, current] : [current, old]) {
        await act(async () => reply.finish())
        await flush()
      }
      expect(host.textContent).toContain('Binta')
      expect(host.querySelector('dialog')?.textContent).toContain('Ce dossier n’est plus disponible')
      expect(commits.length).toBeGreaterThanOrEqual(2)
      for (const frame of commits) {
        expect(frame.replace(/\s/g, '')).not.toMatch(/Fatoumata|Mariama|62000000[12]|19900000|8400000/)
      }
    } finally {
      act(() => root.unmount())
      host.remove()
      client.clear()
      useCompaniesStore.getState().clearActiveCompanyId()
      vi.useRealTimers()
      vi.unstubAllGlobals()
    }
  },
)
