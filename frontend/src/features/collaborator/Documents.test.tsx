// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi, expect, beforeEach, afterEach, it } from 'vitest'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import Document from './Document'
import Activity from './Activity'
import type { ClientReceipt, State } from './types'

vi.mock('../../shared/api/http', () => ({ http: { post: vi.fn() } }))
let el: HTMLDivElement
let root: Root
const post = vi.mocked(http.post)
const create = vi.fn(() => 'blob:document-local')
const revoke = vi.fn()
const download = vi.fn()
const file = new File(['%PDF-1.4'], 'recu.pdf', { type: 'application/pdf' })
const receipt: ClientReceipt = {
  id: 'r',
  ref: 'CLI-test',
  client: 'Anita Fictive',
  at: '2027-01-01T10:00:00.000Z',
  kind: 'cash',
  beneficiary: 'Prénom d’origine',
  transferId: 't',
  transferRef: 'TR-test',
  total: 1000000,
  gross: 16500000,
  amount: 16500000,
  balance: 0,
  allocations: [],
}
const activity = {
  id: 'event',
  ref: 'TR-test',
  at: receipt.at,
  name: receipt.client,
  actor: 'Aïssatou',
  actorKey: 'a'.repeat(24),
  kind: 'cash' as const,
  status: 'pending',
  amount: 16500000,
  mine: true,
}
const state: State = {
  companyName: 'Entreprise fictive',
  name: 'Aïssatou',
  ownerName: 'Moussa',
  companyId: 'c',
  memberId: 'm',
  userId: 'u',
  permissions: ['transfer', 'reports'],
  revision: 7,
  privateRevision: 12,
  clientRate: 16.5,
  settings: { roundGNF: 100, roundFCFA: 100 },
  receipts: [receipt],
  transfers: [],
  clients: [],
  debts: [],
  orders: [],
  activity: [
    activity,
    {
      ...activity,
      id: 'peer',
      ref: 'TR-autre',
      name: 'Autre client',
      actor: 'Ibrahima',
      actorKey: 'b'.repeat(24),
      mine: false,
    },
  ],
}
const report = {
  scope: 'team',
  companyName: state.companyName,
  ownerName: state.ownerName,
  viewerName: state.name,
  from: '',
  to: '',
  filtered: true,
  rows: [{ ...activity, kind: 'Transfert', status: 'À payer' }],
  totals: { transfers: 1, collected: 16500000, delivered: 0, refunded: 0 },
}
const render = (view: ReactNode) => act(() => root.render(view))
const click = async (label: string) =>
  act(async () => {
    const button = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(label))
    expect(button).toBeDefined()
    button!.click()
  })
const list = (reports = true, hidden = false) => (
  <Activity
    reports={reports}
    state={state}
    hidden={hidden}
    navigate={vi.fn()}
    receipt={vi.fn()}
    query="Anita"
  />
)
const compact = () => el.textContent?.replace(/\s/g, '')
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create
      static revokeObjectURL = revoke
    },
  )
  Object.defineProperty(navigator, 'pdfViewerEnabled', { configurable: true, value: true })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    download(this.download)
  })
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
  el = document.createElement('div')
  document.body.append(el)
  root = createRoot(el)
})
afterEach(() => {
  act(() => root.unmount())
  el.remove()
  Reflect.deleteProperty(navigator, 'pdfViewerEnabled')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  post.mockReset()
})

it('présente le reçu original dans Akera et permet de lire le PDF sans nouvel onglet', async () => {
  render(<Document file={file} receipt={receipt} close={vi.fn()} />)
  expect(compact()).toContain('Prénomd’origine')
  expect(compact()).toContain('16500000GNF')
  expect(el.querySelector('a[download]')?.getAttribute('download')).toBe('recu.pdf')
  expect(el.querySelector('[target="_blank"]')).toBeNull()
  await click('Afficher le PDF')
  expect(el.querySelector('iframe')?.src).toContain('blob:document-local')
  await click('Lecture')
  expect(compact()).toContain('CLI-test')
  render(null)
  expect(revoke.mock.calls.length).toBe(create.mock.calls.length)
  expect(download).not.toHaveBeenCalled()
})

it('garde chaque affectation lisible sans lecteur PDF et préserve le bénéficiaire du collègue', () => {
  Object.defineProperty(navigator, 'pdfViewerEnabled', { configurable: true, value: false })
  const row: ClientReceipt = {
    ...receipt,
    kind: 'repayment',
    amount: 2000000,
    balance: 3000000,
    allocations: [
      { ref: 'TR-ancien', transferId: 'v', amount: 1500000, balance: 0 },
      { ref: 'TR-récent', transferId: 'w', amount: 500000, balance: 3000000 },
    ],
  }
  render(<Document file={file} receipt={row} close={vi.fn()} />)
  expect(compact()).toContain('TR-ancien1500000GNF')
  expect(compact()).toContain('TR-récent500000GNF')
  expect(compact()).toContain('3000000GNF')
  expect(compact()).not.toContain('Prénomd’origine')
  expect(el.querySelector('iframe, object')).toBeNull()
})

it('exporte uniquement les filtres et révisions de l’activité personnelle, même avec Rapports', async () => {
  post.mockResolvedValue(new Blob(['entete'], { type: 'text/csv;charset=utf-8' }))
  render(list(false))
  await click('Exporter en CSV')
  expect(post).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledWith(
    '/manager/collaborator/c/m/reports/csv',
    {
      scope: 'personal',
      term: 'Anita',
      kind: '',
      status: '',
      from: '',
      to: '',
      author: '',
      revision: 7,
      privateRevision: 12,
    },
    expect.objectContaining({ responseType: 'blob' }),
  )
  expect(download).toHaveBeenCalledWith(expect.stringMatching(/^akera-mon-activite-.*\.csv$/))
})
it('présente le rapport collectif filtré puis ferme le document au changement de droits', async () => {
  post.mockResolvedValueOnce(file).mockResolvedValueOnce(report)
  render(list())
  await click('Rapport PDF')
  const dialog = el.querySelector('dialog')
  expect(dialog?.textContent).toContain('Anita Fictive')
  expect(dialog?.textContent).not.toContain('Autre client')
  expect(post.mock.calls.every(([, body]) => (body as { scope: string }).scope === 'team')).toBe(
    true,
  )
  render(
    <Activity
      reports
      state={{ ...state, permissions: ['transfer'], activity: [activity] }}
      hidden={false}
      receipt={vi.fn()}
      navigate={vi.fn()}
    />,
  )
  expect(el.querySelector('dialog')).toBeNull()
  expect(revoke).toHaveBeenCalled()
})
it('ne télécharge rien en cas de masquage pendant la réponse', async () => {
  let finish!: (blob: Blob) => void
  post.mockReturnValueOnce(
    new Promise<Blob>((resolve) => {
      finish = resolve
    }),
  )
  render(list())
  await click('Exporter en CSV')
  render(list(true, true))
  await act(async () => finish(new Blob(['test'], { type: 'text/csv' })))
  await click('Rapport PDF')
  expect(post).toHaveBeenCalledOnce()
  expect(download).not.toHaveBeenCalled()
})
it('refuse un export périmé et ne transforme pas une erreur en document', async () => {
  post.mockRejectedValueOnce(new AppApiError({ message: 'Périmé', statusCode: 409 }))
  render(list())
  await click('Exporter en CSV')
  expect(el.querySelector('[role=alert]')?.textContent).toContain('changé')
  expect(download).not.toHaveBeenCalled()
})
