import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Banknote,
  ChartLine,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  Download,
  ListRestart,
  Pencil,
  Printer,
  Send,
  Share2,
} from 'lucide-react'
import { http } from '../../shared/api/http'
import PeriodPicker from '../reports/PeriodPicker'
import { daysPeriod, utcToday } from '../reports/period'
import { JournalExport } from '../reports/Reports'
import Dialog, { money } from './Dialog'
import { ChangeForm, IncidentForm, PaymentForm, ShareCode, VerifyForm } from './PaymentsForms'
import type { ManagerProps, ManagerState } from './types'
import type { Receipt, Transfer, TransferStatus } from './paymentTypes'
import './payments.css'

const states: Record<TransferStatus, [string, string]> = {
  pending: ['À payer', 'wait'],
  partial: ['Partiel', 'part'],
  paid: ['Payé', 'ok'],
  suspended: ['Suspendu', 'stop'],
  verify: ['À vérifier', 'wait'],
  cancelled: ['Annulé', ''],
  incident: ['Incident', 'stop'],
}
const labels = Object.entries(states)
const day = 86400000
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const fullDate = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'UTC',
})
const clean = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Mark}/gu, '')
    .trim()
    .toLowerCase()
const payable = (t: Transfer) => t.status === 'pending' || t.status === 'partial'
const fmt = (s: string) => fullDate.format(Date.parse(s))

function Status({ t }: { t: Transfer }) {
  const [label, tone] = states[t.status]
  return <span className={'badge ' + tone}>{label}</span>
}

export function PaymentRows({
  rows,
  hidden,
  onSelect,
  desc,
  sort,
}: {
  rows: Transfer[]
  hidden: boolean
  onSelect: (id: string) => void
  desc?: boolean
  sort?: () => void
}) {
  return (
    <table className="tbl payment-list" aria-label="Transferts clients">
      <thead>
        <tr>
          <th className="date" aria-sort={sort ? (desc ? 'descending' : 'ascending') : undefined}>
            {sort ? (
              <button className="headsort" onClick={sort}>
                Date {desc ? '↓' : '↑'}
              </button>
            ) : (
              'Date'
            )}
          </th>
          <th>Bénéficiaire</th>
          <th className="ref">Référence</th>
          <th className="num">Montant initial</th>
          <th className="method">Mode</th>
          <th>État</th>
          <th className="end" />
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id} onClick={() => onSelect(t.id)}>
            <td className="date">{date.format(Date.parse(t.at))}</td>
            <td>
              <button className="who" aria-label={'Ouvrir ' + t.beneficiary + ' ' + t.ref}>
                <span className="round" aria-hidden="true">
                  {t.beneficiary[0]?.toUpperCase()}
                </span>
                <span>{t.beneficiary}</span>
              </button>
            </td>
            <td className="ref muted">{t.externalRef ?? t.ref}</td>
            <td className="num">
              <span className={'money' + (t.initial >= 100000000 ? ' long' : '')}>
                {money(t.initial, 'FCFA', hidden)}
              </span>
            </td>
            <td className="method muted">{t.advance ? 'Avance' : 'Comptant'}</td>
            <td className="status">
              <Status t={t} />
            </td>
            <td className="end muted">
              <ChevronRight size={14} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Summary({
  rows,
  hidden,
  days,
  end,
}: {
  rows: Transfer[]
  hidden: boolean
  days: number
  end: number
}) {
  const total = rows.reduce((n, t) => n + t.total, 0)
  const paid = rows.reduce((n, t) => n + t.paid, 0)
  const due = rows.reduce((n, t) => n + (payable(t) ? t.total - t.paid : 0), 0)
  const first = days
    ? end - days + 1
    : rows.reduce((minimum, t) => Math.min(minimum, Math.floor(Date.parse(t.at) / day)), end)
  const length = Math.min(30, Math.max(2, days || 30))
  const bins: number[] = Array.from({ length }, () => 0)
  const span = days ? days : Math.max(1, end - first + 1)
  for (const t of rows) {
    const index = Math.floor(((Math.floor(Date.parse(t.at) / day) - first) * length) / span)
    if (index >= 0 && index < length) bins[index] += t.total
  }
  const max = Math.max(...bins, 1)
  return (
    <section className="split" aria-label="Synthèse des transferts filtrés">
      <div>
        <div>
          <p className="muted">Montant des transferts</p>
          <p className="value">{money(total, 'FCFA', hidden)}</p>
          <p className="meta">
            {rows.length} transfert{rows.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="stats">
          <div className="pair">
            Versé <span className="money">{money(paid, 'FCFA', hidden)}</span>
          </div>
          <div className="pair">
            À verser <span className="money">{money(due, 'FCFA', hidden)}</span>
          </div>
        </div>
      </div>
      <div className="lineplot">
        {hidden ? (
          <p className="muted">Montants masqués</p>
        ) : (
          <>
            <svg
              className="trend"
              viewBox="0 0 360 160"
              preserveAspectRatio="none"
              aria-label="Montants des transferts par période"
              role="img"
            >
              <polyline
                stroke="var(--green)"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
                fill="none"
                points={bins
                  .map((n, i) =>
                    (i * 360) / (length - 1) + ',' + (154 - (144 * (days === 1 ? total : n)) / max),
                  )
                  .join(' ')}
              />
            </svg>
            <div className="pair tiny muted">
              <span>{date.format(first * day)}</span>Transferts<span>{date.format(end * day)}</span>
            </div>
          </>
        )}
      </div>
      <div className="distribution">
        <p>État des transferts</p>
        <div>
          {labels.map(([key, [label, tone]]) => {
            const n = rows.filter((t) => t.status === key).length
            if (!n) return null
            return (
              <div key={key}>
                <div className="pair meta">
                  {label}
                  <span>{n}</span>
                </div>
                <div className="bar-track">
                  <i className={tone} style={{ width: (100 * n) / rows.length + '%' }} />
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function Journal({
  onSelect,
  start,
  ...props
}: ManagerProps & { onSelect: (id: string) => void; start: () => void }) {
  const { state, page, selected, hidden } = props
  const advances = page === 'advances',
    incidents = page === 'incidents'
  const [query, setQuery] = useState('')
  const [period, setPeriod] = useState(() =>
    daysPeriod(advances || incidents || page === 'payments' || selected === 'verify' ? 0 : 30),
  )
  const [status, setStatus] = useState(
    page === 'payments' ? 'due' : selected === 'verify' ? 'verify' : 'all',
  )
  const [partner, setPartner] = useState(
    advances && state.members.some((m) => m.id === selected) ? selected : '',
  )
  const [summary, setSummary] = useState(false)
  const [desc, setDesc] = useState(true)
  const [index, setIndex] = useState(1)
  const end = Date.parse(period.to || utcToday()) / day
  const days = period.from ? end - Date.parse(period.from) / day + 1 : 0
  const list = state.transfers
    .filter((t) => {
      if (
        (advances && !t.advance) ||
        (incidents && !state.incidents.some((row) => row.transferId === t.id))
      )
        return false
      if (partner && t.correspondentId !== partner) return false
      if (status === 'due' ? !payable(t) : status !== 'all' && status !== t.status) return false
      if (period.from && (t.at.slice(0, 10) < period.from || t.at.slice(0, 10) > period.to))
        return false
      const code = t.mobileId ? '' : t.code
      return clean([t.ref, t.externalRef, t.beneficiary, t.client, code].join(' ')).includes(clean(query))
    })
    .sort((a, b) => (Date.parse(a.at) - Date.parse(b.at)) * (desc ? -1 : 1))
  const pages = Math.ceil(list.length / 10)
  const current = Math.min(index, pages)
  const reset = () => {
    setQuery('')
    setPartner('')
    setPeriod(daysPeriod(0))
    setStatus('all')
    setIndex(1)
    setDesc(true)
  }
  const sort = () => {
    setDesc(!desc)
    setIndex(1)
  }
  const outstanding = state.advances
    .filter((a) => list.some((t) => t.id === a.transferId))
    .reduce((sum, a) => sum + a.due, 0)
  return (
    <>
      <div className="titlebar">
        <h1>{advances ? 'Avances et créances' : incidents ? 'Incidents' : 'Transactions'}</h1>
        {!advances && !incidents && (
          <button className="btn primary" onClick={start}>
            <Send size={16} />
            Payer
          </button>
        )}
      </div>
      <div className="strip report-journal">
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(1)
          }}
          placeholder="Nom ou référence"
          aria-label="Rechercher un transfert"
        />
        <PeriodPicker
          value={period}
          onChange={(p) => {
            setPeriod(p)
            setIndex(1)
          }}
        />
        <select
          value={status}
          aria-label="État"
          onChange={(e) => {
            setStatus(e.target.value)
            setIndex(1)
          }}
        >
          <option value="all">Tous les états</option>
          <option value="due">À verser</option>
          {labels.map(([value, [label]]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </select>
        {advances && (
          <select
            value={partner}
            aria-label="Correspondant"
            onChange={(e) => {
              setPartner(e.target.value)
              setIndex(1)
            }}
          >
            <option value="">Tous les correspondants</option>
            {state.members
              .filter((m) => m.role === 'correspondent')
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        )}
        <JournalExport
          state={state}
          hidden={hidden}
          count={list.length}
          filters={{
            ...period,
            topic: advances ? 'advanceList' : incidents ? 'incidentList' : 'transactions',
            status,
            term: query,
            partner,
            desc,
          }}
        />
        <button className="facet mobile-sort" onClick={sort}>
          Date {desc ? '↓' : '↑'}
        </button>
        <button className="icon" onClick={reset} aria-label="Effacer les filtres">
          <ListRestart size={16} />
        </button>
        <button className="facet right" onClick={() => props.go(advances ? 'transactions' : 'advances')}>
          {advances ? 'Transactions' : 'Avances'}
        </button>
        <button className="facet" aria-pressed={summary} onClick={() => setSummary(!summary)}>
          <ChartLine size={16} />
          Synthèse
        </button>
      </div>
      {advances && (
        <p className="line">
          Créance sur les correspondants <strong>{money(outstanding, 'GNF', hidden)}</strong>
        </p>
      )}
      {incidents && (
        <div className="stack">
          {state.transits
            .filter((r) => r.status === 'blocked')
            .map((r) => (
              <button key={r.id} className="account" onClick={() => props.go('transit', r.id)}>
                Écart de remise · {r.ref}
                <span className="money">{money(r.amount, 'FCFA', hidden)}</span>
                <ChevronRight size={16} />
              </button>
            ))}
        </div>
      )}
      {list.length === 0 ? (
        <div className="empty" role="status">
          <h2>
            {incidents
              ? 'Aucun trop-versé trouvé'
              : advances
                ? 'Aucune avance trouvée'
                : 'Aucun transfert trouvé'}
          </h2>
          <p className="note">Vérifiez la référence ou élargissez la période.</p>
          <button className="btn" onClick={reset}>
            Effacer les filtres
          </button>
        </div>
      ) : (
        <>
          {summary && <Summary rows={list} hidden={hidden} days={days} end={end} />}
          <PaymentRows
            rows={list.slice((current - 1) * 10, current * 10)}
            hidden={hidden}
            onSelect={onSelect}
            desc={desc}
            sort={sort}
          />
          <div className="pair pagination">
            <span className="meta" role="status">
              {list.length} résultat{list.length > 1 ? 's' : ''} · Page {current} sur {pages}
            </span>
            <div className="group">
              <button
                className="icon"
                disabled={current <= 1}
                aria-label="Page précédente"
                onClick={() => setIndex(current - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="icon"
                disabled={current >= pages}
                aria-label="Page suivante"
                onClick={() => setIndex(current + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </>
      )}
    </>
  )
}

function ReceiptActions({
  receipt,
  company,
  hidden,
}: {
  receipt: Receipt
  company: string
  hidden: boolean
}) {
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  async function download(print: boolean) {
    if (loading) return
    setLoading(true)
    setMessage('')
    try {
      const blob = await http.get<Blob, Blob>(
        '/manager/' + company + '/receipts/' + encodeURIComponent(receipt.ref),
        { responseType: 'blob' },
      )
      const url = URL.createObjectURL(blob)
      if (print) {
        const frame = document.createElement('iframe')
        frame.title = 'Impression du reçu'
        frame.className = 'payment-print'
        frame.src = url
        frame.onload = () => {
          try {
            frame.contentWindow?.print()
          } catch {
            setMessage('Téléchargez le PDF pour l’imprimer.')
          }
        }
        document.body.append(frame)
        window.setTimeout(() => frame.remove(), 120000)
      } else {
        const link = document.createElement('a')
        link.href = url
        link.download = receipt.ref + '.pdf'
        link.click()
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 120000)
    } catch {
      setMessage('Reçu indisponible. Relancez le téléchargement sans refaire le versement.')
    } finally {
      setLoading(false)
    }
  }
  const fcfa = (n: number) => money(n, 'FCFA', hidden)
  return (
    <div className="stacked payment-receipt">
      <h3>{receipt.kind === 'refund' ? 'Remboursement' : 'Reçu de versement'}</h3>
      <p className="meta">
        {receipt.ref} · {fmt(receipt.at)}
      </p>
      <p>
        {receipt.beneficiary} · {money(receipt.amount, receipt.currency, hidden)}
      </p>
      {receipt.kind === 'payment' && (
        <p className="note">
          Cumul {fcfa(receipt.cumulative)} ·{' '}
          {receipt.remaining ? 'Reste ' + fcfa(receipt.remaining) : 'Règlement intégral'}
        </p>
      )}
      <div className="row">
        <button className="btn" disabled={loading} onClick={() => download(false)}>
          <Download size={15} />
          PDF
        </button>
        <button className="btn quiet" disabled={loading} onClick={() => download(true)}>
          <Printer size={15} />
          Imprimer
        </button>
      </div>
      {message && <p role="alert">{message}</p>}
    </div>
  )
}

type Panel = 'detail' | 'verify' | 'share' | 'code' | 'prepare' | 'change' | 'incident' | 'receipt'
function Details({
  state,
  hidden,
  go,
  t,
  show,
}: ManagerProps & { t: Transfer; show: (panel: Panel) => void }) {
  const correspondent = state.members.find((m) => m.id === t.correspondentId)
  const mobileId = t.mobileId
  const advance = state.advances.find((a) => a.transferId === t.id)
  const incident = state.incidents.find((a) => a.transferId === t.id)
  const refund = state.refunds.find((r) => r.transferId === t.id)
  const covering = state.reserves?.entries.find((e) => e.id === refund?.id)
  const fcfa = (value: number) => money(value, 'FCFA', hidden)
  const gnf = (value: number) => money(value, 'GNF', hidden)
  return (
    <>
      <div>
        <div className="pair">
          <span className="value">{fcfa(t.total)}</span>
          <Status t={t} />
        </div>
        <h3>{t.beneficiary}</h3>
        {t.externalRef && <p className="meta">Registre · {t.externalRef}</p>}
      </div>
      <div>
        <div className="trail">
          <CircleCheck size={16} />
          <div>
            {t.externalRef ? 'Transfert repris' : t.advance ? 'Avance confirmée' : 'Collecte confirmée'}
            <small>
              {fmt(t.at)} · {correspondent?.name}
            </small>
          </div>
        </div>
        {!!t.previous && !t.installments?.length && (
          <div className="trail">
            <CircleCheck size={16} />
            <div>
              Déjà versé · {fcfa(t.previous)}
              <small>Avant la reprise</small>
            </div>
          </div>
        )}
        {t.installments?.map((row) => (
          <div className="trail" key={row.reference}>
            {row.proof || row.verified ? <CircleCheck size={16} /> : <Clock size={16} />}
            <div>
              {fcfa(row.amount)} · {row.actor}
              <small>
                {date.format(Date.parse(row.at))} · Registre {row.reference}
              </small>
              <small>
                {row.proof
                  ? hidden
                    ? 'Justificatif renseigné'
                    : row.proof
                  : row.verified
                    ? 'Justifié après vérification'
                    : 'Justificatif manquant'}
              </small>
            </div>
          </div>
        ))}
        {state.payments
          .filter((p) => p.transferId === t.id)
          .reverse()
          .map((p) => (
            <div className="trail" key={p.id}>
              <CircleCheck size={16} />
              <div>
                {fcfa(p.amount)} · {p.actor}
                <small>
                  {fmt(p.at)} · {p.cashId === 'main' ? 'Caisse principale' : 'Caisse de ' + p.actor}
                </small>
                <small>Solde restant {fcfa(p.remaining)}</small>
                {!mobileId && (
                  <details>
                    <summary>Contrôle d’identité</summary>
                    {p.documentNumber ? (
                      <p>
                        {p.documentType} · {hidden ? '••••' : p.documentNumber}
                      </p>
                    ) : (
                      'Pièce vérifiée'
                    )}
                  </details>
                )}
              </div>
            </div>
          ))}
        <div className="trail">
          {payable(t) ? <Clock size={16} /> : <CheckCheck size={16} />}
          <div>
            {payable(t) ? 'Reste à payer · ' + fcfa(t.total - t.paid) : states[t.status][0]}
            <small>
              {mobileId
                ? 'Dépôt Mobile Money'
                : payable(t)
                  ? 'Aucune réservation de FCFA'
                  : 'Paiement indisponible'}
            </small>
          </div>
        </div>
      </div>
      {t.status === 'verify' && (
        <p className="notice warn">
          Justificatif manquant. Le solde de {fcfa(t.total - t.paid)} est bloqué jusqu’à vérification.
        </p>
      )}
      {!mobileId && t.request && (
        <p className="notice warn">En attente de décision · {t.request.reason}</p>
      )}
      {advance?.unrecoverable && (
        <p className="notice warn">
          Impayé signalé. Le correspondant reste redevable et le bénéficiaire conserve son droit au
          retrait.
        </p>
      )}
      <dl>
        <div className="line">
          <dt>Montant initial</dt>
          <dd>{fcfa(t.initial)}</dd>
        </div>
        <div className="line">
          <dt>Déjà versé</dt>
          <dd>{fcfa(t.paid)}</dd>
        </div>
        <div className="line">
          <dt>{advance ? 'Client à crédit' : 'Expéditeur'}</dt>
          <dd>{t.client}</dd>
        </div>
        <div className="line">
          <dt>Part entreprise encaissée</dt>
          <dd>{gnf(t.held)}</dd>
        </div>
        {advance && (
          <div className="line">
            <dt>Créance entreprise</dt>
            <dd>{gnf(advance.due)}</dd>
          </div>
        )}
        {refund && (
          <>
            <div className="line">
              <dt>Remboursement {refund.paid ? 'effectué' : 'à remettre'}</dt>
              <dd>{gnf(refund.amount)}</dd>
            </div>
            {covering && (
              <div className="line">
                <dt>Reste à couvrir</dt>
                <dd>{gnf(covering.missing)}</dd>
              </div>
            )}
          </>
        )}
        {incident && (
          <div className="line">
            <dt>Trop-versé à régulariser</dt>
            <dd>{fcfa(incident.remaining)}</dd>
          </div>
        )}
      </dl>
      {mobileId && (
        <button className="btn primary large" onClick={() => go('mobileMoney', mobileId)}>
          {payable(t) ? 'Traiter le dépôt Mobile Money' : 'Voir l’opération Mobile Money'}
        </button>
      )}
      {!mobileId && payable(t) && (
        <button className="btn primary large" onClick={() => show('code')}>
          <Banknote size={16} />
          Préparer un versement
        </button>
      )}
      {!mobileId && payable(t) && t.code && t.shareable && (
        <button className="btn" onClick={() => show('share')}>
          <Share2 size={16} />
          Partager le nouveau code
        </button>
      )}
      {!mobileId && t.status === 'verify' && (
        <button className="btn primary" onClick={() => show('verify')}>
          Vérifier le dossier
        </button>
      )}
      {!mobileId && (payable(t) || t.request) && (
        <button className="btn" onClick={() => show('change')}>
          <Pencil size={16} />
          {t.request ? 'Examiner la demande' : 'Correction ou annulation'}
        </button>
      )}
      {!mobileId && t.status === 'incident' && (
        <button className="btn primary" onClick={() => show('incident')}>
          Régulariser le trop-versé
        </button>
      )}
      {state.receipts
        .filter((r) => r.transferId === t.id)
        .map((r) => (
          <ReceiptActions key={r.id} receipt={r} company={state.companyId} hidden={hidden} />
        ))}
      {t.history.length > 0 && (
        <details>
          <summary>Historique du dossier</summary>
          {t.history
            .slice()
            .reverse()
            .map((h, i) => (
              <div className="trail" key={i}>
                <CircleCheck size={16} />
                <div>
                  {hidden ? 'Opération enregistrée' : h.label}
                  <small>
                    {fmt(h.at)} · {h.actor}
                  </small>
                  {h.reason && <p className="note">{h.reason}</p>}
                  {!hidden && h.proofs?.map((proof) => <small key={proof}>{proof}</small>)}
                </div>
              </div>
            ))}
        </details>
      )}
    </>
  )
}

export default function Payments(props: ManagerProps) {
  const { page, selected, state, go, hidden, pending } = props
  const cache = useQueryClient()
  const [checking, setChecking] = useState(false)
  const external = state.transfers.find((t) => t.id === selected)
  const [chosen, setChosen] = useState<string>()
  const [panel, setPanel] = useState<Panel | undefined>(page === 'pay' ? 'code' : undefined)
  const [code, setCode] = useState('')
  const [receipt, setReceipt] = useState('')
  const [error, setError] = useState('')
  const t = state.transfers.find((t) => t.id === chosen) ?? external
  // A refresh or a direct payment URL must never expose a cash action on a mobile deposit.
  const show = t?.mobileId ? 'detail' : panel ?? (t ? 'detail' : undefined)
  const issued = state.receipts.find((r) => r.ref === receipt)
  function close() {
    if (pending || checking) return
    setError('')
    setPanel(undefined)
    setCode('')
    setChosen(undefined)
    if (page === 'pay') go('home')
    else if (external) go(page)
  }
  function done(ref?: string) {
    setError('')
    setCode('')
    if (ref) {
      setReceipt(ref)
      setPanel('receipt')
    } else setPanel('detail')
  }
  async function lookup() {
    if (checking) return
    setChecking(true)
    setError('')
    const queryKey = ['manager', state.companyId]
    try {
      type Match = { id: string; state: ManagerState }
      const match = await http.post<Match, Match>('/manager/' + state.companyId + '/lookup', {
        code: code.trim(),
        transferId: t?.id,
      })
      await cache.cancelQueries({ queryKey })
      const current = cache.getQueryData<ManagerState>(queryKey)
      if (current && current.revision > match.state.revision)
        throw new Error('Le dossier a changé. Vérifiez le code à nouveau.')
      cache.setQueryData(queryKey, match.state)
      const matched = match.state.transfers.find((row) => row.id === match.id)
      if (matched?.mobileId) {
        setCode('')
        go('mobileMoney', matched.mobileId)
        return
      }
      setChosen(match.id)
      setPanel('prepare')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Code invalide ou dossier non payable.')
    } finally {
      setChecking(false)
    }
  }
  const title = {
    detail: 'Transfert client · ' + t?.ref,
    verify: 'Vérifier le dossier',
    share: 'Nouveau code Akera',
    code: 'Payer un bénéficiaire',
    prepare: 'Préparer un versement',
    change: t?.request ? 'Décider de la demande' : 'Correction ou annulation',
    incident: 'Régulariser un trop-versé',
    receipt: 'Versement confirmé',
  }
  return (
    <>
      <Journal {...props} key={page} onSelect={setChosen} start={() => setPanel('code')} />
      {show && (
        <Dialog
          key={show}
          title={title[show]}
          onClose={close}
          onBack={
            show === 'detail' || (show === 'code' && !t)
              ? external || page === 'pay'
                ? props.goBack
                : close
              : undefined
          }
          backDisabled={pending || checking}
        >
          {show === 'code' && (
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault()
                void lookup()
              }}
            >
              {t && (
                <h3>
                  {t.beneficiary} · {t.ref}
                </h3>
              )}
              <label>
                Code présenté par le bénéficiaire
                <input
                  required
                  readOnly={checking}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="TX-00000000"
                  maxLength={80}
                />
              </label>
              {error && (
                <p className="notice warn" role="alert">
                  {error}
                </p>
              )}
              <button className="btn primary large" disabled={checking}>
                {checking ? 'Vérification…' : 'Vérifier le code'}
              </button>
            </form>
          )}
          {t && show === 'detail' && <Details {...props} t={t} show={setPanel} />}
          {t && show === 'prepare' && <PaymentForm {...props} t={t} done={done} code={code} />}
          {t && show === 'verify' && <VerifyForm {...props} t={t} done={done} />}
          {t && show === 'share' && <ShareCode t={t} />}
          {t && show === 'change' && <ChangeForm {...props} t={t} done={done} />}
          {t && show === 'incident' && <IncidentForm {...props} t={t} done={done} />}
          {show === 'receipt' && (
            <>
              <p className="pair">
                Caisse principale <strong>{money(state.cash.main, 'FCFA', hidden)}</strong>
              </p>
              {issued && <ReceiptActions receipt={issued} company={state.companyId} hidden={hidden} />}
              <button className="btn primary large" onClick={() => setPanel('detail')}>
                Revoir le dossier
              </button>
            </>
          )}
          {t && !['detail', 'receipt'].includes(show) && (
            <button className="btn quiet" disabled={pending || checking} onClick={() => done()}>
              Retour au dossier
            </button>
          )}
        </Dialog>
      )}
    </>
  )
}
