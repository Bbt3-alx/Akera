import { ReportLink } from '../reports/Reports'
import { useState } from 'react'
import { ChevronRight, Plus, UserPlus } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import type { Advance } from '../manager/paymentTypes'
import { ClientForm } from './ClientFields'
import { DefaultAction, Reconcile, Repayment } from './AdvanceForms'
import { DetailLine, ReceiptLink } from './TransferActions'
import {
  advancesFor,
  clean,
  dateTime,
  formatRate,
  matchingClients,
  receiptNames,
  type ClientRow,
  type TransferRow,
} from './transferData'
import type { Props } from './types'

// Covering the company share does not settle the customer's debt.
function defaultStatus(advance: Advance | undefined, debt?: number) {
  if (!advance?.unrecoverable) return null
  return advance.due === 0 && debt === 0 ? 'settled' : 'open'
}

function ClientRecord({
  context,
  client,
  edit,
  repay,
  open,
}: {
  context: Props
  client: ClientRow
  edit: () => void
  repay: () => void
  open: (transfer: TransferRow) => void
}) {
  const { state, hidden, go } = context
  const terms = state.finance.privateTerms
  const rows = advancesFor(state, client.id)
  const cash = state.transfers.filter((t) => !t.advance && terms[t.id]?.clientId === client.id)
  const unresolved = state.transfers.filter((t) => client.unresolved.includes(t.externalRef ?? t.ref))
  const blocked = !!client.unresolved.length
  const payable = rows.some((t) => terms[t.id].debt > 0 && !['verify', 'incident'].includes(t.status))
  return (
    <>
      <div>
        <h3>{client.name}</h3>
        <p>{client.phone}</p>
      </div>
      <dl>
        {client.address && <DetailLine label="Adresse">{client.address}</DetailLine>}
        <DetailLine label={blocked ? 'Dette identifiée' : 'Dette du client'}>
          {money(client.debt, 'GNF', hidden)}
        </DetailLine>
      </dl>
      {blocked && (
        <div className="stacked">
          <p className="notice warn">
            Des avances du même nom restent à identifier. Vérifiez les dossiers avant une nouvelle avance
            ou un remboursement.
          </p>
          {unresolved.map((t) => (
            <button key={t.id} className="btn" onClick={() => open(t)}>
              À compléter · {t.externalRef ?? t.ref}
            </button>
          ))}
        </div>
      )}
      {payable && !blocked && (
        <button className="btn primary large" onClick={repay}>
          Encaisser un remboursement
        </button>
      )}
      <div className="row">
        <button className="btn" onClick={() => go('new', client.id)}>
          <Plus size={16} />
          Nouveau transfert
        </button>
        <button className="btn quiet" onClick={edit}>
          Modifier la fiche
        </button>
      </div>
      {!!rows.length && (
        <section>
          <h3>Avances</h3>
          {[...rows].reverse().map((t) => (
            <button key={t.id} className="choice" onClick={() => open(t)}>
              <span className="grow">
                {t.beneficiary}
                <small>
                  {t.externalRef ?? t.ref} · {dateTime(t.at)}
                </small>
                <small>
                  {terms[t.id].debt
                    ? 'Reste dû · ' + money(terms[t.id].debt, 'GNF', hidden)
                    : 'Dette soldée'}
                </small>
              </span>
              <ChevronRight size={16} aria-hidden />
            </button>
          ))}
        </section>
      )}
      {!!cash.length && (
        <section>
          <h3>Transferts au comptant</h3>
          {cash.map((t) => (
            <button key={t.id} className="choice" onClick={() => go('transactions', t.id)}>
              <span className="grow">
                {t.beneficiary}
                <small>
                  {t.ref} · {dateTime(t.at)}
                </small>
              </span>
              <ChevronRight size={16} aria-hidden />
            </button>
          ))}
        </section>
      )}
      {client.notes && (
        <div>
          <h3>Notes personnelles</h3>
          <p className="akc-notes">{client.notes}</p>
        </div>
      )}
    </>
  )
}

function AdvanceRecord({
  context,
  t,
  reconcile,
  report,
  repay,
  showClient,
}: {
  context: Props
  t: TransferRow
  reconcile: () => void
  report: () => void
  repay: () => void
  showClient: (id: string) => void
}) {
  const { state, hidden, go } = context
  const terms = state.finance.privateTerms[t.id]
  const client = state.finance.clients.find((c) => c.id === terms?.clientId)
  const row = state.advances.find((a) => a.transferId === t.id)
  const status = defaultStatus(row, terms?.debt)
  const receipts = state.finance.receipts.filter(
    (r) => r.transferId === t.id || r.allocations.some((a) => a.transferId === t.id),
  )
  const gnf = (n: number) => money(n, 'GNF', hidden)
  const blocked = t.status === 'verify' || t.status === 'incident'
  return (
    <>
      <div>
        <p className="meta">
          {t.externalRef ?? t.ref} · {dateTime(t.at)}
        </p>
        <h3>{client?.name ?? t.client}</h3>
        {client && <p className="note">{client.phone}</p>}
      </div>
      {(!terms || terms.incomplete) && (
        <div className="stacked">
          <p className="notice warn">
            {terms && (!t.advance || terms.clientId)
              ? 'Les bénéfices restent indisponibles tant que le montant déjà retiré est inconnu.'
              : 'Vérifiez les données d’origine avant d’utiliser les montants privés de cette opération.'}
          </p>
          <button className="btn primary large" onClick={reconcile}>
            Compléter le dossier
          </button>
        </div>
      )}
      <dl>
        <DetailLine label="Bénéficiaire">{t.beneficiary}</DetailLine>
        <DetailLine label="Transfert">{money(t.total, 'FCFA', hidden)}</DetailLine>
        {terms && (
          <>
            <DetailLine label="Taux client">{formatRate(terms.rate)}</DetailLine>
            <DetailLine label="Encaissé">{gnf(terms.repaid)}</DetailLine>
            {t.advance && <DetailLine label="Dette restante du client">{gnf(terms.debt)}</DetailLine>}
            {!!terms.covered && (
              <DetailLine label="Couverture personnelle">{gnf(terms.covered)}</DetailLine>
            )}
            {!!terms.recovered && (
              <DetailLine label="Recouvrement tardif">{gnf(terms.recovered)}</DetailLine>
            )}
          </>
        )}
        {row && <DetailLine label="Reste dû à l’entreprise">{gnf(row.due)}</DetailLine>}
      </dl>
      {blocked && (
        <p className="notice warn">
          Les encaissements sur ce dossier attendent la vérification du gestionnaire.
        </p>
      )}
      {status === 'settled' && <p className="note">Impayé régularisé.</p>}
      {status === 'open' && (
        <p className="notice warn">
          Impayé signalé. Les versements au bénéficiaire restent indépendants de cette dette.
        </p>
      )}
      {client && !blocked && terms.debt > 0 && !client.unresolved.length && (
        <button className="btn primary large" onClick={repay}>
          Encaisser un remboursement
        </button>
      )}
      {client && !blocked && !!row?.due && (
        <button className="btn" onClick={report}>
          {row.unrecoverable ? 'Couvrir l’impayé' : 'Signaler un impayé'}
        </button>
      )}
      {client && (
        <button className="btn" onClick={() => showClient(client.id)}>
          Voir la fiche client
        </button>
      )}
      <button className="btn" onClick={() => go('transactions', t.id)}>
        Voir le transfert
      </button>
      {!!receipts.length && (
        <section className="stacked">
          <h3>Justificatifs</h3>
          {receipts.map((r) => (
            <ReceiptLink
              key={r.id}
              context={context}
              reference={r.id}
              label={receiptNames[r.kind] + ' · ' + dateTime(r.at)}
            />
          ))}
        </section>
      )}
    </>
  )
}

type Panel = 'new' | 'client' | 'edit' | 'advance' | 'reconcile' | 'report' | 'repay' | 'received'
const titles: Record<Panel, string> = {
  new: 'Nouvelle fiche client',
  client: 'Fiche client',
  edit: 'Modifier la fiche',
  advance: 'Détail de l’avance',
  reconcile: 'Compléter le dossier',
  report: 'Impayé client',
  repay: 'Encaisser un remboursement',
  received: 'Remboursement enregistré',
}

export default function Clients(props: Props) {
  const { state, page, go, hidden, selected, pending } = props
  const { finance } = state
  const advances = page === 'advances'
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [limit, setLimit] = useState(20)
  const [panel, setPanel] = useState<Panel | undefined>(
    selected ? (advances ? 'advance' : 'client') : undefined,
  )
  const [clientId, setClientId] = useState(advances ? undefined : selected)
  const [transferId, setTransferId] = useState(advances ? selected : undefined)
  const [message, setMessage] = useState('')
  const [receipt, setReceipt] = useState('')
  const t = state.transfers.find((row) => row.id === transferId)
  const linked = t && finance.privateTerms[t.id]?.clientId
  const client = finance.clients.find((row) => row.id === (clientId ?? linked))
  const clients = matchingClients(finance.clients, query).filter(
    (c) => filter === 'all' || (filter === 'debts' ? c.debt > 0 : !!c.unresolved.length),
  )
  const incomplete = (row: TransferRow) =>
    !finance.privateTerms[row.id] || finance.privateTerms[row.id].incomplete
  const debts = new Map(state.advances.map((a) => [a.transferId, a]))
  const byClient = new Map(finance.clients.map((c) => [c.id, c]))
  const search = clean(query)
  const rows = state.transfers.filter((row) => {
    if (!row.advance && !incomplete(row)) return false
    const terms = finance.privateTerms[row.id]
    if (filter === 'debts' && !(terms?.debt > 0)) return false
    if (filter === 'unresolved' && !incomplete(row)) return false
    if (filter === 'default' && defaultStatus(debts.get(row.id), terms?.debt) !== 'open') return false
    const match = terms?.clientId ? byClient.get(terms.clientId) : undefined
    return clean(
      [row.ref, row.externalRef, row.client, row.beneficiary, match?.name, match?.phone].join(' '),
    ).includes(search)
  })
  const count = advances ? rows.length : clients.length
  const gnf = (n: number) => money(n, 'GNF', hidden)
  function show(next?: Panel, feedback = '') {
    if (pending && !feedback) return
    setMessage(feedback)
    setPanel(next)
    if (!next && selected) go(page)
  }
  function openClient(id: string, notice = '') {
    setClientId(id)
    setTransferId(undefined)
    show('client', notice)
  }
  function openAdvance(row: TransferRow) {
    setClientId(undefined)
    setTransferId(row.id)
    show('advance')
  }
  function back() {
    if (panel === 'edit') show('client')
    else if (panel === 'report' || panel === 'reconcile') show('advance')
    else show(t ? 'advance' : 'client')
  }
  const selectedReceipt = finance.receipts.find((r) => r.id === receipt)
  return (
    <>
      <div className="titlebar">
        <h1>{advances ? 'Avances' : 'Clients'}</h1>
        <ReportLink go={go} topic={advances ? 'advances' : 'clients'} />
        {advances ? (
          <button className="btn primary" onClick={() => go('new')}>
            <Plus size={16} />
            Nouveau transfert
          </button>
        ) : (
          <button className="btn primary" onClick={() => show('new')}>
            <UserPlus size={16} />
            Nouveau client
          </button>
        )}
      </div>
      <div className="strip akc-client-filters">
        <input
          type="search"
          value={query}
          aria-label={advances ? 'Rechercher une avance' : 'Rechercher un client'}
          placeholder={advances ? 'Nom ou référence' : 'Nom ou téléphone'}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(20)
          }}
        />
        <select
          value={filter}
          aria-label="Filtrer les dossiers"
          onChange={(e) => {
            setFilter(e.target.value)
            setLimit(20)
          }}
        >
          <option value="all">{advances ? 'Tous les dossiers' : 'Tous les clients'}</option>
          <option value="debts">Dette en cours</option>
          <option value="unresolved">À compléter</option>
          {advances && <option value="default">Impayés signalés</option>}
        </select>
        <button className="facet right" onClick={() => go(advances ? 'clients' : 'advances')}>
          {advances ? 'Clients' : 'Avances'}
        </button>
      </div>
      {advances && !!finance.incomplete && (
        <div className="akc-unresolved">
          <button
            className="link"
            onClick={() => {
              setQuery('')
              setFilter('unresolved')
            }}
          >
            À compléter · {finance.incomplete} dossier{finance.incomplete > 1 ? 's' : ''}
          </button>
          <p className="note">
            Vérifiez les données manquantes du registre d’origine avant de les utiliser.
          </p>
        </div>
      )}
      {count > 0 ? (
        <div className="akc-client-index">
          <div className="akc-index-heading" aria-hidden="true">
            <span>Client</span>
            <span>{advances ? 'Bénéficiaire' : 'Téléphone'}</span>
            <span>Dette restante</span>
          </div>
          {advances
            ? rows.slice(0, limit).map((row) => {
                const terms = finance.privateTerms[row.id]
                const status = defaultStatus(debts.get(row.id), terms?.debt)
                return (
                  <button
                    type="button"
                    key={row.id}
                    className="akc-index-line"
                    onClick={() => openAdvance(row)}
                  >
                    <span>
                      {row.client}
                      <small className="akc-sub">{row.externalRef ?? row.ref}</small>
                    </span>
                    <span>
                      {row.beneficiary}
                      <small className="akc-sub">{dateTime(row.at)}</small>
                    </span>
                    <span>
                      {row.advance && terms ? gnf(terms.debt) : null}
                      {incomplete(row) && <small className="badge wait">À compléter</small>}
                      {status === 'open' && <small className="badge stop">Impayé signalé</small>}
                      {status === 'settled' && <small className="badge ok">Impayé régularisé</small>}
                    </span>
                    <ChevronRight size={16} aria-hidden />
                  </button>
                )
              })
            : clients.slice(0, limit).map((c) => (
                <button
                  type="button"
                  key={c.id}
                  className="akc-index-line"
                  onClick={() => openClient(c.id)}
                >
                  <span>{c.name}</span>
                  <span>{c.phone}</span>
                  <span>
                    {c.unresolved.length ? (
                      <small className="badge wait">À compléter</small>
                    ) : (
                      gnf(c.debt)
                    )}
                  </span>
                  <ChevronRight size={16} aria-hidden />
                </button>
              ))}
          <div className="pair pagination">
            <span role="status" className="meta">
              {count} résultat{count > 1 ? 's' : ''}
            </span>
            {limit < count && (
              <button className="btn" onClick={() => setLimit(limit + 20)}>
                Afficher la suite
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="empty" role="status">
          <h2>
            {query || filter !== 'all'
              ? 'Aucun résultat'
              : advances
                ? 'Aucune avance enregistrée'
                : 'Aucune fiche client'}
          </h2>
          {query || filter !== 'all' ? (
            <button
              className="btn"
              onClick={() => {
                setQuery('')
                setFilter('all')
              }}
            >
              Effacer les filtres
            </button>
          ) : (
            <p className="note">
              {advances
                ? 'Choisissez « Avance client » lors du prochain transfert.'
                : 'Créez une fiche pour retrouver le client et suivre ses avances.'}
            </p>
          )}
        </div>
      )}
      {panel && (
        <Dialog
          key={panel}
          title={panel === 'advance' && !t?.advance ? 'Reprise du dossier' : titles[panel]}
          onClose={() => show()}
          closeDisabled={pending}
          backDisabled={pending}
          onBack={
            ['edit', 'repay', 'received', 'report', 'reconcile'].includes(panel) ? back : undefined
          }
        >
          {message && (
            <p className="green" role="status">
              {message}
            </p>
          )}
          {panel === 'new' || (panel === 'edit' && client) ? (
            <ClientForm
              context={props}
              initial={panel === 'edit' ? client : undefined}
              done={(id) => openClient(id, 'Fiche enregistrée.')}
            />
          ) : panel === 'client' && client ? (
            <ClientRecord
              context={props}
              client={client}
              edit={() => show('edit')}
              repay={() => show('repay')}
              open={openAdvance}
            />
          ) : panel === 'advance' && t ? (
            <AdvanceRecord
              context={props}
              t={t}
              reconcile={() => show('reconcile')}
              report={() => show('report')}
              repay={() => show('repay')}
              showClient={openClient}
            />
          ) : panel === 'reconcile' && t ? (
            <Reconcile context={props} transfer={t} done={(notice) => show('advance', notice)} />
          ) : panel === 'report' && t ? (
            <DefaultAction context={props} transfer={t} done={(notice) => show('advance', notice)} />
          ) : panel === 'repay' && client ? (
            <Repayment
              context={props}
              client={client}
              done={(id) => {
                setReceipt(id)
                show('received', 'Encaissement confirmé.')
              }}
            />
          ) : panel === 'received' && selectedReceipt ? (
            <>
              <div>
                <p className="value">{gnf(selectedReceipt.amount)}</p>
                <h3>{selectedReceipt.client}</h3>
              </div>
              <dl>
                {selectedReceipt.allocations.map((a) => (
                  <DetailLine key={a.transferId} label={a.ref}>
                    {gnf(a.amount)}
                  </DetailLine>
                ))}
                <DetailLine label="Dette restante">{gnf(selectedReceipt.balance)}</DetailLine>
              </dl>
              <ReceiptLink context={props} reference={receipt} label="Reçu de remboursement d’avance" />
            </>
          ) : (
            <p role="alert">Ce dossier n’est plus disponible. Actualisez la liste.</p>
          )}
        </Dialog>
      )}
    </>
  )
}
