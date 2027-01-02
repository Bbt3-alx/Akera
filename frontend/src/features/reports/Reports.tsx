import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  FileSpreadsheet,
  FileText,
  ChartNoAxesCombined,
  Search,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import Dialog from '../manager/Dialog'
import type { ManagerState } from '../manager/types'
import type { State as HolderState } from '../correspondent/types'
import PeriodPicker from './PeriodPicker'
import { daysPeriod, type Period } from './period'
import './reports.css'

type Audience = 'company' | 'private' | 'shared'
type State = ManagerState | HolderState
type Props = { state: State; hidden: boolean; selected?: string }
type Filters = Period & {
  topic: string
  audience: Audience
  partner?: string
  term?: string
  status?: string
  kind?: string
  desc?: boolean
}
type Cell = number | string | null
type Section = {
  title: string
  columns: string[]
  rows: Cell[][]
  note?: string
  totals?: [string, Cell][]
}
type Report = {
  title: string
  company: string
  scope: string
  period: string
  issued: string
  warnings: string[]
  sections: Section[]
}
const common = {
  summary: 'Synthèse générale',
  transactions: 'Transactions',
  advances: 'Avances et créances',
  cash: 'Mouvements de caisse',
  orders: 'Ordres de retrait',
}
const topics = {
  company: {
    ...common,
    payments: 'Versements effectués',
    partners: 'Correspondants',
    orders: 'Ordres et fonds en transit',
    exchange: 'Change partenaire',
    results: 'Résultats financiers',
    incidents: 'Incidents',
  },
  private: {
    ...common,
    clients: 'Relevé clients',
    profits: 'Bénéfices',
    team: 'Activité des collaborateurs',
  },
  shared: common,
}
const labels = {
  pending: 'À payer',
  partial: 'Partiel',
  paid: 'Payé',
  suspended: 'Suspendu',
  verify: 'À vérifier',
  cancelled: 'Annulé',
  incident: 'Incident',
}
const integer = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 8 })
const display = (v: Cell) =>
  v == null ? 'Non disponible' : typeof v === 'number' ? integer.format(v) : v

function Table({ section: s }: { section: Section }) {
  const [limit, setLimit] = useState(25)
  const numeric = s.columns.map((_, j) => s.rows.some((r) => typeof r[j] === 'number'))
  return (
    <section className="report-table">
      <h3>{s.title}</h3>
      {s.note && <p className="note">{s.note}</p>}
      {s.rows.length === 0 ? (
        <p className="note">Aucune opération sur cette période.</p>
      ) : (
        <div className="report-scroll" tabIndex={0} role="region" aria-label={s.title}>
          <table>
            <thead>
              <tr>
                {s.columns.map((label, i) => (
                  <th key={i} scope="col" className={numeric[i] ? 'numeric' : ''}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.rows.slice(0, limit).map((row, i) => (
                <tr key={i}>
                  {row.map((v, j) => (
                    <td key={j} data-heading={s.columns[j]} className={numeric[j] ? 'numeric' : ''}>
                      {display(v)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {s.rows.length > limit && (
        <button type="button" className="btn" onClick={() => setLimit(limit + 50)}>
          Voir plus · {limit} sur {s.rows.length}
        </button>
      )}
      {!!s.totals?.length && (
        <dl>
          {s.totals.map(([key, v], i) => (
            <div key={i}>
              <dt>{key}</dt>
              <dd>{display(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

function Reading({ report }: { report: Report }) {
  return (
    <article className="report-reading">
      <header>
        <h2>{report.title}</h2>
        <span className="note">
          {report.company} · {report.scope}
        </span>
        <p>
          {report.period} · Généré le {report.issued}
        </p>
      </header>
      {report.warnings.map((w, i) => (
        <p className="notice warn" key={i}>
          {w}
        </p>
      ))}
      {report.sections.map((s, i) => (
        <Table section={s} key={i} />
      ))}
    </article>
  )
}

const mime = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
}
type Format = keyof typeof mime
function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  try {
    a.click()
  } finally {
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1500)
  }
}

function Pdf({ file, report, close }: { file: File; report: Report; close: () => void }) {
  const [reading, setReading] = useState(navigator.pdfViewerEnabled !== true)
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    if (reading || !frame.current) return
    const url = URL.createObjectURL(file)
    frame.current.src = url + '#view=FitH'
    return () => URL.revokeObjectURL(url)
  }, [reading, file])
  return (
    <Dialog title="Aperçu du rapport" wide onClose={close}>
      <div className="report-pdf">
        <div className="report-actions">
          {navigator.pdfViewerEnabled && (
            <button type="button" className="btn" onClick={() => setReading(!reading)}>
              {reading ? 'Afficher le PDF' : 'Lecture'}
            </button>
          )}
          <button type="button" className="btn primary" onClick={() => download(file, file.name)}>
            <ArrowDownToLine size={16} />
            Télécharger le PDF
          </button>
        </div>
        {reading ? (
          <Reading report={report} />
        ) : (
          <iframe title="Rapport PDF" ref={frame} onError={() => setReading(true)} />
        )}
      </div>
    </Dialog>
  )
}

function Loaded({
  base,
  params,
  name,
  refresh,
}: {
  base: string
  params: string
  name: string
  refresh: () => void
}) {
  const [report, setReport] = useState<Report>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<Format>()
  const [pdf, setPdf] = useState<File>()
  const request = useRef<AbortController | null>(null)
  function failed(error: unknown) {
    const stale = error instanceof AppApiError && [401, 403, 404, 409].includes(error.statusCode)
    setReport(undefined)
    setError(
      stale
        ? 'L’accès ou les données ont changé. Actualisez le registre.'
        : 'Rapport indisponible. Vérifiez les filtres ou réduisez la période.',
    )
  }
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    request.current = controller
    const t = window.setTimeout(() => {
      http
        .post<unknown, Report>(base + 'preview', JSON.parse(params), { signal, timeout: 30000 })
        .then((result) => {
          if (!result?.sections?.length) throw Error()
          if (!signal.aborted) setReport(result)
        })
        .catch((e) => {
          if (!signal.aborted) failed(e)
        })
    }, 180)
    return () => {
      window.clearTimeout(t)
      controller.abort()
    }
  }, [base, params])
  async function generate(format: Format) {
    const signal = request.current?.signal
    if (!report || busy || !signal || signal.aborted) return
    setBusy(format)
    try {
      const file = await http.post<unknown, Blob>(base + format, JSON.parse(params), {
        signal,
        timeout: 60000,
        responseType: 'blob',
      })
      if (signal.aborted || document.visibilityState === 'hidden') return
      if (!file.size || !file.type.startsWith(mime[format])) throw Error()
      if (format === 'pdf') setPdf(new File([file], name + '.pdf', { type: mime.pdf }))
      else download(file, name + '.' + format)
    } catch (e) {
      if (!signal.aborted) failed(e)
    } finally {
      if (!signal.aborted) setBusy(undefined)
    }
  }
  if (error)
    return (
      <div className="notice warn" role="alert">
        {error}{' '}
        <button type="button" className="btn" onClick={refresh}>
          Actualiser
        </button>
      </div>
    )
  if (!report)
    return (
      <p role="status" className="note">
        Préparation du rapport…
      </p>
    )
  return (
    <div className="report-result">
      <div className="report-actions" aria-busy={!!busy}>
        <button
          type="button"
          className="btn primary"
          disabled={!!busy}
          onClick={() => void generate('pdf')}
        >
          <FileText size={16} />
          {busy === 'pdf' ? 'Génération…' : 'Aperçu PDF'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!!busy}
          onClick={() => void generate('xlsx')}
        >
          <FileSpreadsheet size={16} />
          {busy === 'xlsx' ? 'Export…' : 'Excel (.xlsx)'}
        </button>
        <button
          type="button"
          className="btn"
          disabled={!!busy}
          onClick={() => void generate('csv')}
        >
          <ArrowDownToLine size={16} />
          {busy === 'csv' ? 'Export…' : 'CSV'}
        </button>
      </div>
      <Reading report={report} />
      {pdf && <Pdf file={pdf} report={report} close={() => setPdf(undefined)} />}
    </div>
  )
}

function Preview({ state, filters }: { state: State; filters: Filters }) {
  const client = useQueryClient()
  const [attempt, retry] = useState(0)
  const [away, setAway] = useState(document.visibilityState === 'hidden')
  useEffect(() => {
    const sync = () => setAway(document.visibilityState === 'hidden')
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [])
  if (away) return null
  const holder = 'memberId' in state
  const base = '/manager/' + state.companyId + (holder ? '/correspondent' : '') + '/reports/'
  const params = JSON.stringify({
    ...filters,
    revision: state.revision,
    ...(holder && { memberId: state.memberId, privateRevision: state.privateRevision }),
  })
  const name = ['akera', filters.audience, filters.topic, filters.from, filters.to]
    .filter(Boolean)
    .join('-')
  function refresh() {
    void client.invalidateQueries({
      queryKey: [holder ? 'correspondent' : 'manager', state.companyId],
    })
    retry((n) => n + 1)
  }
  // Discard a pending export and any open document on scope/filter/revision changes.
  return (
    <Loaded
      key={JSON.stringify([base, params, attempt])}
      base={base}
      params={params}
      name={name}
      refresh={refresh}
    />
  )
}

export function JournalExport({
  state,
  hidden,
  filters,
  count,
}: {
  state: State
  hidden: boolean
  filters: Omit<Filters, 'audience'>
  count: number
}) {
  const [open, setOpen] = useState(false)
  const audience = 'memberId' in state ? 'private' : 'company'
  return (
    <>
      <button
        type="button"
        className="btn report-open"
        disabled={hidden || !count}
        title={hidden ? 'Affichez les montants pour exporter' : undefined}
        onClick={() => setOpen(true)}
      >
        <ArrowDownToLine size={16} />
        Exporter
      </button>
      {open && !hidden && (
        <Dialog wide title="Exporter la sélection" onClose={() => setOpen(false)}>
          <div className="report-modal">
            <p className="note">
              {filters.topic === 'results'
                ? 'Résultat et régularisations de la période'
                : 'Toutes les pages filtrées · ' +
                  count +
                  (count > 1 ? ' transferts' : ' transfert')}
            </p>
            <Preview state={state} filters={{ ...filters, audience }} />
          </div>
        </Dialog>
      )}
    </>
  )
}

export function ReportLink({
  go,
  topic,
}: {
  go: (page: string, id?: string) => void
  topic: string
}) {
  return (
    <button type="button" className="btn" onClick={() => go('reports', topic)}>
      <ChartNoAxesCombined size={16} />
      Rapport
    </button>
  )
}

export default function Reports({ state, hidden, selected }: Props) {
  const holder = 'memberId' in state
  const initial = holder ? 'private' : 'company'
  const [audience, setAudience] = useState<Audience>(initial)
  const [topic, setTopic] = useState(
    selected && Object.hasOwn(topics[initial], selected) ? selected : 'summary',
  )
  const [period, setPeriod] = useState(() => daysPeriod(30))
  const [partner, setPartner] = useState('')
  const [term, setTerm] = useState('')
  const [status, setStatus] = useState('')
  const [kind, setKind] = useState('')
  const journal = topic === 'transactions'
  const individual = holder && topic === 'clients'
  const choose =
    individual ||
    (!holder && ['transactions', 'advances', 'payments', 'partners', 'incidents'].includes(topic))
  function change(next: string, scope: Audience = audience) {
    setAudience(scope)
    setTopic(Object.hasOwn(topics[scope], next) ? next : 'summary')
    setTerm('')
    setPartner('')
    setKind('')
    setStatus('')
  }
  const options = individual
    ? state.finance.clients
    : !holder
      ? state.members.filter((m) => m.role === 'correspondent')
      : []
  const filters = {
    topic,
    audience,
    ...period,
    ...(choose && { partner }),
    ...(journal && { term, kind, status }),
  }
  return (
    <section className="ak-reports">
      <div className="titlebar">
        <h1>Rapports</h1>
      </div>
      <div className="report-filters">
        {holder && (
          <label>
            Destinataire
            <select value={audience} onChange={(e) => change(topic, e.target.value as Audience)}>
              <option value="private">Privé · titulaire</option>
              <option value="shared">Relevé pour l’entreprise</option>
            </select>
          </label>
        )}
        <label>
          Rapport
          <select value={topic} onChange={(e) => change(e.target.value)}>
            {Object.entries(topics[audience]).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <div className="report-date">
          <span>Période</span>
          <PeriodPicker value={period} onChange={setPeriod} />
        </div>
        {choose && (
          <label>
            {individual ? 'Client' : 'Correspondant'}
            <select value={partner} onChange={(e) => setPartner(e.target.value)}>
              <option value="">
                {individual ? 'Tous les clients' : 'Tous les correspondants'}
              </option>
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                  {'phone' in o
                    ? ' · ' + o.phone
                    : options.some((other) => other.id !== o.id && other.name === o.name)
                      ? ' · ' + o.id.slice(-6).toUpperCase()
                      : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {journal && (
          <>
            <label>
              État
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Tous les états</option>
                {Object.entries(labels).map(([k, label]) => (
                  <option value={k} key={k}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Mode
              <select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="">Tous les modes</option>
                <option value="advance">Avance</option>
                <option value="cash">Comptant</option>
              </select>
            </label>
            <label className="report-search">
              Recherche
              <span>
                <Search size={15} aria-hidden />
                <input
                  type="search"
                  maxLength={500}
                  placeholder={audience === 'shared' ? 'Référence' : 'Nom ou référence'}
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                />
              </span>
            </label>
          </>
        )}
      </div>
      {holder && (
        <p className="note">
          {audience === 'shared'
            ? 'Pour l’entreprise. Les taux clients, les bénéfices et la caisse privée sont exclus.'
            : 'Document privé du titulaire. Pour transmettre un relevé, choisissez « Relevé pour l’entreprise ».'}
        </p>
      )}
      {hidden ? (
        <p className="notice" role="status">
          Affichez les montants pour consulter et exporter le rapport.
        </p>
      ) : (
        <Preview state={state} filters={filters} />
      )}
    </section>
  )
}
