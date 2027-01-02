import { useState } from 'react'
import { money } from '../manager/Dialog'
import { fifo } from '../correspondent/finance'
import { dateTime, digits, integer, receiptNames } from '../correspondent/transferData'
import { Confirmation, ReceiptButton } from './OperationControls'
import type { Client, OperationProps } from './types'

type RepaymentProps = { context: OperationProps; client?: Client; close: () => void }
type Payment = { receiptId: string; name: string; amount: number; balance: number }

function AllocationForm({
  context,
  client,
  done,
}: {
  context: OperationProps
  client: Client
  done: (payment: Payment) => void
}) {
  const { state } = context
  const [raw, setRaw] = useState('')
  const [manual, setManual] = useState<Record<string, string>>()
  const amount = integer(raw)
  // The server orders outstanding advances oldest first, including ties.
  const rows = state.debts.filter((row) => row.clientId === client.id && row.debt > 0)
  const max = rows.reduce((total, row) => total + row.debt, 0)
  const possible = amount > 0 && amount <= max && amount <= client.debt
  const automatic = new Map(
    fifo(rows, possible ? amount : 0).map((part) => [part.transferId, part.amount]),
  )
  const parts = rows.map((row) => ({
    ...row,
    amount: manual ? integer(manual[row.transferId] || '0') : (automatic.get(row.transferId) ?? 0),
  }))
  const assigned = parts.reduce((total, row) => total + row.amount, 0)
  const invalid = parts.some((row) => !(row.amount >= 0 && row.amount <= row.debt))
  const valid = possible && !invalid && assigned === amount
  const allocations = parts
    .filter((part) => part.amount > 0)
    .map((part) => ({ transferId: part.transferId, amount: part.amount }))

  if (!rows.length) return <p role="status">Aucune avance à rembourser sur cette fiche.</p>
  return (
    <Confirmation
      context={context}
      label="Confirmer l’encaissement"
      action="repayAdvance"
      payload={{ transferId: allocations[0]?.transferId, amount, allocations }}
      disabled={!valid}
      done={(result) =>
        done({
          receiptId: String(result.receiptId),
          name: client.name,
          amount,
          balance: client.debt - amount,
        })
      }
    >
      {max !== client.debt && (
        <p className="pair">
          Dette remboursable <strong>{money(max, 'GNF')}</strong>
        </p>
      )}
      <label className="currency">
        Montant reçu
        <input
          name="amount"
          inputMode="numeric"
          autoComplete="off"
          maxLength={23}
          required
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value)
            setManual(undefined)
          }}
        />
        <span>GNF</span>
      </label>
      {raw && !possible && (
        <p role="alert">
          {amount > Math.min(max, client.debt)
            ? 'Le montant dépasse la dette remboursable.'
            : 'Saisissez un montant entier positif.'}
        </p>
      )}
      <div className="pair">
        <h3>{possible ? 'Répartition' : 'Avances à rembourser'}</h3>
        {possible && rows.length > 1 && (
          <button
            type="button"
            className="link"
            onClick={() =>
              setManual(
                manual
                  ? undefined
                  : Object.fromEntries(parts.map((p) => [p.transferId, digits(p.amount)])),
              )
            }
          >
            {manual ? 'Par ancienneté' : 'Modifier'}
          </button>
        )}
      </div>
      {parts.map((part) => (
        <section key={part.transferId} className="stacked akc-allocation">
          <p>
            {part.ref}
            <small className="akc-sub">{dateTime(part.at)}</small>
          </p>
          <p className="pair">
            Dette <strong>{money(part.debt, 'GNF')}</strong>
          </p>
          {manual ? (
            <label className="currency">
              Affecter à {part.ref}
              <input
                name={'part-' + part.transferId}
                value={manual[part.transferId]}
                maxLength={23}
                inputMode="numeric"
                autoComplete="off"
                onChange={(e) => setManual({ ...manual, [part.transferId]: e.target.value })}
              />
              <span>GNF</span>
            </label>
          ) : (
            possible && (
              <p className="pair">
                Affecté <strong>{money(part.amount, 'GNF')}</strong>
              </p>
            )
          )}
          {possible &&
            (part.amount >= 0 && part.amount <= part.debt ? (
              <p className="pair">
                Reste dû <strong>{money(part.debt - part.amount, 'GNF')}</strong>
              </p>
            ) : (
              <p role="alert">Vérifiez le montant affecté à cette avance.</p>
            ))}
        </section>
      ))}
      {possible && !invalid && !valid && (
        <p role="alert">Répartissez exactement le montant reçu.</p>
      )}
      {valid && (
        <p className="pair">
          Dette après versement <strong>{money(client.debt - amount, 'GNF')}</strong>
        </p>
      )}
    </Confirmation>
  )
}

export function Repayment({ context, client, close }: RepaymentProps) {
  const { state, hidden } = context
  const [payment, setPayment] = useState<Payment>()
  const [updating, setUpdating] = useState(false)
  const [error, setError] = useState('')
  async function refresh() {
    setUpdating(true)
    setError('')
    try {
      await context.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Actualisation impossible.')
    } finally {
      setUpdating(false)
    }
  }

  if (payment) {
    const receipt = state.receipts.find((r) => r.id === payment.receiptId)
    return (
      <div className="stack">
        <h3 role="status">Remboursement enregistré</h3>
        <p>{payment.name}</p>
        <p className="pair">
          Montant reçu <strong>{money(payment.amount, 'GNF', hidden)}</strong>
        </p>
        <p className="pair">
          Dette après versement <strong>{money(payment.balance, 'GNF', hidden)}</strong>
        </p>
        {receipt && <p className="meta">{receipt.ref}</p>}
        <ReceiptButton context={context} id={payment.receiptId} label={receiptNames.repayment} />
        <button type="button" className="btn primary" onClick={close}>
          Terminer
        </button>
      </div>
    )
  }
  if (!client) return <p role="alert">Cette fiche n’est plus disponible.</p>
  return (
    <div className="stack">
      <div>
        <h3>{client.name}</h3>
        <p className="meta">{client.phone}</p>
      </div>
      {client.unresolved ? (
        <>
          <p className="notice warn" role="alert">
            Demandez à {state.ownerName} de vérifier les anciennes avances de ce client avant
            d’encaisser.
          </p>
          <button
            type="button"
            className="btn"
            disabled={updating || context.pending}
            onClick={refresh}
          >
            {updating ? 'Actualisation…' : 'Actualiser les avances'}
          </button>
          {error && <p role="alert">{error}</p>}
        </>
      ) : (
        <>
          <p className="pair">
            Dette du client <strong>{money(client.debt, 'GNF', hidden)}</strong>
          </p>
          {hidden ? (
            <p role="status">Affichez les montants avant d’encaisser.</p>
          ) : (
            <AllocationForm
              context={context}
              client={client}
              done={setPayment}
              key={[client.id, state.revision, state.privateRevision].join(':')}
            />
          )}
        </>
      )}
    </div>
  )
}
