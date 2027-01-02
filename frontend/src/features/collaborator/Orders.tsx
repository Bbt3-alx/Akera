import { useState } from 'react'
import Dialog, { money } from '../manager/Dialog'
import { DetailLine } from '../correspondent/TransferActions'
import { clean, dateTime } from '../correspondent/transferData'
import OrderHandoff, { type DelegatedOrder, type HandoffContext } from './OrderHandoff'

export type { DelegatedOrder }

type Props = HandoffContext & {
  orders: DelegatedOrder[]
  selected?: string
  mine?: boolean
  onClose?: () => void
}

const rest = (order: DelegatedOrder) => (order.cancelled ? 0 : order.amount - order.sent)

function status(order: DelegatedOrder) {
  if (order.cancelled) return 'Annulé'
  if (!rest(order)) return 'Remis'
  if (order.claim) return order.claim.status === 'review' ? 'Remise à vérifier' : 'Remise en cours'
  return order.sent ? 'Partiel · disponible' : 'À remettre'
}

export default function Orders({ orders, selected, mine, onClose, ...context }: Props) {
  const [devices] = useState(() => new Map<string, string>())
  const [opened, setOpened] = useState<string>()
  const [closed, setClosed] = useState(false)
  const [query, setQuery] = useState('')
  const candidates = mine ? orders.filter((o) => o.deliveries.some((d) => d.mine)) : orders
  const rows = candidates.filter((o) => clean(o.ref + ' ' + o.recipient).includes(clean(query)))
  const list = rows.filter((o) => closed || rest(o) > 0)
  const personal = rows
    .flatMap((order) =>
      order.deliveries.filter((d) => d.mine).map((delivery) => ({ order, delivery })),
    )
    .sort((a, b) => b.delivery.at.localeCompare(a.delivery.at))
  const key = selected || opened
  const order = candidates.find((o) => o.id === key)
  const gnf = (amount: number) => money(amount, 'GNF', context.hidden)

  function close() {
    if (context.pending) return
    setOpened(undefined)
    if (selected) onClose?.()
  }

  return (
    <div className="stack">
      <h1>{mine ? 'Mes remises' : 'Ordres de retrait'}</h1>
      <div className="pair akc-actions">
        <input
          type="search"
          aria-label="Rechercher une référence ou un destinataire"
          placeholder="Référence ou destinataire"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {!mine && (
          <label className="check">
            <input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
            Inclure les ordres clos
          </label>
        )}
      </div>
      {key && !order && <p role="alert">Ordre indisponible dans cet établissement.</p>}
      {!(mine ? personal : list).length && (
        <p className="empty note">
          {query
            ? 'Aucun résultat.'
            : mine
              ? 'Vous n’avez encore enregistré aucune remise.'
              : closed
                ? 'Aucun ordre reçu.'
                : 'Aucune remise en attente.'}
        </p>
      )}
      {mine
        ? personal.map(({ order: o, delivery: d }) => (
            <button className="akc-row three" key={d.id} onClick={() => setOpened(o.id)}>
              <span>
                {o.recipient}
                <small>{o.ref}</small>
              </span>
              <span>{dateTime(d.at)}</span>
              <strong>{gnf(d.amount)}</strong>
            </button>
          ))
        : list.map((o) => (
            <button className="akc-row three" key={o.id} onClick={() => setOpened(o.id)}>
              <span>
                {o.recipient}
                <small>
                  {dateTime(o.at)} · {o.ref}
                </small>
              </span>
              <span>{status(o)}</span>
              <strong>{gnf(rest(o))}</strong>
            </button>
          ))}
      {order && (
        <Dialog title="Ordre de retrait" onClose={close} closeDisabled={context.pending}>
          <div className="stack">
            <div>
              <h3>{order.recipient}</h3>
              <p className="note">
                {order.ref} · {dateTime(order.at)}
              </p>
            </div>
            <dl>
              <DetailLine label="Montant demandé">{gnf(order.amount)}</DetailLine>
              <DetailLine label="Déjà remis">{gnf(order.sent)}</DetailLine>
              <DetailLine label="Reste réservé">{gnf(rest(order))}</DetailLine>
            </dl>
            {!rest(order) && <p>{order.cancelled ? 'Ordre annulé' : 'Ordre soldé'}</p>}
            {order.deliveries
              .filter((d) => !mine || d.mine)
              .map((d) => (
                <div className="line" key={d.id}>
                  <span>
                    {d.mine ? 'Vous' : d.actor} · {dateTime(d.at)}
                  </span>
                  <strong>{gnf(d.amount)}</strong>
                </div>
              ))}
            <OrderHandoff key={order.id} {...context} order={order} devices={devices} />
          </div>
        </Dialog>
      )}
    </div>
  )
}
