// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppApiError } from '../../shared/api/types'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import { useCompanyLogo, type CompanyLogoAccess } from './companyLogoAccess'

const { get, patch } = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }))
vi.mock('../../shared/api/http', () => ({ http: { get, patch } }))
const original = { companyId: 'kalo', userId: 'me', revision: 0, logo: '' }
const pixels = 'A'.repeat(9216)
let root: Root, client: QueryClient, access: CompanyLogoAccess

function Viewer() {
  const logo = useCompanyLogo('kalo', 'me')
  useEffect(() => { access = logo }, [logo])
  return null
}
async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(20) })
}
async function start(value = original) {
  get.mockResolvedValue(value)
  await act(async () => root.render(<QueryClientProvider client={client}><Viewer /></QueryClientProvider>))
  await settle()
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  get.mockReset()
  patch.mockReset()
  useAuthStore.getState().setAccessToken('fake-session')
  useCompaniesStore.getState().setActiveCompanyId('kalo')
  root = createRoot(document.createElement('div'))
  client = new QueryClient()
})
afterEach(() => {
  act(() => root.unmount())
  client.clear()
  useAuthStore.setState({ accessToken: null })
  useCompaniesStore.setState({ activeCompanyId: null })
  sessionStorage.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it.each([{ companyId: 'ailleurs' }, { userId: 'autre' }, { revision: -1 }, { logo: 'invalide' }])(
  'refuse un logo hors du périmètre ou invalide (%s)', async (invalid) => {
    await start({ ...original, logo: pixels, ...invalid })
    expect(access.data).toBeUndefined()
    await expect(access.save('', 1)).rejects.toThrow('indisponible')
    expect(patch).not.toHaveBeenCalled()
  },
)
it('enregistre et retire le logo avec sa propre révision et refuse une ancienne version', async () => {
  await start()
  expect(get).toHaveBeenCalledWith('/manager/kalo/company-logo', expect.objectContaining({ signal: expect.anything() }))
  patch.mockResolvedValueOnce({ ...original, revision: 1, logo: pixels })
  await act(async () => { await access.save(pixels, 0) })
  await settle()
  expect(patch.mock.calls[0][1]).toEqual({ logo: pixels, revision: 0 })
  expect(access.data?.logo).toBe(pixels)
  await act(async () => { await expect(access.save('', 0)).rejects.toThrow('changé') })
  expect(patch).toHaveBeenCalledTimes(1)
  patch.mockResolvedValueOnce({ ...original, revision: 2 })
  await act(async () => { await access.save('', 1) })
  await settle()
  expect(access.data).toEqual({ ...original, revision: 2 })
})
it('masque le logo immédiatement en cas de refus et ignore le détail privé', async () => {
  await start({ ...original, logo: pixels })
  patch.mockRejectedValueOnce(new AppApiError({ statusCode: 403, message: 'privé' }))
  await act(async () => { await expect(access.save('', 0)).rejects.toThrow('indisponible') })
  expect(access.data).toBeUndefined()
})
it('ne réinjecte pas une réponse tardive après un changement d’entreprise', async () => {
  await start()
  let finish!: () => void
  patch.mockImplementationOnce(() => new Promise((resolve) => {
    finish = () => resolve({ ...original, revision: 1, logo: pixels })
  }))
  let sent!: Promise<void>
  await act(async () => { sent = access.save(pixels, 0) })
  act(() => useCompaniesStore.getState().setActiveCompanyId('other'))
  await act(async () => {
    finish()
    await expect(sent).rejects.toThrow('non confirmée')
  })
  expect(access.data).toBeUndefined()
  expect(JSON.stringify(client.getQueriesData({}))).not.toContain(pixels)
})
