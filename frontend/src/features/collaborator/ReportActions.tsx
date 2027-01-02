import { useEffect, useRef, useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import { money } from '../manager/Dialog'
import { localApi } from './accessData'
import Document from './Document'
import type { State } from './types'

type Filters = {
  term: string
  author: string
  status: string
  kind: string
  from: string
  to: string
}
type Report = {
  companyName: string
  ownerName: string
  viewerName: string
  scope: 'team' | 'personal'
  from: string
  to: string
  filtered: boolean
  rows: {
    at: string
    ref: string
    name: string
    kind: string
    status: string
    amount: number | null
    actor: string
  }[]
  totals: { transfers: number; collected: number; delivered: number; refunded: number }
}

const date = (iso: string) => iso.split('-').reverse().join('/')
function Preview({ report }: { report: Report }) {
  const { rows, totals, from, to } = report
  return (
    <article className="local-paper" aria-label="Aperçu du rapport">
      <header>
        <strong>Akera</strong>
        <span>
          {report.companyName} · Chez {report.ownerName}
        </span>
      </header>
      <h3>{report.scope === 'team' ? 'Activité de l’établissement' : 'Mon activité'}</h3>
      <p className="local-paper-ref">
        {report.viewerName} ·{' '}
        {from || to
          ? [from && 'Du ' + date(from), to && 'au ' + date(to)].filter(Boolean).join(' ')
          : 'Toutes les dates'}
        {report.filtered && ' · Sélection filtrée'}
      </p>
      <dl>
        <div>
          <dt>Transferts et avances</dt>
          <dd>{totals.transfers}</dd>
        </div>
        <div>
          <dt>Encaissé</dt>
          <dd>{money(totals.collected, 'GNF')}</dd>
        </div>
        <div>
          <dt>Remis sur ordre</dt>
          <dd>{money(totals.delivered, 'GNF')}</dd>
        </div>
        <div>
          <dt>Restitué</dt>
          <dd>{money(totals.refunded, 'GNF')}</dd>
        </div>
      </dl>
      <p className="local-paper-ref">
        {rows.length} {rows.length > 1 ? 'opérations' : 'opération'} · Dates en UTC
      </p>
      {rows.map((row, i) => (
        <div className="local-report-row" key={i}>
          <div>
            {row.name}
            <small>
              {row.kind} · {row.ref}
            </small>
          </div>
          <div>
            {row.actor}
            <small>
              {date(row.at.slice(0, 10))} · {row.at.slice(11, 16)}
            </small>
          </div>
          <div>
            {row.amount == null ? '—' : money(row.amount, 'GNF')}
            <small>{row.status}</small>
          </div>
        </div>
      ))}
    </article>
  )
}

function downloadCsv(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

type Props = {
  state: State
  team: boolean
  filters: Filters
  count: number
  hidden: boolean
  refresh?: () => Promise<State>
}

export default function ReportActions({ state, team, filters, count, hidden, refresh }: Props) {
  const { userId, companyId, memberId, revision, privateRevision, permissions } = state
  const [busy, setBusy] = useState<'csv' | 'pdf'>()
  const [error, setError] = useState('')
  const [pdf, setPdf] = useState<{ file: File; report: Report }>()
  const controller = useRef<AbortController | null>(null)
  const controls = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function cancel() {
      controller.current?.abort()
      controller.current = null
      setBusy(undefined)
    }
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', cancel)
      controller.current?.abort()
    }
  }, [])
  if (!userId || (team && !permissions.includes('reports'))) return null
  const disabled = hidden || count === 0 || !!busy
  async function generate(format: 'csv' | 'pdf') {
    if (disabled || controller.current) return
    const request = new AbortController()
    const { signal } = request
    controller.current = request
    setError('')
    setBusy(format)
    const path = localApi + '/' + companyId + '/' + encodeURIComponent(memberId) + '/reports/'
    const scope = team ? 'team' : 'personal'
    const params = { ...filters, scope, revision, privateRevision }
    const options = { timeout: 30000, signal }
    const filename =
      'akera-' +
      (team ? 'etablissement' : 'mon-activite') +
      '-' +
      new Date().toISOString().slice(0, 10)
    try {
      const [file, report] = await Promise.all([
        http.post<unknown, Blob>(path + format, params, { ...options, responseType: 'blob' }),
        format === 'pdf'
          ? http.post<unknown, Report>(path + 'preview', params, options)
          : undefined,
      ])
      if (
        signal.aborted ||
        !controls.current?.isConnected ||
        controls.current.closest('[hidden],[inert]')
      )
        return
      if (!file.size || !file.type.startsWith(format === 'csv' ? 'text/csv' : 'application/pdf'))
        throw Error()
      if (format === 'csv') {
        downloadCsv(file, filename + '.csv')
      } else {
        if (!report || report.scope !== scope || report.rows.length !== count) throw Error()
        setPdf({ file: new File([file], filename + '.pdf', { type: 'application/pdf' }), report })
      }
    } catch (e) {
      if (signal.aborted) return
      const stale = e instanceof AppApiError && [403, 409].includes(e.statusCode)
      setError(
        stale
          ? 'L’activité ou vos droits ont changé. Vérifiez la liste avant de réessayer.'
          : 'Export indisponible. Vérifiez votre connexion et réessayez.',
      )
      if (stale) void refresh?.().catch(() => undefined)
    } finally {
      if (controller.current === request) {
        controller.current = null
        setBusy(undefined)
      }
    }
  }
  return (
    <div ref={controls} className="local-exports">
      <button
        type="button"
        className="btn"
        disabled={disabled}
        onClick={() => void generate('csv')}
      >
        <Download size={16} aria-hidden />
        {busy === 'csv' ? 'Export…' : 'Exporter en CSV'}
      </button>
      <button
        type="button"
        className="btn primary"
        disabled={disabled}
        onClick={() => void generate('pdf')}
      >
        <FileText size={16} aria-hidden />
        {busy === 'pdf' ? 'Génération…' : 'Rapport PDF'}
      </button>
      {error && <p role="alert">{error}</p>}
      {pdf && !hidden && (
        <Document file={pdf.file} close={() => setPdf(undefined)}>
          <Preview report={pdf.report} />
        </Document>
      )}
    </div>
  )
}
