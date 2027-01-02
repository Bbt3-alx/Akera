// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AppApiError } from '../../shared/api/types'
import type { ManagerState } from '../manager/types'
import type { State as HolderState } from '../correspondent/types'
import Reports, { JournalExport, ReportLink } from './Reports'

const { post, invalidateQueries } = vi.hoisted(() => ({
  post: vi.fn(),
  invalidateQueries: vi.fn(),
}))
vi.mock('../../shared/api/http', () => ({ http: { post } }))
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries }) }))

const company = {
  companyId: 'entreprise',
  revision: 9,
  members: [
    { id: 'a', role: 'correspondent', name: 'Guichet A' },
    { id: 'b', role: 'employee', name: 'Employé fictif' },
  ],
} as unknown as ManagerState
const holder = {
  companyId: 'entreprise',
  revision: 9,
  privateRevision: 12,
  userId: 'titulaire',
  memberId: 'a',
  finance: { clients: [{ id: 'client-prive', name: 'Awa Fictive', phone: '' }] },
} as unknown as HolderState
const base = '/manager/entreprise/reports/'
const local = '/manager/entreprise/correspondent/reports/'
const preview = {
  title: 'État du registre',
  company: 'Société fictive',
  scope: 'Entreprise',
  period: 'Janvier 2027',
  issued: '30 janvier 2027',
  warnings: ['Ouverture non vérifiable'],
  sections: [
    {
      title: 'Avoirs',
      columns: ['Référence', 'Ouverture GNF', 'Clôture GNF'],
      rows: [['TR-fictif', null, 0]],
      totals: [['Mouvements GNF', 1500000]],
    },
  ],
}
const csv = new Blob(['fictif'], { type: 'text/csv;charset=utf-8' })
const pdf = new Blob(['%PDF-1.4'], { type: 'application/pdf' })
const xlsx = new Blob(['PK'], {
  type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
})
const create = vi.fn((file: Blob) => 'blob:rapport-test-' + file.size)
const revoke = vi.fn()
const download = vi.fn()
let root: Root
let host: HTMLDivElement
const render = (view: ReactNode) => act(() => root.render(view))
const prepare = async () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(250)
  })
const button = (name: string) => {
  const control = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)
  expect(control, name).toBeDefined()
  return control!
}
const click = (name: string) =>
  act(async () => {
    button(name).click()
  })
const choose = (field: string, value: string) =>
  act(() => {
    const label = [...host.querySelectorAll('label')].find((el) =>
      el.textContent?.trimStart().startsWith(field),
    )
    const select = label!.querySelector('select')!
    select.value = value
    expect(select.value).toBe(value)
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
const visible = (value: DocumentVisibilityState) =>
  act(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value })
    document.dispatchEvent(new Event('visibilitychange'))
  })

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date('2027-01-30T08:00:00Z'))
  visible('visible')
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create
      static revokeObjectURL = revoke
    },
  )
  Object.defineProperty(navigator, 'pdfViewerEnabled', { configurable: true, value: true })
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
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    download(this.download)
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  post.mockResolvedValue(preview)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  Reflect.deleteProperty(document, 'visibilityState')
  Reflect.deleteProperty(navigator, 'pdfViewerEnabled')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
  post.mockReset()
})

it('génère le CSV et le classeur du gestionnaire pour les mêmes dates et filtres que la liste', async () => {
  render(<Reports state={company} hidden={false} selected="transactions" />)
  expect(host.textContent).not.toContain('Employé fictif')
  expect(host.textContent).not.toContain('Destinataire')
  choose('Correspondant', 'a')
  choose('État', 'partial')
  choose('Mode', 'advance')
  act(() => {
    const field = host.querySelector('input[type=search]')!
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      'TR-test',
    )
    field.dispatchEvent(new Event('input', { bubbles: true }))
    host.querySelector<HTMLButtonElement>('.report-period-trigger')!.click()
  })
  choose('Afficher les opérations pour', 'Mois dernier')
  await click('Appliquer')
  await prepare()
  const filters = {
    topic: 'transactions',
    audience: 'company',
    revision: 9,
    partner: 'a',
    from: '2026-12-01',
    to: '2026-12-31',
    status: 'partial',
    kind: 'advance',
    term: 'TR-test',
  }
  expect(post).toHaveBeenCalledOnce()
  expect(post).toHaveBeenCalledWith(base + 'preview', filters, expect.anything())
  expect(host.textContent).toContain('Ouverture non vérifiable')
  expect([...host.querySelectorAll('td')].map((td) => td.textContent)).toEqual([
    'TR-fictif',
    'Non disponible',
    '0',
  ])
  expect(host.querySelector('dd')?.textContent?.replace(/\s/g, '')).toBe('1500000')
  post.mockResolvedValueOnce(xlsx).mockResolvedValueOnce(csv)
  await click('Excel (.xlsx)')
  await click('CSV')
  for (const format of ['xlsx', 'csv']) {
    expect(post).toHaveBeenCalledWith(
      base + format,
      filters,
      expect.objectContaining({ responseType: 'blob' }),
    )
    expect(download).toHaveBeenCalledWith(
      expect.stringMatching(
        new RegExp('company-transactions-2026-12-01-2026-12-31\\.' + format + '$'),
      ),
    )
  }
  expect(create.mock.calls.map(([file]) => file.type)).toEqual([xlsx.type, csv.type])
  await vi.advanceTimersByTimeAsync(2000)
  expect(revoke).toHaveBeenCalledTimes(2)
})

it('écarte une réponse privée tardive lors du passage au relevé pour l’entreprise', async () => {
  let resolve!: (value: unknown) => void
  post.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done
    }),
  )
  render(<Reports state={holder} hidden={false} selected="clients" />)
  choose('Client', 'client-prive')
  await prepare()
  expect(post.mock.calls[0][0]).toBe(local + 'preview')
  expect(post.mock.calls[0][1]).toMatchObject({
    topic: 'clients',
    memberId: 'a',
    privateRevision: 12,
    audience: 'private',
    partner: 'client-prive',
  })
  const signal = post.mock.calls[0][2].signal
  choose('Destinataire', 'shared')
  expect(signal.aborted).toBe(true)
  for (const topic of ['profits', 'clients', 'team'])
    expect(host.querySelector('option[value="' + topic + '"]')).toBeNull()
  expect(host.textContent).not.toContain('Awa Fictive')
  await prepare()
  expect(post.mock.calls[1][1]).toMatchObject({
    audience: 'shared',
    topic: 'summary',
    revision: 9,
    privateRevision: 12,
    memberId: 'a',
  })
  expect(post.mock.calls[1][1]).not.toHaveProperty('partner')
  await act(async () => resolve({ ...preview, title: 'Ancienne marge privée' }))
  expect(host.textContent).toContain('État du registre')
  expect(host.textContent).not.toContain('Ancienne marge privée')
})

it('lit le PDF intégré puis libère le document et le rapport privé au changement de périmètre', async () => {
  render(<Reports state={holder} hidden={false} selected="profits" />)
  await prepare()
  post.mockResolvedValueOnce(pdf)
  await click('Aperçu PDF')
  expect(post).toHaveBeenLastCalledWith(
    local + 'pdf',
    post.mock.calls[0][1],
    expect.objectContaining({ responseType: 'blob' }),
  )
  expect(host.querySelector('iframe')?.src).toContain('blob:rapport-test')
  expect(host.querySelector('[target="_blank"]')).toBeNull()
  expect(download).not.toHaveBeenCalled()
  await click('Lecture')
  expect(host.querySelector('dialog')?.textContent).toContain('TR-fictif')
  await click('Afficher le PDF')
  choose('Destinataire', 'shared')
  expect(host.querySelector('dialog, iframe, article')).toBeNull()
  expect(revoke).toHaveBeenCalledTimes(2)
})

it('offre la lecture et le téléchargement du relevé partagé sans lecteur natif', async () => {
  Object.defineProperty(navigator, 'pdfViewerEnabled', { configurable: true, value: false })
  render(<Reports state={holder} hidden={false} />)
  choose('Destinataire', 'shared')
  await prepare()
  post.mockResolvedValueOnce(pdf)
  await click('Aperçu PDF')
  expect(host.querySelector('iframe')).toBeNull()
  expect(host.querySelector('dialog article')?.textContent).toContain('État du registre')
  await click('Télécharger le PDF')
  expect(download).toHaveBeenCalledWith(expect.stringMatching(/shared-summary-.*\.pdf$/))
})

it('exporte toutes les pages filtrées du journal au-delà des lignes visibles', async () => {
  const filters = {
    topic: 'transactions',
    from: '',
    to: '',
    term: 'TR-',
    kind: 'cash',
    status: 'paid',
    desc: false,
  }
  const journal = (count: number, hidden = false) => (
    <JournalExport state={holder} count={count} hidden={hidden} filters={filters} />
  )
  render(journal(0))
  expect(button('Exporter').disabled).toBe(true)
  render(journal(35, true))
  expect(button('Exporter').disabled).toBe(true)
  render(journal(35))
  const rows = Array.from({ length: 35 }, (_, i) => ['TR-' + i, null, 0])
  post.mockResolvedValueOnce({ ...preview, sections: [{ ...preview.sections[0], rows }] })
  await click('Exporter')
  await prepare()
  expect(host.textContent).toContain('35 transferts')
  expect(host.querySelectorAll('tbody tr')).toHaveLength(25)
  await click('Voir plus · 25 sur 35')
  expect(host.querySelectorAll('tbody tr')).toHaveLength(35)
  post.mockResolvedValueOnce(csv)
  await click('CSV')
  expect(post).toHaveBeenLastCalledWith(
    local + 'csv',
    {
      ...filters,
      audience: 'private',
      revision: 9,
      memberId: 'a',
      privateRevision: 12,
    },
    expect.anything(),
  )
})

it('interrompt un export à la demande de masquage et ignore le fichier tardif', async () => {
  render(<Reports state={holder} hidden={false} />)
  await prepare()
  let resolve!: (file: Blob) => void
  post.mockReturnValueOnce(
    new Promise<Blob>((done) => {
      resolve = done
    }),
  )
  await click('Excel (.xlsx)')
  expect(button('CSV').disabled).toBe(true)
  const signal = post.mock.calls[1][2].signal
  render(<Reports state={holder} hidden />)
  expect(signal.aborted).toBe(true)
  await act(async () => resolve(xlsx))
  await prepare()
  expect(host.querySelector('article,dialog')).toBeNull()
  expect(download).not.toHaveBeenCalled()
  expect(post).toHaveBeenCalledTimes(2)
})

it('masque le rapport en arrière-plan et le relit au retour puis à chaque nouvelle révision', async () => {
  render(<Reports state={company} hidden={false} />)
  await prepare()
  visible('hidden')
  expect(host.querySelector('article')).toBeNull()
  visible('visible')
  expect(host.querySelector('article')).toBeNull()
  await prepare()
  expect(post).toHaveBeenCalledTimes(2)
  render(<Reports state={{ ...company, revision: 10 }} hidden={false} />)
  expect(host.querySelector('article')).toBeNull()
  await prepare()
  expect(post.mock.calls[2][1].revision).toBe(10)
})

it.each([403, 409])(
  'écarte les résultats obsolètes en cas de refus %s et permet l’actualisation',
  async (statusCode) => {
    render(<Reports state={company} hidden={false} selected="results" />)
    await prepare()
    post.mockRejectedValueOnce(new AppApiError({ message: 'Changement', statusCode }))
    await click('CSV')
    expect(host.querySelector('article')).toBeNull()
    expect(host.querySelector('[role=alert]')?.textContent).toContain('changé')
    expect(download).not.toHaveBeenCalled()
    await click('Actualiser')
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['manager', 'entreprise'] })
    await prepare()
    expect(host.querySelector('article')).not.toBeNull()
  },
)

it('refuse une réponse HTML reçue à la place d’un fichier Excel', async () => {
  render(<Reports state={company} hidden={false} />)
  await prepare()
  post.mockResolvedValueOnce(new Blob(['indisponible'], { type: 'text/html' }))
  await click('Excel (.xlsx)')
  expect(host.querySelector('[role=alert]')).not.toBeNull()
  expect(download).not.toHaveBeenCalled()
})

it('ouvre le thème demandé depuis un raccourci', async () => {
  const go = vi.fn()
  render(<ReportLink topic="cash" go={go} />)
  await click('Rapport')
  expect(go).toHaveBeenCalledWith('reports', 'cash')
})
