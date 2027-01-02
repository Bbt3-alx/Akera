import { ReportLink } from '../reports/Reports'
import { useState } from 'react'
import { ArrowRight, ChevronRight, Wallet } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import type { Order } from '../manager/treasuryTypes'
import OrderHandoff from '../collaborator/OrderHandoff'
import { DetailLine, PinAction } from './TransferActions'
import { dateTime, digits, formatRate, integer, rateNumber } from './transferData'
import type { Props, State } from './types'

const movementNames = {
  withdrawal: 'Retrait de bénéfices',
  coverage: 'Couverture d’impayé',
  loss: 'Perte couverte',
  recovery: 'Recouvrement personnel',
}
const actions: Record<string, string> = {
  orderDeliver: 'Remise sur ordre',
  setClientRate: 'Taux client',
  saveClient: 'Fiche client',
  collectTransfer: 'Collecte',
  requestMobile: 'Collecte Mobile Money',
  repayAdvance: 'Remboursement',
  coverAdvance: 'Couverture',
  refundTransfer: 'Restitution',
  revealCode: 'Consultation du code',
  withdrawProfit: 'Retrait de bénéfices',
  editCollaborator: 'Accès collaborateur',
  inviteCollaborator: 'Invitation',
  reconcileTransfer: 'Reprise de dossier',
  decideChange: 'Décision sur transfert',
  requestChange: 'Demande de modification',
  adopt: 'Solde initial',
}
const remaining = (o: Order) => (o.cancelled ? 0 : o.amount - o.sent)
const format = (hidden: boolean) => (n: number) => money(n, 'GNF', hidden)

function Cash({ state: s, hidden, go }: Props) {
  const gnf = format(hidden)
  const [scope, setScope] = useState('all')
  const entries = s.journal.filter(
    (e) => scope === 'all' || (scope === 'company') === (e.delta != null),
  )
  const transfers = new Map(s.transfers.map((t) => [t.ref, t]))
  const mobile = new Map((s.mobileMoney?.operations ?? []).map((op) => [op.ref, op]))
  const orders = new Map(s.orders.map((o) => [o.ref, o]))
  const movements = new Map(s.finance.movements.map((m) => [m.ref, m]))
  return (
    <div className="stack">
      <div className="titlebar">
        <h1>Caisse</h1>
        <ReportLink go={go} topic="cash" />
        <button className="btn" onClick={() => go('orders')}>
          Ordres de retrait <ArrowRight size={16} />
        </button>
      </div>
      <section className="akc-section">
        <h2>Espèces présentes</h2>
        <div className="value">{gnf(s.finance.physical)}</div>
        {s.finance.incomplete > 0 && (
          <p className="note">
            Total provisoire. Les anciens dossiers incomplets excluent les montants privés inconnus.
          </p>
        )}
        <dl>
          <DetailLine label="Part de l’entreprise">{gnf(s.held)}</DetailLine>
          <DetailLine label="Part privée en caisse">{gnf(s.finance.privateCash)}</DetailLine>
          <DetailLine label="Créances clients hors caisse">{gnf(s.finance.debt)}</DetailLine>
        </dl>
      </section>
      <section className="akc-section">
        <h2>Réservations de l’entreprise</h2>
        <dl>
          <DetailLine label="Ordres en cours">{gnf(s.locked)}</DetailLine>
          <DetailLine label="Restitutions réservées">{gnf(s.refund)}</DetailLine>
          <DetailLine label="Hors réservations locales">{gnf(s.available)}</DetailLine>
        </dl>
        <p className="note">Seul un ordre du gestionnaire autorise une remise à un destinataire.</p>
      </section>
      <section>
        <div className="pair akc-actions">
          <h2>Journal de l’établissement</h2>
          <select
            aria-label="Filtrer le journal"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
          >
            <option value="all">Toutes les opérations</option>
            <option value="company">Mouvements entreprise</option>
            <option value="private">Activité privée</option>
          </select>
        </div>
        {!entries.length && <p className="empty note">Aucune opération pour ce filtre.</p>}
        {entries.map((e) => {
          const t = transfers.get(e.ref)
          const o = orders.get(e.ref)
          const withdrawal = movements.get(e.ref)
          const op = mobile.get(e.ref)
          const link = t
            ? 'transactions'
            : o
              ? 'orders'
              : op
                ? 'mobileMoney'
                : withdrawal
                  ? 'profits'
                  : undefined
          const body = (
            <>
              <span>
                {actions[e.action] ?? 'Écriture du registre'}
                <small>
                  {dateTime(e.at)} · {e.actor}
                </small>
              </span>
              <span>{e.ref}</span>
              <strong>
                {e.delta != null ? gnf(e.delta) : withdrawal ? gnf(-withdrawal.amount) : 'Privé'}
              </strong>
            </>
          )
          return link ? (
            <button
              className="akc-row three"
              key={e.id}
              onClick={() => go(link, t?.id || o?.id || op?.id)}
            >
              {body}
            </button>
          ) : (
            <div className="akc-row three" key={e.id}>
              {body}
            </div>
          )
        })}
      </section>
    </div>
  )
}

function profitReference(ref: string, original?: string) {
  return original && original !== ref ? `${original} · ${ref}` : ref
}

function allocation(s: State, amount: number) {
  const rows = []
  let rest = amount
  for (const t of [...s.transfers].reverse().sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (!(rest > 0)) break
    const part = Math.min(rest, s.finance.privateTerms[t.id]?.available ?? 0)
    if (part) rows.push({ id: t.id, label: profitReference(t.ref, t.externalRef), amount: part })
    rest -= part
  }
  return rows
}

function Confirm(
  props: Props & { order?: Order; close: () => void; done: (value: number) => void },
) {
  const { order, state, run, hidden, close, done, pending } = props
  const max = order ? remaining(order) : state.finance.available
  const [raw, setRaw] = useState('')
  const [checked, setChecked] = useState(false)
  const value = integer(raw)
  const valid = value > 0 && value <= max
  const gnf = format(hidden)
  return (
    <Dialog
      title={order ? 'Remettre des fonds' : 'Retirer des bénéfices'}
      onClose={() => !pending && close()}
      closeDisabled={pending}
    >
      <PinAction
        context={props}
        label={order ? 'Confirmer la remise' : 'Confirmer le retrait'}
        disabled={!valid || !checked}
        submit={(pin) =>
          order
            ? run('orderDeliver', { id: order.id, amount: value, pin })
            : run('withdrawProfit', { amount: value, pin })
        }
        done={() => done(value)}
      >
        {order && (
          <div>
            <h3>{order.recipient}</h3>
            <p className="note">{order.ref}</p>
          </div>
        )}
        <label>
          Montant en GNF
          <input
            required
            inputMode="numeric"
            autoComplete="off"
            value={raw}
            onChange={(e) => {
              setRaw(e.target.value)
              setChecked(false)
            }}
          />
        </label>
        <button
          type="button"
          className="btn quiet"
          disabled={hidden}
          onClick={() => {
            setRaw(digits(max))
            setChecked(false)
          }}
        >
          {order ? 'Tout remettre' : 'Tout retirer'} · {gnf(max)}
        </button>
        {raw && !valid && (
          <p role="alert">Saisissez un montant entier positif dans la limite de {gnf(max)}.</p>
        )}
        {valid && (
          <dl>
            {!order &&
              allocation(state, value).map((row) => (
                <DetailLine key={row.id} label={row.label}>
                  {gnf(row.amount)}
                </DetailLine>
              ))}
            <DetailLine label={order ? 'Reste réservé' : 'Bénéfices restants'}>
              {gnf(max - value)}
            </DetailLine>
            <DetailLine label="Caisse après remise">
              {gnf(state.finance.physical - value)}
            </DetailLine>
          </dl>
        )}
        <label className="check">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            required
          />
          {order
            ? 'J’ai vérifié le destinataire et le montant remis.'
            : 'Je confirme la sortie de ces espèces de ma caisse.'}
        </label>
      </PinAction>
    </Dialog>
  )
}

function Orders(props: Props) {
  const { state: s, go, selected, hidden, pending } = props
  const [devices] = useState(() => new Map<string, string>())
  const [all, setAll] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [notice, setNotice] = useState('')
  const rows = all ? s.orders : s.orders.filter((o) => remaining(o) > 0)
  const order = s.orders.find((o) => o.id === selected)
  const gnf = format(hidden)
  return (
    <div className="stack">
      <div className="titlebar">
        <h1>Ordres de retrait</h1>
        <ReportLink go={props.go} topic="orders" />
      </div>
      <div className="pair akc-actions">
        <span>Réservé · {gnf(s.locked)}</span>
        <label className="check">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />
          Inclure les ordres clos
        </label>
      </div>
      {selected && !order && <p role="alert">Ordre indisponible dans cet établissement.</p>}
      {!rows.length && (
        <p className="empty note">{all ? 'Aucun ordre reçu.' : 'Aucune remise en attente.'}</p>
      )}
      {rows.map((o) => (
        <button
          className="akc-row three"
          key={o.id}
          onClick={() => {
            setNotice('')
            go('orders', o.id)
          }}
        >
          <span>
            {o.recipient}
            <small>
              {dateTime(o.at)} · {o.ref}
            </small>
          </span>
          <span>
            {o.cancelled ? 'Annulé' : !remaining(o) ? 'Remis' : o.sent ? 'Partiel' : 'À remettre'}
          </span>
          <strong>{gnf(remaining(o))}</strong>
        </button>
      ))}
      {order && (
        <Dialog
          title="Ordre de retrait"
          onClose={() => !pending && go('orders')}
          closeDisabled={pending}
        >
          <div className="stack">
            <div>
              <h3>{order.recipient}</h3>
              <p className="note">
                {order.ref} · {dateTime(order.at)}
              </p>
            </div>
            {notice && (
              <p role="status" className="green">
                {notice}
              </p>
            )}
            <dl>
              <DetailLine label="Montant demandé">{gnf(order.amount)}</DetailLine>
              <DetailLine label="Déjà remis">{gnf(order.sent)}</DetailLine>
              <DetailLine label="Reste réservé">{gnf(remaining(order))}</DetailLine>
            </dl>
            {order.cancelled && <p>Ordre annulé · {order.reason}</p>}
            {order.deliveries.map((d, i) => (
              <div className="line" key={i}>
                <span>
                  {d.actor} · {dateTime(d.at)}
                </span>
                <strong>{gnf(d.amount)}</strong>
              </div>
            ))}
            {'claimRequired' in order && order.claimRequired ? (
              <OrderHandoff
                key={order.id}
                owner
                order={order}
                devices={devices}
                run={props.run}
                refresh={props.refresh}
                pending={pending}
                hidden={hidden}
              />
            ) : (
              remaining(order) > 0 && (
                <button className="btn primary" onClick={() => setConfirm(true)}>
                  Remettre des fonds
                </button>
              )
            )}
          </div>
          {confirm && (
            <Confirm
              {...props}
              key={String(hidden)}
              order={order}
              close={() => setConfirm(false)}
              done={(value) => {
                setConfirm(false)
                setNotice('Remise enregistrée · ' + gnf(value))
              }}
            />
          )}
        </Dialog>
      )}
    </div>
  )
}

function Profits(props: Props) {
  const { state: s, hidden, go } = props
  const originalRefs = new Map(s.transfers.map((t) => [t.id, t.externalRef]))
  const [confirm, setConfirm] = useState(false)
  const [notice, setNotice] = useState('')
  const f = s.finance
  const gnf = format(hidden)
  return (
    <div className="stack">
      <div className="titlebar akc-actions">
        <h1>Bénéfices</h1>
        <ReportLink go={go} topic="profits" />
        <button
          className="btn primary"
          disabled={f.available <= 0}
          onClick={() => setConfirm(true)}
        >
          <Wallet size={16} />
          Retirer
        </button>
      </div>
      {notice && (
        <p className="green" role="status">
          {notice}
        </p>
      )}
      <dl>
        <DetailLine label="Disponible au retrait">
          <strong>{gnf(f.available)}</strong>
        </DetailLine>
        <DetailLine label="Marge en attente">{gnf(f.pending)}</DetailLine>
      </dl>
      <p className="note">
        La marge acquise suit le plus faible des deux pourcentages, encaissé et versé. Les retraits
        et les montants affectés à un impayé sont déduits. Un retrait utilise les gains disponibles
        les plus anciens en premier.
      </p>
      <section>
        <h2>Par transfert</h2>
        {!s.transfers.length && <p className="empty note">Aucun transfert enregistré.</p>}
        {s.transfers.map((t) => {
          const v = f.privateTerms[t.id]
          if (!v || v.incomplete)
            return (
              <button key={t.id} className="choice" onClick={() => go('advances', t.id)}>
                {profitReference(t.ref, t.externalRef)} · À compléter <ChevronRight size={15} />
              </button>
            )
          return (
            <details key={t.id} className="akc-breakdown">
              <summary>
                {profitReference(t.ref, t.externalRef)} · {t.client}{' '}
                <strong>{gnf(v.available)}</strong>
              </summary>
              <dl>
                <DetailLine label="Marge potentielle">{gnf(v.potential)}</DetailLine>
                <DetailLine label="Encaissé">
                  {gnf(v.repaid)} / {gnf(v.gross)}
                </DetailLine>
                {v.repaid > v.gross && (
                  <DetailLine label="Restitué ou à restituer">{gnf(v.repaid - v.gross)}</DetailLine>
                )}
                {t.status === 'cancelled' ? (
                  <DetailLine label="Versé avant annulation">
                    {money(t.paid, 'FCFA', hidden)}
                  </DetailLine>
                ) : (
                  <DetailLine label="Versé">
                    {money(t.paid, 'FCFA', hidden)} / {money(t.total, 'FCFA', hidden)}
                  </DetailLine>
                )}
                <DetailLine label="Marge acquise">{gnf(v.earned)}</DetailLine>
                <DetailLine label="Déjà retiré">{gnf(v.withdrawn)}</DetailLine>
                <DetailLine label="Affecté aux couvertures">{gnf(v.allocated)}</DetailLine>
              </dl>
              <button className="btn quiet" onClick={() => go('transactions', t.id)}>
                Détail du transfert <ArrowRight size={16} />
              </button>
            </details>
          )
        })}
      </section>
      <section>
        <h2>Historique privé</h2>
        {!f.movements.length && <p className="empty note">Aucun mouvement privé.</p>}
        {f.movements.map((m) => (
          <details className="akc-breakdown" key={m.id}>
            <summary>
              {movementNames[m.kind]} · {dateTime(m.at)} <strong>{gnf(m.amount)}</strong>
            </summary>
            <p className="note">
              {m.ref} · {s.name} {s.transfers.find((t) => t.id === m.transferId)?.ref}
            </p>
            <dl>
              {m.contribution > 0 && (
                <DetailLine label="Apport physique">{gnf(m.contribution)}</DetailLine>
              )}
              {m.allocations.map((a) => (
                <DetailLine
                  key={a.transferId}
                  label={profitReference(a.ref, originalRefs.get(a.transferId))}
                >
                  {gnf(a.amount)}
                </DetailLine>
              ))}
            </dl>
          </details>
        ))}
      </section>
      {confirm && (
        <Confirm
          {...props}
          key={String(hidden)}
          close={() => setConfirm(false)}
          done={(value) => {
            setNotice('Retrait enregistré · ' + gnf(value))
            setConfirm(false)
          }}
        />
      )}
    </div>
  )
}

function Rates(props: Props) {
  const { state: s, run } = props
  const [raw, setRaw] = useState(s.clientRate ? formatRate(s.clientRate) : '')
  const [follow, setFollow] = useState(!s.fixedRate)
  const [saved, setSaved] = useState(false)
  const rate = rateNumber(raw)
  const { rate: company, roundFCFA, roundGNF } = s.settings
  return (
    <section className="stack">
      <h1>Taux et arrondis</h1>
      <dl>
        <DetailLine label="Taux entreprise">
          {company ? formatRate(company) + ' GNF / FCFA' : 'Non défini'}
        </DetailLine>
        <DetailLine label="Arrondi à la hausse">{money(roundGNF, 'GNF')}</DetailLine>
        <DetailLine label="Arrondi à la baisse">{money(roundFCFA)}</DetailLine>
      </dl>
      <p className="note">
        Votre taux client s’applique aux prochains transferts GNF vers FCFA. Vous pouvez le modifier
        pour une seule opération lors de la saisie.
      </p>
      {saved && (
        <p className="green" role="status">
          Taux par défaut enregistré.
        </p>
      )}
      <PinAction
        context={props}
        key={s.privateRevision}
        label="Enregistrer le taux"
        disabled={follow ? !s.fixedRate : !(rate > 0) || (s.fixedRate && s.clientRate === rate)}
        submit={(pin) => run('setClientRate', { pin, rate: follow ? null : rate })}
        done={() => setSaved(true)}
      >
        <label className="check">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => {
              setFollow(e.target.checked)
              setSaved(false)
            }}
          />
          Suivre le taux de l’entreprise
        </label>
        {!follow && (
          <label>
            Taux client pour 1 FCFA, en GNF
            <input
              value={raw}
              inputMode="decimal"
              onChange={(e) => {
                setRaw(e.target.value)
                setSaved(false)
              }}
              required
            />
          </label>
        )}
        {!follow && rate < company && (
          <p className="notice warn">
            Ce taux peut entraîner une perte. Chaque perte devra être couverte avant confirmation.
          </p>
        )}
      </PinAction>
    </section>
  )
}

export default function Treasury(props: Props) {
  if (props.page === 'orders') return <Orders {...props} />
  if (props.page === 'profits') return <Profits {...props} />
  if (props.page === 'rates') return <Rates {...props} />
  return <Cash {...props} />
}
