import { JournalExport } from '../reports/Reports'
import { monthPeriod, utcToday } from '../reports/period'
import PeriodPicker from '../reports/PeriodPicker'
import { useEffect, useRef, useState } from 'react'
import type { ManagerProps, ManagerState } from './types'
import type { Commitment } from './treasuryTypes'
import { Command, Item, Line, Reason } from './TreasuryControls'
import TreasuryExchange from './TreasuryExchange'
import TreasuryCash from './TreasuryCash'
import Dialog, { money } from './Dialog'
import './treasury.css'

// Place focus after the workspace has reset its scroll position for this page.
function useLinkedFocus<T extends HTMLElement>(selected?: string) {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (!selected || !ref.current) return
    const frame = requestAnimationFrame(() => {
      ref.current?.focus({ preventScroll: true })
      ref.current?.scrollIntoView?.({ block: 'center' })
    })
    return () => cancelAnimationFrame(frame)
  }, [selected])
  return ref
}

// An override keeps existing orders but may change the coverage of several
// other commitments. Preview each affected line before requesting the PIN.
function priorityPreview(s: ManagerState, target: Commitment) {
  const local = new Map(s.members.filter((m) => m.role === 'correspondent').map((m) => [m.id, m.gnf]))
  for (const order of s.orders) {
    if (order.cancelled) continue
    const key = order.correspondentId
    local.set(key, (local.get(key) ?? 0) - order.amount + order.sent)
  }
  let free = s.reserves.held - s.reserves.locked
  return [target, ...s.reserves.entries.filter((e) => e.id !== target.id)].map((e) => {
    const available = e.correspondentId ? (local.get(e.correspondentId) ?? 0) : free
    const share = Math.min(free, available, e.amount - e.locked)
    if (e.correspondentId) local.set(e.correspondentId, available - share)
    free -= share
    return { entry: e, after: e.locked + share }
  })
}

function Reservations(api: ManagerProps) {
  const { state: s, hidden, go } = api
  const linkedRow = useLinkedFocus<HTMLButtonElement>(api.selected)
  const [override, setOverride] = useState('')
  const g = (v: number) => money(v, 'GNF', hidden)
  const r = s.reserves
  const target = r.entries.find((e) => e.id === override)
  const transfer = (id: string) =>
    s.transfers.find((t) => t.id === s.refunds.find((f) => f.id === id)?.transferId)
  const name = (e: Commitment) =>
    e.type === 'exchange'
      ? 'Change · ' + s.exchanges.find((x) => x.id === e.id)?.ref
      : 'Remboursement · ' + (transfer(e.id)?.ref || 'Reprise')
  const close = () => setOverride('')
  const projection = target ? priorityPreview(s, target) : []
  return (
    <div className="tr-list">
      <div className="titlebar">
        <h1>Réservations et priorités</h1>
        <button className="btn" onClick={() => go('exchange')}>
          Change partenaire
        </button>
      </div>
      <div className="stack">
        <dl>
          <Line label="Chez les correspondants">{g(r.held)}</Line>
          <Line label="Change non affecté">{g(r.global)}</Line>
          <Line label="Sur ordres transmis">{g(r.locked)}</Line>
          <Line label="Pour remboursement">{g(r.reserved - r.locked - r.global)}</Line>
          <Line label="Disponibles">{g(r.free)}</Line>
        </dl>
        <h3>Ordre de couverture</h3>
        <p className="note">
          Les nouvelles entrées couvrent le plus ancien engagement éligible, sauf décision motivée. Un
          remboursement mobilise les GNF de son correspondant d’origine.
        </p>
        {!r.entries.length && <p>Aucun engagement en cours.</p>}
        {r.entries.map((e, i) => (
          <section className="stack" key={e.id}>
            <div className="pair">
              <button
                ref={api.selected === e.id ? linkedRow : undefined}
                className="link"
                onClick={() => {
                  if (e.type === 'refund') go('transactions', transfer(e.id)?.id)
                  else go('exchange', e.id)
                }}
              >
                {name(e)}
              </button>
              <small>{new Date(e.at).toLocaleDateString('fr-FR')}</small>
            </div>
            <dl>
              <Line label="Montant engagé">{g(e.amount)}</Line>
              <Line label="Couvert">{g(e.covered)}</Line>
              {e.locked > 0 && <Line label="Dont ordres protégés">{g(e.locked)}</Line>}
              <Line label="À couvrir">{g(e.missing)}</Line>
            </dl>
            {(i > 0 || e.missing > 0) && e.amount > e.locked && (
              <div>
                <button className="btn" onClick={() => setOverride(e.id)}>
                  Traiter en priorité
                </button>
              </div>
            )}
          </section>
        ))}
        {!!s.priorities.length && (
          <details>
            <summary>Décisions du gestionnaire</summary>
            {s.priorities
              .slice()
              .reverse()
              .map((p, i) => (
                <p key={i}>
                  {p.actor} · {new Date(p.at).toLocaleDateString('fr-FR')} · {p.reason}
                </p>
              ))}
          </details>
        )}
      </div>
      {target && (
        <Dialog title="Modifier la priorité" onClose={close} onBack={close} backDisabled={api.pending}>
          <Command
            api={api}
            action="priority"
            params={{ id: target.id }}
            submit="Confirmer la priorité"
            onDone={close}
          >
            <strong>{name(target)}</strong>
            <dl>
              <Line label="Couverture actuelle">{g(target.covered)}</Line>
              <Line label="Après réaffectation">{g(projection[0].after)}</Line>
              <Line label="Ordres protégés">{g(r.locked)}</Line>
              {projection
                .slice(1)
                .filter((x) => x.after !== x.entry.covered)
                .map(({ entry, after }) => (
                  <Line key={entry.id} label={name(entry)}>
                    {g(entry.covered)} → {g(after)}
                  </Line>
                ))}
            </dl>
            <p className="notice">
              Les engagements suivants peuvent perdre une partie de leur couverture. Aucune sortie de
              fonds ne sera enregistrée.
            </p>
            <Reason />
          </Command>
        </Dialog>
      )}
    </div>
  )
}

function Results(api: ManagerProps) {
  const { state: s, go, hidden } = api
  const linkedAdjustment = s.adjustments.find((a) => api.selected === 'adjustment:' + a.id)
  const linkedRow = useLinkedFocus<HTMLElement>(linkedAdjustment?.id)
  const [period, setPeriod] = useState(() => {
    const date = new Date(linkedAdjustment?.at ?? utcToday())
    return monthPeriod(date.getUTCFullYear(), date.getUTCMonth(), utcToday())
  })
  const within = ({ at }: { at: string }) =>
    !period.from || (at.slice(0, 10) >= period.from && at.slice(0, 10) <= period.to)
  const [correction, setCorrection] = useState('')
  const [newCost, setNewCost] = useState(0)
  const g = (v: number) => money(v, 'GNF', hidden)
  const rate = (v: number) => (hidden ? '••••' : v.toLocaleString('fr-FR', { maximumFractionDigits: 8 }))
  const date = (at: string) => new Date(at).toLocaleDateString('fr-FR', { timeZone: 'UTC' })
  const payments = s.payments.filter(within)
  const changes = s.adjustments.filter(within)
  const stock = s.movements
    .filter((m) => m.acquisition)
    .map((m) => ({ at: m.at, ref: m.ref, amount: m.amount, details: m.acquisition! }))
    .concat(
      s.transits
        .filter((t) => t.acquisition)
        .map((t) => ({
          at: t.collectedAt ?? t.at,
          ref: t.ref,
          amount: t.amount,
          details: t.acquisition!,
        })),
    )
    .filter(within)
    .sort((a, b) => a.at.localeCompare(b.at))
  const payment = s.payments.find((p) => p.id === correction)
  const previous = payment ? s.adjustments.findLast((a) => a.paymentId === payment.id) : undefined
  const current = previous?.cost ?? payment?.cost ?? s.cost
  const realized = payments.reduce((n, p) => n + p.margin, 0)
  const adjusted = changes.reduce((n, a) => n + a.delta, 0)
  const forecast = s.transfers
    .filter((t) => t.status === 'pending' || t.status === 'partial')
    .reduce((n, t) => n + Math.round((t.total - t.paid) * (t.rate - s.cost)), 0)
  const close = () => {
    setCorrection('')
    setNewCost(0)
  }
  return (
    <div className="tr-list">
      <div className="titlebar">
        <h1>Résultats</h1>
        <div className="report-links">
          <PeriodPicker value={period} onChange={setPeriod} />
          <JournalExport
            state={s}
            hidden={hidden}
            filters={{ ...period, topic: 'results' }}
            count={payments.length + stock.length + changes.length}
          />
        </div>
      </div>
      <div className="stack">
        <dl>
          <Line label="Marge réalisée">{g(realized)}</Line>
          <Line label="Régularisations">{g(adjusted)}</Line>
          <Line label="Résultat de la période">
            <strong>{g(realized + adjusted)}</strong>
          </Line>
        </dl>
        <h3>Versements de la période</h3>
        {!payments.length && <p className="note">Aucun versement enregistré sur cette période.</p>}
        <div>
          {payments.map((p) => (
            <Item
              name={p.ref}
              meta={date(p.at) + ' · ' + money(p.amount, 'FCFA', hidden)}
              key={p.id}
              onClick={() => setCorrection(p.id)}
            >
              {g(p.margin)}
              <small>
                Taux {rate(p.rate)} · Coût {rate(p.cost)}
              </small>
            </Item>
          ))}
        </div>
        {changes.length > 0 && (
          <>
            <h3>Régularisations de la période</h3>
            <div>
              {changes.map((a) => (
                <details key={a.id} open={a === linkedAdjustment}>
                  <summary ref={a === linkedAdjustment ? linkedRow : undefined}>
                    {date(a.at)} · {a.source || 'Coût du stock'} · {g(a.delta)}
                  </summary>
                  <p>
                    {a.reason} · {a.actor}
                  </p>
                  <p className="note">
                    {a.sourceAt && 'Versement du ' + date(a.sourceAt) + ' · '}Coût {rate(a.before)} →{' '}
                    {rate(a.cost)}
                  </p>
                  {a.paymentId && (
                    <button className="link" onClick={() => setCorrection(a.paymentId!)}>
                      Revoir le versement
                    </button>
                  )}
                </details>
              ))}
            </div>
          </>
        )}
        <h3>Acquisitions de la période</h3>
        {!stock.length && <p className="note">Aucune acquisition pendant cette période.</p>}
        <div>
          {stock.map((a) => (
            <details key={a.ref}>
              <summary>
                {date(a.at)} · {a.ref} · {money(a.amount, 'FCFA', hidden)}
              </summary>
              <dl>
                <Line label="Stock antérieur">{money(a.details.stock, 'FCFA', hidden)}</Line>
                <Line label="Coût reporté">{rate(a.details.before)}</Line>
                <Line label="Coût d’achat">{rate(a.details.unitCost)}</Line>
                <Line label="Coût pondéré">{rate(a.details.cost)}</Line>
              </dl>
            </details>
          ))}
        </div>
        <h3>Situation actuelle</h3>
        <dl>
          <Line label={'Coût moyen' + (s.estimated ? ' estimé' : '')}>{rate(s.cost)} GNF par FCFA</Line>
          <Line label="Marge prévue sur les soldes payables">{g(forecast)}</Line>
        </dl>
        <div>
          <button className="btn" onClick={() => setCorrection('stock')}>
            Rectifier le coût du stock
          </button>
        </div>
      </div>
      {correction && (
        <Dialog
          title={payment ? 'Versement · ' + payment.ref : 'Coût du stock'}
          onClose={close}
          onBack={close}
          backDisabled={api.pending}
        >
          <Command
            api={api}
            action="costCorrect"
            params={payment ? { paymentId: payment.id } : {}}
            onDone={close}
            submit="Enregistrer la régularisation"
          >
            {payment && (
              <>
                <button
                  className="link"
                  type="button"
                  onClick={() => go('transactions', payment.transferId)}
                >
                  Retrouver le transfert et le reçu
                </button>
                <p>
                  {date(payment.at)} · {money(payment.amount, 'FCFA', hidden)} · Marge publiée{' '}
                  {g(payment.margin)}
                </p>
              </>
            )}
            <dl>
              <Line label="Coût retenu">{rate(current)}</Line>
            </dl>
            <label>
              Coût corrigé en GNF par FCFA
              <input
                required
                name="cost"
                type="number"
                min="0.000001"
                inputMode="decimal"
                step="any"
                onChange={(e) => setNewCost(Number(e.target.value))}
              />
            </label>
            {payment && newCost > 0 && (
              <dl>
                <Line label="Écart à enregistrer">
                  {g(
                    Math.round(payment.amount * (payment.rate - newCost)) -
                      (previous?.margin ?? payment.margin),
                  )}
                </Line>
              </dl>
            )}
            <Reason />
            <p className="notice">
              {payment
                ? 'L’écart sera enregistré dans le mois actuel. Le reçu et la marge publiée resteront inchangés.'
                : 'Le nouveau coût s’appliquera aux versements futurs. Les mois antérieurs resteront inchangés.'}
            </p>
          </Command>
        </Dialog>
      )}
    </div>
  )
}

export default function Treasury(api: ManagerProps) {
  if (api.page === 'cash' || api.page === 'transit')
    return <TreasuryCash key={api.page + api.selected} {...api} />
  if (api.page === 'reservations') return <Reservations {...api} />
  if (api.page === 'results') return <Results {...api} />
  return <TreasuryExchange key={api.page} {...api} />
}
