import { useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChartLine,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock,
  ListRestart,
  Pencil,
  Plus,
  Share2,
} from 'lucide-react'
import PeriodPicker from '../reports/PeriodPicker'
import { daysPeriod } from '../reports/period'
import { JournalExport } from '../reports/Reports'
import Dialog, { money } from '../manager/Dialog'
import { PaymentRows } from '../manager/Payments'
import type { DecisionKind, TransferStatus } from '../manager/paymentTypes'
import { DetailLine, PinAction, ReceiptLink, ShareCode } from './TransferActions'
import {
  clean,
  dateTime,
  digits,
  formatRate,
  integer,
  isPayable,
  receiptNames,
  type TransferRow,
} from './transferData'
import type { Props } from './types'

const states: Record<TransferStatus, [string, string]> = {
  pending: ['À payer', 'wait'],
  partial: ['Partiel', 'part'],
  paid: ['Payé', 'ok'],
  suspended: ['Suspendu', 'stop'],
  cancelled: ['Annulé', ''],
  verify: ['À vérifier', 'wait'],
  incident: ['Incident', 'stop'],
}
const changes: Record<DecisionKind, string> = {
  name: 'Corriger une faute dans le nom',
  replace: 'Remplacer le bénéficiaire',
  amount: 'Corriger le montant',
  cancel: 'Annuler le solde',
  hold: 'Suspendre le paiement',
}
type DetailProps = { context: Props; t: TransferRow }
type Panel = 'detail' | 'change' | 'reveal' | 'refund'


function ChangeRequest({ t, context, done }: DetailProps & { done: (message: string) => void }) {
  const [kind, setKind] = useState<DecisionKind>('name')
  const [beneficiary, setBeneficiary] = useState('')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const total = integer(amount)
  const name = kind === 'name' || kind === 'replace'
  const immediate = kind === 'name' && !t.paid
  const valid =
    !!reason.trim() &&
    (!name || (!!beneficiary.trim() && beneficiary.trim() !== t.beneficiary)) &&
    (kind !== 'amount' || (total > 0 && total !== t.total))
  return (
    <PinAction
      context={context}
      disabled={!valid}
      label={immediate ? 'Confirmer la correction' : 'Envoyer la demande et suspendre'}
      submit={(pin) =>
        context.run('requestChange', {
          pin,
          transferId: t.id,
          kind,
          reason: reason.trim(),
          ...(name && { beneficiary: beneficiary.trim() }),
          ...(kind === 'amount' && { total }),
        })
      }
      done={() =>
        done(
          immediate
            ? 'Nom corrigé. Le code reste valable.'
            : 'Demande envoyée. Le paiement est suspendu.',
        )
      }
    >
      <h3>{t.beneficiary}</h3>
      <label>
        Opération
        <select
          value={kind}
          name="kind"
          onChange={(e) => {
            setKind(e.target.value as DecisionKind)
            setBeneficiary('')
          }}
        >
          {Object.entries(changes)
            .filter(([key]) => key !== 'hold' && !(t.paid && key === 'replace'))
            .map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
        </select>
      </label>
      {name && (
        <>
          <label>
            {kind === 'name' ? 'Nom corrigé' : 'Nouveau bénéficiaire'}
            <input
              name="beneficiary"
              required
              maxLength={100}
              value={beneficiary}
              onChange={(e) => setBeneficiary(e.target.value)}
              autoComplete="off"
            />
          </label>
          {kind === 'name' && (
            <p className="note">
              {t.paid
                ? 'Le gestionnaire vérifiera qu’il s’agit de la même personne. Le remplacement est interdit après versement.'
                : 'Pour la même personne uniquement. Le nom sera corrigé immédiatement et le code restera valable.'}
            </p>
          )}
          {kind === 'replace' && (
            <p className="note">
              Le gestionnaire doit approuver le remplacement. Un nouveau code remplacera l’ancien.
            </p>
          )}
        </>
      )}
      {kind === 'amount' && (
        <>
          <dl>
            <DetailLine label="Montant actuel">{money(t.total, 'FCFA', context.hidden)}</DetailLine>
            <DetailLine label="Déjà versé">{money(t.paid, 'FCFA', context.hidden)}</DetailLine>
          </dl>
          <label className="currency">
            Nouveau total
            <input
              required
              inputMode="numeric"
              name="total"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onBlur={() => {
                if (total > 0) setAmount(digits(total))
              }}
            />
            <span>FCFA</span>
          </label>
          {amount && !(total > 0) && <p role="alert">Saisissez un nombre entier positif.</p>}
          {total > 0 &&
            (total < t.paid ? (
              <p className="notice warn">
                Trop-versé de {money(t.paid - total, 'FCFA', context.hidden)}. La validation ouvrira un
                incident.
              </p>
            ) : (
              <p className="pair">
                Reste après correction <strong>{money(total - t.paid, 'FCFA', context.hidden)}</strong>
              </p>
            ))}
        </>
      )}
      {kind === 'cancel' && (
        <p className="note">
          Solde à annuler · {money(t.total - t.paid, 'FCFA', context.hidden)}. Les versements déjà
          effectués restent acquis. Attendez la décision avant de restituer des fonds.
        </p>
      )}
      <label>
        Motif transmis au gestionnaire
        <textarea
          name="reason"
          maxLength={300}
          value={reason}
          required
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <p className="meta">Gardez vos taux privés et votre marge confidentiels.</p>
      {!immediate && (
        <p className="notice warn">Le paiement sera suspendu jusqu’à la décision du gestionnaire.</p>
      )}
    </PinAction>
  )
}

function RevealCode({ t, context }: DetailProps) {
  const [code, setCode] = useState('')
  if (code) return <ShareCode code={code} focusCopy />
  return (
    <PinAction
      context={context}
      label="Afficher le code"
      submit={async (pin) => {
        const result = await context.run('revealCode', { transferId: t.id, pin })
        if (typeof result.code !== 'string' || !result.code) throw new Error('Code indisponible.')
        return result
      }}
      done={(result) => setCode(String(result.code))}
    >
      <h3>{t.beneficiary}</h3>
      <p className="pair">
        Reste à payer <strong>{money(t.total - t.paid, 'FCFA', context.hidden)}</strong>
      </p>
      <p className="note">La consultation du code initial sera inscrite dans votre journal privé.</p>
    </PinAction>
  )
}

function TransferDetail({ t, context, close }: DetailProps & { close: () => void }) {
  const [panel, setPanel] = useState<Panel>('detail')
  const summary = useRef<HTMLDivElement>(null)
  const previousPanel = useRef<Panel>('detail')
  useEffect(() => {
    const previous = previousPanel.current
    if (panel === previous) return
    previousPanel.current = panel
    const dialog = summary.current?.closest('dialog')
    const target = panel === 'detail'
      ? dialog?.querySelector<HTMLElement>(`[data-action="${previous}"]`)
      : dialog?.querySelector<HTMLElement>('select, input')
    const destination = target ?? summary.current
    destination?.focus()
  }, [panel])
  const [message, setMessage] = useState('')
  const { state, hidden, pending, go, run } = context
  const { finance } = state
  const terms = finance.privateTerms[t.id]
  const refund = state.refunds.find((row) => row.transferId === t.id && !row.paid)
  const payable = !t.mobileId && isPayable(t)
  const canReveal = payable && t.canReveal
  const refundAmount = terms?.refund
  const reimbursable = t.status === 'cancelled' && !!terms && (refundAmount > 0 || !!refund)
  const unavailable = !!refund && !refund.covered
  const recovery = Math.max(0, (refund?.amount ?? 0) - (refundAmount ?? 0))
  const payments = state.payments.filter((p) => p.transferId === t.id)
  const receipts = finance.receipts.filter(
    (row) => row.transferId === t.id || row.allocations?.some((a) => a.transferId === t.id),
  )
  const original = receipts.find((r) => r.kind === 'cash' && r.transferId === t.id)
  const refunded = receipts.find((r) => r.kind === 'refund' && r.transferId === t.id)
  const client = finance.clients.find((c) => c.id === terms?.clientId)
  const fcfa = (v: number) => money(v, 'FCFA', hidden)
  const gnf = (v: number) => money(v, 'GNF', hidden)
  const [status, tone] = states[t.status]
  function show(next: Panel, feedback = '') {
    setPanel(next)
    setMessage(feedback)
  }
  const done = (feedback: string) => show('detail', feedback)
  const title = {
    detail: 'Transfert client',
    change: 'Correction ou annulation',
    reveal: 'Code de retrait',
    refund: refundAmount ? 'Restitution au client' : 'Récupérer mon apport',
  }[panel]

  return (
    <Dialog
      title={title}
      onClose={() => {
        if (!pending) close()
      }}
      onBack={panel === 'detail' ? undefined : () => show('detail')}
      closeDisabled={pending}
      backDisabled={pending}
    >
      <div className="stacked" ref={summary} tabIndex={-1} key={panel}>
        <div className="pair">
          <span className="meta selectable">{t.ref}</span>
          <span className={'badge ' + tone}>{status}</span>
        </div>
        {t.externalRef && <p className="note">Référence d’origine · {t.externalRef}</p>}
      </div>
      {panel === 'detail' && (
        <>
          {message && (
            <p className="green" role="status">
              {message}
            </p>
          )}
          <div>
            <p className="value">{fcfa(t.total)}</p>
            <h3>{t.beneficiary}</h3>
            <p className="meta">
              {t.advance ? 'Avance client' : 'Au comptant'} · {dateTime(t.at)}
            </p>
          </div>
          <dl>
            <DetailLine label="Client">{t.client}</DetailLine>
            {client && <DetailLine label="Téléphone">{client.phone}</DetailLine>}
            {t.initial !== t.total && <DetailLine label="Montant initial">{fcfa(t.initial)}</DetailLine>}
            <DetailLine label="Déjà versé">{fcfa(t.paid)}</DetailLine>
            {t.status !== 'incident' && (
              <DetailLine label={t.status === 'cancelled' ? 'Solde annulé' : 'Reste à payer'}>
                {fcfa(t.total - t.paid)}
              </DetailLine>
            )}
            {terms && (
              <>
                {!t.advance && original && original.amount !== terms.repaid && (
                  <DetailLine label="Encaissement initial">{gnf(original.amount)}</DetailLine>
                )}
                {/* L’annulation recalcule le prix du service, pas les sommes déjà encaissées. */}
                <DetailLine label={t.advance ? 'Dette au taux client' : 'Encaissement brut'}>
                  {gnf(t.advance ? terms.gross : terms.repaid)}
                </DetailLine>
                {t.advance && <DetailLine label="Dette restante">{gnf(terms.debt)}</DetailLine>}
                {terms.refund > 0 && (
                  <DetailLine label="À restituer au client">{gnf(terms.refund)}</DetailLine>
                )}
                {refunded && <DetailLine label="Restitué au client">{gnf(refunded.amount)}</DetailLine>}
                <DetailLine label="Taux client privé">{formatRate(terms.rate)}</DetailLine>
              </>
            )}
            <DetailLine label="Taux entreprise">{formatRate(t.rate)}</DetailLine>
            <DetailLine label="Part entreprise détenue">{gnf(t.held)}</DetailLine>
            {terms && (
              <DetailLine label={terms.loss ? 'Perte couverte' : 'Marge potentielle'}>
                {gnf(terms.loss || terms.potential)}
              </DetailLine>
            )}
            {terms && !terms.incomplete && (
              <DetailLine label="Bénéfices retirables">{gnf(terms.available)}</DetailLine>
            )}
          </dl>
          {t.mobileId && (
            <button className="btn" onClick={() => go('mobileMoney', t.mobileId)}>
              Voir l’opération Mobile Money
            </button>
          )}
          {!t.mobileId && t.request && (
            <div className="stacked">
              <h3>{changes[t.request.kind]}</h3>
              <p className="notice warn">Paiement suspendu pendant l’examen du dossier.</p>
              {t.request.beneficiary && <p>Nom proposé · {t.request.beneficiary}</p>}
              {t.request.total != null && <p>Total proposé · {fcfa(t.request.total)}</p>}
              <p>{t.request.reason}</p>
              <small>
                {t.request.actor} · {dateTime(t.request.at)}
              </small>
            </div>
          )}
          {t.status === 'verify' && (
            <p className="notice warn">
              Le gestionnaire doit vérifier les versements repris avant tout paiement.
            </p>
          )}
          {t.status === 'incident' && (
            <p className="notice warn">Le paiement reste bloqué pendant l’examen du trop-versé.</p>
          )}
          {!t.mobileId && (!terms || terms.incomplete) && (
            <button className="btn" onClick={() => go('advances', t.id)}>
              À compléter · Vérifier le dossier
            </button>
          )}
          {t.status === 'cancelled' && terms && !reimbursable && (
            <p className="note">
              {refunded ? 'Restitution confirmée.' : 'Aucun montant à restituer.'}
            </p>
          )}
          {reimbursable && (
            <button className="btn primary large" data-action="refund" onClick={() => show('refund')}>
              {refundAmount ? 'Restituer ' + gnf(refundAmount) : 'Récupérer mon apport'}
            </button>
          )}
          {canReveal && (
            <button className="btn primary large" data-action="reveal" onClick={() => show('reveal')}>
              <Share2 size={16} />
              Afficher le code
            </button>
          )}
          {client && (
            <button className="btn" onClick={() => go('clients', client.id)}>
              Voir la fiche de {client.name}
            </button>
          )}
          {payable && (
            <button className="btn" data-action="change" onClick={() => show('change')}>
              <Pencil size={16} />
              Correction ou annulation
            </button>
          )}
          {!!receipts.length && (
            <section className="stacked">
              <h3>Justificatifs du client</h3>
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
          <section>
            <h3>Versements</h3>
            {!!t.previous && <p className="note">Avant reprise · {fcfa(t.previous)}</p>}
            {!payments.length && !t.previous && <p className="note">Aucun versement enregistré.</p>}
            {payments.map((p) => (
              <div key={p.ref} className="trail">
                <CircleCheck size={16} className="green" />
                <div>
                  {fcfa(p.amount)} · {p.actor}
                  <small>
                    {dateTime(p.at)} · Reste {fcfa(p.remaining)}
                  </small>
                </div>
              </div>
            ))}
          </section>
          {!!t.history.length && (
            <section>
              <h3>Historique</h3>
              {[...t.history].reverse().map((row, i) => (
                <div className="trail" key={i}>
                  <Clock size={16} />
                  <div>
                    {hidden ? row.label.replace(/[\d\s.,]+\s?(?:GNF|FCFA)/g, ' ••••') : row.label}
                    {row.reason && <p className="note">{row.reason}</p>}
                    <small>
                      {row.actor} · {dateTime(row.at)}
                    </small>
                  </div>
                </div>
              ))}
            </section>
          )}
        </>
      )}
      {panel === 'change' &&
        (payable ? (
          <ChangeRequest t={t} context={context} done={done} />
        ) : (
          <p role="alert">Ce dossier ne peut plus recevoir de demande.</p>
        ))}
      {panel === 'reveal' &&
        (!canReveal ? (
          <p role="alert">Le code initial n’est plus disponible.</p>
        ) : (
          <RevealCode context={context} t={t} />
        ))}
      {panel === 'refund' &&
        (reimbursable ? (
          <PinAction
            context={context}
            label={refundAmount ? 'Confirmer la restitution' : 'Récupérer mon apport'}
            disabled={unavailable}
            submit={(pin) => run('refundTransfer', { transferId: t.id, pin })}
            done={() =>
              done(
                refundAmount
                  ? 'Restitution confirmée. Le reçu est disponible dans les justificatifs.'
                  : 'Apport récupéré.',
              )
            }
          >
            {refundAmount ? (
              <div>
                <p className="meta">À rendre à {t.client}</p>
                <p className="value">{gnf(refundAmount)}</p>
              </div>
            ) : (
              <p className="note">Aucun montant à restituer au client.</p>
            )}
            <dl>
              <DetailLine label="Part entreprise">{gnf(refund?.amount ?? 0)}</DetailLine>
              {recovery > 0 ? (
                <DetailLine label="Dont apport à récupérer">{gnf(recovery)}</DetailLine>
              ) : (
                <DetailLine label="Part privée">{gnf(refundAmount - (refund?.amount ?? 0))}</DetailLine>
              )}
            </dl>
            {unavailable ? (
              <p className="notice warn" role="alert">
                Réservation insuffisante. Attendez que les fonds soient disponibles avant toute remise.
              </p>
            ) : (
              !!refundAmount && (
                <label className="check">
                  <input type="checkbox" required />
                  J’ai remis le montant indiqué au client.
                </label>
              )
            )}
          </PinAction>
        ) : (
          <p role="alert">Aucune restitution à confirmer pour ce transfert.</p>
        ))}
    </Dialog>
  )
}

export default function Transactions(props: Props) {
  const { state, selected, hidden, go } = props
  const [chosen, setChosen] = useState(selected)
  const filter = useRef<HTMLInputElement>(null)
  const origin = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (chosen || !origin.current) return
    // Le filtre peut avoir retiré la ligne après un changement d’état.
    const destination = origin.current.isConnected ? origin.current : filter.current
    origin.current = null
    destination?.focus()
  }, [chosen])
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [kind, setKind] = useState('all')
  const [period, setPeriod] = useState(() => daysPeriod(0))
  const [index, setIndex] = useState(1)
  const [desc, setDesc] = useState(true)
  const [summary, setSummary] = useState(false)
  const sort = () => {
    setDesc(!desc)
    setIndex(1)
  }
  const list = state.transfers
    .filter(
      (t) =>
        (status === 'all' || t.status === status) &&
        (kind === 'all' || t.advance === (kind === 'advance')) &&
        (!period.from || (t.at.slice(0, 10) >= period.from && t.at.slice(0, 10) <= period.to)) &&
        clean([t.ref, t.externalRef, t.beneficiary, t.client].join(' ')).includes(clean(query)),
    )
    .sort((a, b) => (Date.parse(a.at) - Date.parse(b.at)) * (desc ? -1 : 1))
  const pages = Math.ceil(list.length / 10)
  const page = Math.min(index, pages)
  const t = state.transfers.find((r) => r.id === chosen)
  const reset = () => {
    setQuery('')
    setStatus('all')
    setKind('all')
    setPeriod(daysPeriod(0))
    setDesc(true)
    setIndex(1)
  }
  const total = (value: (row: TransferRow) => number) =>
    money(
      list.reduce((n, row) => n + value(row), 0),
      'FCFA',
      hidden,
    )
  return (
    <>
      <div className="titlebar">
        <h1>Transactions</h1>
        <button
          className="btn primary j-action"
          onClick={() => go('new')}
          aria-label="Nouveau transfert"
        >
          <Plus size={16} aria-hidden />
          Nouveau<span className="longtext">transfert</span>
        </button>
      </div>
      <div className="strip akc-filters">
        <input
          ref={filter}
          type="search"
          value={query}
          placeholder="Nom ou référence"
          aria-label="Rechercher un transfert"
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(1)
          }}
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
          {Object.entries(states).map(([key, [name]]) => (
            <option value={key} key={key}>
              {name}
            </option>
          ))}
        </select>
        <select
          value={kind}
          aria-label="Mode"
          onChange={(e) => {
            setKind(e.target.value)
            setIndex(1)
          }}
        >
          <option value="all">Tous les modes</option>
          <option value="cash">Comptant</option>
          <option value="advance">Avance</option>
        </select>
        <JournalExport
          state={state}
          hidden={hidden}
          count={list.length}
          filters={{ ...period, topic: 'transactions', status, term: query, kind, desc }}
        />
        <div className="akc-filter-buttons">
          <button
            className="facet mobile-sort"
            onClick={sort}
            aria-label={
              desc ? 'Trier du plus ancien au plus récent' : 'Trier du plus récent au plus ancien'
            }
          >
            Date {desc ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
          </button>
          <button className="icon" onClick={reset} aria-label="Effacer les filtres">
            <ListRestart size={16} />
          </button>
          <button
            className="facet right"
            aria-pressed={summary}
            aria-label="Synthèse"
            onClick={() => setSummary(!summary)}
          >
            <ChartLine size={16} />
            <span>Synthèse</span>
          </button>
        </div>
      </div>
      {list.length ? (
        <>
          {summary && (
            <dl className="akc-totals" aria-label="Synthèse des transferts filtrés">
              <div>
                <dt>Montant des transferts</dt>
                <dd>{total((row) => row.total)}</dd>
              </div>
              <div>
                <dt>Déjà versé</dt>
                <dd>{total((row) => row.paid)}</dd>
              </div>
              <div>
                <dt>À verser</dt>
                <dd>{total((row) => (isPayable(row) ? row.total - row.paid : 0))}</dd>
              </div>
            </dl>
          )}
          <div
            onClickCapture={(event) => {
              // Toute la ligne est cliquable, y compris les cellules sans focus natif.
              const row = (event.target as Element).closest('tbody tr')
              if (row) origin.current = row.querySelector('button')
            }}
          >
            <PaymentRows
              rows={list.slice((page - 1) * 10, page * 10)}
              hidden={hidden}
              onSelect={setChosen}
              desc={desc}
              sort={sort}
            />
          </div>
          <div className="pair pagination">
            <span className="meta" role="status">
              {list.length} résultat{list.length > 1 ? 's' : ''} · Page {page} sur {pages}
            </span>
            <div className="row">
              <button
                className="icon"
                aria-label="Page précédente"
                disabled={page <= 1}
                onClick={() => setIndex(page - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="icon"
                aria-label="Page suivante"
                disabled={page >= pages}
                onClick={() => setIndex(page + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="empty" role="status">
          <h2>{state.transfers.length ? 'Aucun transfert trouvé' : 'Aucun transfert enregistré'}</h2>
          {state.transfers.length > 0 && (
            <button className="btn" onClick={reset}>
              Effacer les filtres
            </button>
          )}
        </div>
      )}
      {t && (
        <TransferDetail
          key={t.id}
          t={t}
          context={props}
          close={() => {
            setChosen(undefined)
            if (selected) go('transactions')
          }}
        />
      )}
      {chosen && !t && (
        <Dialog
          title="Transfert indisponible"
          onClose={() => {
            setChosen(undefined)
            if (selected) go('transactions')
          }}
        >
          <p role="alert">Ce transfert ne figure pas dans votre registre.</p>
        </Dialog>
      )}
    </>
  )
}
