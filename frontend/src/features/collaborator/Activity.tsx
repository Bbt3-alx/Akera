import { useState } from 'react'
import { ArrowUpRight, ChevronRight, Filter, Search } from 'lucide-react'
import { money } from '../manager/Dialog'
import { clean, dateTime } from '../correspondent/transferData'
import type { Activity as Row, OperationProps } from './types'
import ReportActions from './ReportActions'

const types = {
  cash: 'Transfert',
  advance: 'Avance',
  repayment: 'Remboursement',
  refund: 'Restitution',
  order: 'Remise',
  default: 'Impayé signalé',
  name: 'Nom corrigé',
}
const statuses: Record<string, string> = {
  pending: 'À payer',
  partial: 'Partiel',
  paid: 'Payé',
  cancelled: 'Annulé',
  incident: 'Incident',
  suspended: 'Suspendu',
  verify: 'À vérifier',
  done: 'Enregistré',
}
const count = (rows: Row[], kinds: Row['kind'][]) =>
  rows.filter((r) => kinds.includes(r.kind)).reduce((n, r) => n + r.amount, 0)
function reportAuthors(rows: Row[]) {
  const authors = new Map<string, string>()
  const names = new Map<string, Set<string>>()
  for (const { actorKey, actor } of rows) {
    // The first row is the most recent. Keep the original name on older entries.
    if (!authors.has(actorKey)) authors.set(actorKey, actor)
    const name = clean(actor)
    const keys = names.get(name) ?? new Set<string>()
    keys.add(actorKey)
    names.set(name, keys)
  }
  const homonyms = new Set([...names.values()].flatMap((keys) => (keys.size > 1 ? [...keys] : [])))
  let length = 4
  while (new Set([...homonyms].map((key) => key.slice(0, length))).size < homonyms.size) length++
  const label = (key: string, name: string) =>
    homonyms.has(key) ? name + ' · ' + key.slice(0, length).toUpperCase() : name
  return { authors, label }
}
type Props = Pick<OperationProps, 'state' | 'hidden' | 'navigate' | 'receipt'> & {
  refresh?: OperationProps['refresh']
  reports?: boolean
  recent?: boolean
  query?: string
}
export default function Activity({
  state,
  hidden,
  navigate,
  receipt,
  refresh,
  reports = false,
  recent = false,
  query = '',
}: Props) {
  const [term, setTerm] = useState(query)
  const [author, setAuthor] = useState('')
  const [kind, setKind] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [filters, setFilters] = useState(false)
  const rows = state.activity.filter((r) => r.mine || reports)
  const { authors, label } = reportAuthors(reports ? rows : [])
  const filtered = rows.filter(
    (r) =>
      (!author || author === r.actorKey) &&
      (!kind || kind === r.kind) &&
      (!status || status === r.status) &&
      (!from || r.at.slice(0, 10) >= from) &&
      (!to || r.at.slice(0, 10) <= to) &&
      clean([r.ref, r.name, types[r.kind], statuses[r.status], r.actor].join(' ')).includes(
        clean(term),
      ),
  )
  const shown = recent ? filtered.slice(0, 6) : filtered
  const applied = !!(from || to || status || kind || author)
  const title = reports ? 'Rapports' : 'Mon activité'
  const selection = { term, author, kind, status, from, to }
  return (
    <section className="stack">
      {recent ? (
        <div className="pair">
          <h2>Activité récente</h2>
          <button className="btn quiet" onClick={() => navigate('activity')}>
            Tout voir <ArrowUpRight size={15} />
          </button>
        </div>
      ) : (
        <>
          <div className="titlebar">
            <h1>{title}</h1>
            <ReportActions
              key={JSON.stringify([
                state.userId,
                state.companyId,
                state.memberId,
                state.permissions,
                state.revision,
                state.privateRevision,
                reports,
                hidden,
                selection,
              ])}
              state={state}
              team={reports}
              filters={selection}
              count={filtered.length}
              hidden={hidden}
              refresh={refresh}
            />
          </div>
          {hidden && <p className="note">Affichez les montants pour exporter la sélection.</p>}
          <div className="local-searchbar">
            <label className="local-query">
              <Search size={16} />
              <input
                aria-label={'Rechercher dans ' + title}
                type="search"
                placeholder="Nom ou référence"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </label>
            <button className="btn" aria-expanded={filters} onClick={() => setFilters(!filters)}>
              <Filter size={15} />
              Filtres{applied ? ' · actifs' : ''}
            </button>
          </div>
          {filters && (
            <div className="local-filters">
              <label>
                Du
                <input
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => setFrom(e.target.value)}
                />
              </label>
              <label>
                Au
                <input
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => setTo(e.target.value)}
                />
              </label>
              <label>
                Opération
                <select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">Toutes</option>
                  {Object.entries(types).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Statut
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">Tous</option>
                  {Object.entries(statuses).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              {reports && (
                <label>
                  Auteur
                  <select value={author} onChange={(e) => setAuthor(e.target.value)}>
                    <option value="">Toute l’équipe</option>
                    {[...authors].map(([key, name]) => (
                      <option key={key} value={key}>
                        {label(key, name)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {applied && (
                <button
                  className="btn quiet"
                  onClick={() => {
                    setFrom('')
                    setTo('')
                    setStatus('')
                    setKind('')
                    setAuthor('')
                  }}
                >
                  Effacer les filtres
                </button>
              )}
            </div>
          )}
          {from && to && from > to && <p role="alert">Vérifiez les dates de début et de fin.</p>}
          {reports && (
            <div className="local-metrics">
              <div>
                Transferts et avances
                <strong>
                  {filtered.filter((r) => ['cash', 'advance'].includes(r.kind)).length}
                </strong>
              </div>
              <div>
                Encaissé
                <strong>{money(count(filtered, ['cash', 'repayment']), 'GNF', hidden)}</strong>
              </div>
              <div>
                Remis sur ordre<strong>{money(count(filtered, ['order']), 'GNF', hidden)}</strong>
              </div>
              <div>
                Restitué<strong>{money(count(filtered, ['refund']), 'GNF', hidden)}</strong>
              </div>
            </div>
          )}
        </>
      )}
      {shown.length === 0 ? (
        <p className="empty note">
          {rows.length
            ? 'Aucune opération ne correspond à ces critères.'
            : reports
              ? 'Aucune opération dans cet établissement.'
              : 'Aucune opération personnelle pour le moment.'}
        </p>
      ) : (
        <div className="local-ledger">
          <div className="local-line local-labels">
            <span>Opération</span>
            <span>{reports ? 'Auteur · Date' : 'Date'}</span>
            <span>Statut</span>
            <span>Montant</span>
          </div>
          {shown.map((r) => {
            const open = r.transferId
              ? () => navigate('detail', r.transferId)
              : r.receipt && !hidden
                ? () => void receipt(r.receipt!)
                : undefined
            const content = (
              <>
                <span>
                  <strong>{r.name}</strong>
                  <small>
                    {types[r.kind]} · {r.ref}
                  </small>
                </span>
                <span>
                  {reports && <strong>{label(r.actorKey, r.actor)}</strong>}
                  <small>{dateTime(r.at)}</small>
                </span>
                <span className={'local-status s-' + r.status}>
                  {statuses[r.status] || r.status}
                </span>
                <span className="local-amount">
                  {['name', 'default'].includes(r.kind) ? '—' : money(r.amount, 'GNF', hidden)}
                  {open && <ChevronRight size={14} />}
                </span>
              </>
            )
            return open ? (
              <button key={r.id} className="local-line" onClick={open}>
                {content}
              </button>
            ) : (
              <div key={r.id} className="local-line">
                {content}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
