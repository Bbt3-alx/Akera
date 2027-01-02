import { useState } from 'react'
import { ReportLink } from '../reports/Reports'
import { ArrowUpRight, Plus } from 'lucide-react'
import Dialog, { money } from './Dialog'
import { Command, Filter, Item, Line, NumberField, Reason } from './TreasuryControls'
import type { ManagerProps } from './types'
import type { Transit } from './treasuryTypes'

const statuses = {
  requested: 'À récupérer',
  pending: 'En transit',
  received: 'Reçue',
  cancelled: 'Restituée',
  blocked: 'Bloquée',
}
const operations: Record<string, string> = {
  complete: 'Compléter la remise',
  rectify: 'Rectifier le montant',
  cancel: 'Annuler après restitution',
}
const pending = (t: Transit) => t.status === 'pending' || t.status === 'blocked'
const date = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'UTC' })

export default function TreasuryCash(api: ManagerProps) {
  const { state: s, hidden, page, go, selected } = api
  const [view, setView] = useState('')
  const [status, setStatus] = useState(selected === 'blocked' ? 'blocked' : '')
  const [search, setSearch] = useState('')
  const linkedCash = page === 'cash' && selected?.startsWith('account:') ? selected.slice(8) : ''
  const [chosenCash, setCash] = useState('main')
  const cash = Object.hasOwn(s.cash, linkedCash) ? linkedCash : chosenCash
  const [value, setValue] = useState(0)
  const [operation, setOperation] = useState('complete')
  const fcfa = (v: number) => money(v, 'FCFA', hidden)
  const gnf = (v: number) => money(v, 'GNF', hidden)
  const member = (key: string) => s.members.find((m) => m.id === key)?.name || 'Ancien membre'
  const cashName = (key: string) => (key === 'main' ? 'Caisse principale' : member(key))
  const staff = s.members.filter(
    (m) => m.role === 'employee' && m.status === 'active' && m.permissions.includes('pay'),
  )
  const total = (items: Transit[]) => fcfa(items.reduce((n, t) => n + t.amount, 0))
  const blocked = total(s.transits.filter((t) => t.status === 'blocked'))
  const travelling = total(s.transits.filter(pending))
  const back = () => {
    setView('')
    setValue(0)
    setOperation('complete')
  }
  const record = s.transits.find((t) => t.id === (view || selected))
  const movement = page === 'cash' && s.movements.find(
    (m) => Object.hasOwn(s.cash, m.cashId) && (view ? view === m.id : selected === 'movement:' + m.id),
  )

  const fromTo = (t: Transit) =>
    t.direction === 'out'
      ? 'Vers ' + member(t.employeeId)
      : t.employeeId
        ? 'De ' + member(t.employeeId)
        : 'Récupération directe'
  const filtered = s.transits.filter(
    (t) =>
      (!status || t.status === status) &&
      [fromTo(t), t.ref, t.sourceRef, s.exchanges.find((e) => e.id === t.exchangeId)?.ref]
        .join(' ')
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  )
  const finish = () => {
    back()
    setStatus('')
    if (selected) go(page)
  }
  const title = movement
    ? 'Mouvement de caisse'
    : record
      ? 'Remise · ' + record.ref
      : view === 'send'
        ? 'Approvisionner un employé'
        : view === 'deposit'
          ? 'Dépôt en caisse principale'
          : page === 'cash'
            ? 'Caisses et disponibilité'
            : 'Fonds en transit'
  const close = () => go('home')
  const previous = view ? back : () => go(page)
  return (
    <Dialog
      title={title}
      onClose={view || record || movement ? previous : close}
      onBack={view ? back : api.goBack}
      backDisabled={api.pending}
    >
      <div className="stack tr-list">
        {!view && !record && !movement && (
          <div className="report-links">
            <ReportLink go={go} topic={page === 'cash' ? 'cash' : 'orders'} />
          </div>
        )}
        {view === 'deposit' ? (
          <Command api={api} action="cashDeposit" submit="Confirmer le dépôt" onDone={back}>
            <NumberField label="Montant en FCFA" onValue={setValue} />
            <label>
              Mode de dépôt
              <select name="method">
                <option value="cash">Espèces</option>
                <option value="bank">Banque</option>
                <option value="mobile_money">Mobile Money</option>
                <option value="other">Autre</option>
              </select>
            </label>
            <label>
              Référence du dépôt
              <input name="reference" required maxLength={80} />
            </label>
            <label>
              Coût en GNF pour 1 FCFA
              <input
                name="cost"
                required
                type="number"
                step="any"
                min="0.000001"
                inputMode="decimal"
                defaultValue={s.cost || undefined}
              />
            </label>
            <label>
              Note (facultatif)
              <input name="note" maxLength={300} />
            </label>
            <dl>
              <Line label="Solde avant">{fcfa(s.cash.main)}</Line>
              <Line label="Après dépôt">{fcfa(s.cash.main + value)}</Line>
            </dl>
            <p className="note">Si ces fonds sont en transit, confirmez la réception depuis la remise.</p>
            <div>
              <button type="button" className="link" onClick={() => go('transit')}>
                Retrouver une remise
              </button>
            </div>
          </Command>
        ) : view === 'send' ? (
          <Command api={api} action="cashSend" submit="Confirmer la remise" onDone={() => go('transit')}>
            <label>
              Caisse destinataire
              <select name="employeeId" required>
                <option value="">Choisir un employé</option>
                {staff.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <NumberField max={s.cash.main} label="Montant remis en FCFA" onValue={setValue} />
            <dl>
              <Line label="Caisse principale">{fcfa(s.cash.main)}</Line>
              <Line label="Après remise">{fcfa(s.cash.main - value)}</Line>
            </dl>
            <p className="note">
              Les espèces deviennent disponibles dans la caisse de l’employé après sa confirmation.
            </p>
          </Command>
        ) : movement ? (
          <>
            <h3>{movement.kind}</h3>
            <div className="value">{fcfa(movement.amount)}</div>
            <dl>
              <Line label="Caisse">{cashName(movement.cashId)}</Line>
              <Line label="Référence">{movement.ref}</Line>
              <Line label="Auteur">{movement.actor}</Line>
              <Line label="Date">{date(movement.at)}</Line>
              <Line label="Avant">{fcfa(movement.before)}</Line>
              <Line label="Après">{fcfa(movement.after)}</Line>
            </dl>
            {movement.note && <p>{movement.note}</p>}
            {s.transits.some((t) => t.ref === movement.ref) && (
              <button
                className="btn"
                onClick={() => go('transit', s.transits.find((t) => t.ref === movement.ref)?.id)}
              >
                Voir la remise
              </button>
            )}
            {s.payments.some((p) => p.ref === movement.ref) && (
              <button
                className="btn"
                onClick={() =>
                  go('transactions', s.payments.find((p) => p.ref === movement.ref)?.transferId)
                }
              >
                Retrouver le reçu
              </button>
            )}
          </>
        ) : record ? (
          <>
            <div className="pair">
              <span>{fromTo(record)}</span>
              <span className="badge">{statuses[record.status]}</span>
            </div>
            <div className="value">
              {fcfa(record.requested && record.status === 'requested' ? record.requested : record.amount)}
            </div>
            <dl>
              <Line label={date(record.at)}>{record.actor}</Line>
              {record.collector && <Line label="Récupération">{record.collector}</Line>}
              {record.receiver && <Line label="Réception">{record.receiver}</Line>}
              {record.counted != null && <Line label="Compté">{fcfa(record.counted)}</Line>}
              {record.status === 'blocked' && (
                <Line label="Écart">{fcfa((record.counted ?? 0) - record.amount)}</Line>
              )}
              {record.sourceRef && <Line label="Remise initiale">{record.sourceRef}</Line>}
            </dl>
            {record.status === 'pending' && record.direction === 'in' && (
              <Command
                api={api}
                action="cashReceive"
                params={{ id: record.id }}
                submit={value === record.amount ? 'Confirmer la réception' : 'Signaler l’écart'}
                onDone={finish}
              >
                <NumberField name="counted" label="Espèces comptées en FCFA" zero onValue={setValue} />
                <p className="note">
                  En cas d’écart, la totalité reste bloquée. Le règlement du partenaire reste acquis.
                </p>
              </Command>
            )}
            {record.status === 'pending' && record.direction === 'out' && (
              <p className="notice">
                En attente du comptage de l’employé. Cette somme est indisponible dans les deux caisses.
              </p>
            )}
            {record.status === 'blocked' && !record.resolution && (
              <Command
                api={api}
                action="cashResolve"
                params={{ id: record.id }}
                submit="Proposer la régularisation"
                onDone={finish}
              >
                <label>
                  Décision
                  <select
                    name="operation"
                    value={operation}
                    onChange={(e) => setOperation(e.target.value)}
                  >
                    {Object.entries(operations)
                      .filter(([k]) => k !== 'rectify' || (record.counted ?? 0) < record.amount)
                      .map(([key, label]) => (
                        <option value={key} key={key}>
                          {label}
                        </option>
                      ))}
                  </select>
                </label>
                <Reason />
                {operation === 'cancel' && (
                  <label className="check">
                    <input type="checkbox" required name="returned" />
                    Les espèces ont été restituées.
                  </label>
                )}
                <p className="notice warn">
                  Toute la remise reste bloquée jusqu’à la confirmation de l’employé.
                </p>
              </Command>
            )}
            {record.resolution && (
              <>
                <strong>{operations[record.resolution.operation]}</strong>
                <p>{record.resolution.reason}</p>
                <p className="note">
                  {record.resolution.actor} · {date(record.resolution.at)}
                </p>
                {record.resolution.confirmedAt ? (
                  <p>
                    Confirmé par {record.resolution.confirmedBy} le {date(record.resolution.confirmedAt)}{' '}
                    · {fcfa(record.resolution.value ?? 0)}
                  </p>
                ) : (
                  <p className="notice">Confirmation de l’employé en attente.</p>
                )}
                {record.resolution.remainderRef && (
                  <p>Reliquat en transit · {record.resolution.remainderRef}</p>
                )}
              </>
            )}
            {record.exchangeId && (
              <button className="btn" onClick={() => go('exchange', record.exchangeId)}>
                Retrouver le change
              </button>
            )}
          </>
        ) : page === 'transit' ? (
          <>
            <p className="note">En transit · indisponible</p>
            <div className="value">{travelling}</div>
            <dl>
              <Line label="Dont bloqués">{blocked}</Line>
            </dl>
            <Filter
              label="Employé, remise ou accord"
              search={search}
              setSearch={setSearch}
              status={status}
              setStatus={setStatus}
              options={statuses}
            />
            <div>
              {[...filtered].reverse().map((t) => (
                <Item
                  key={t.id}
                  name={fromTo(t)}
                  meta={t.ref + ' · ' + date(t.at)}
                  onClick={() => setView(t.id)}
                >
                  {fcfa(t.status === 'requested' ? (t.requested ?? 0) : t.amount)}
                  <small>{statuses[t.status]}</small>
                </Item>
              ))}
              {!filtered.length && <p className="note">Aucune remise pour cette sélection.</p>}
            </div>
            <div>
              <button className="btn" onClick={() => go('cash')}>
                Consulter les caisses
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="value">{fcfa(s.cash.main)}</div>
            <p className="note">Caisse principale · disponible</p>
            <div className="row">
              <button className="btn primary" onClick={() => setView('deposit')}>
                <Plus size={16} />
                Dépôt
              </button>
              {staff.length > 0 && (
                <button className="btn" onClick={() => setView('send')}>
                  <ArrowUpRight size={16} />
                  Approvisionner
                </button>
              )}
            </div>
            <dl>
              <Line label="En transit">{travelling}</Line>
              <Line label="Dont bloqués">{blocked}</Line>
            </dl>
            <div>
              <button className="link" onClick={() => go('transit')}>
                Suivre les fonds en transit
              </button>
            </div>
            <h3>Chez les correspondants</h3>
            <dl>
              {s.members
                .filter((m) => m.role === 'correspondent')
                .map((m) => (
                  <Line key={m.id} label={m.name}>
                    {gnf(m.gnf)}
                  </Line>
                ))}
              <Line label="Détenus">{gnf(s.reserves.held)}</Line>
              <Line label="Réservés">{gnf(s.reserves.reserved)}</Line>
              <Line label="Disponibles">{gnf(s.reserves.free)}</Line>
            </dl>
            <div>
              <button className="link" onClick={() => go('reservations')}>
                Voir les réservations
              </button>
            </div>
            <h3>Journal de caisse</h3>
            <label>
              Caisse
              <select
                value={cash}
                onChange={(e) => {
                  if (linkedCash) go('cash', 'account:' + e.target.value)
                  else setCash(e.target.value)
                }}
              >
                {Object.keys(s.cash).map((k) => (
                  <option key={k} value={k}>
                    {cashName(k)}
                  </option>
                ))}
              </select>
            </label>
            <dl>
              <Line label="Disponible">{fcfa(s.cash[cash])}</Line>
            </dl>
            {!s.movements.some((m) => m.cashId === cash) && (
              <p className="note">Aucun mouvement depuis l’ouverture.</p>
            )}
            <div>
              {s.movements
                .filter((m) => m.cashId === cash)
                .reverse()
                .map((m) => (
                  <Item
                    key={m.id}
                    name={m.kind}
                    meta={date(m.at) + ' · ' + m.ref}
                    onClick={() => setView(m.id)}
                  >
                    {fcfa(m.amount)}
                    <small>{m.actor}</small>
                  </Item>
                ))}
            </div>
          </>
        )}
      </div>
    </Dialog>
  )
}
