import { useEffect, useRef, useState, type FormEvent } from 'react'
import { money } from '../manager/Dialog'
import { PinField } from '../manager/TransactionPin'
import type { Order } from '../manager/treasuryTypes'
import { DetailLine } from '../correspondent/TransferActions'
import { dateTime, digits, integer } from '../correspondent/transferData'

type Claim = {
  id: string
  at: string
  verifyAt: string
  mine: boolean
  actor?: string
  status: 'active' | 'review'
}
type Verification = {
  id: string
  actor: string
  claimedAt: string
  at: string
  amount: number
  reason: string
  verifiedBy: string
}
type HandoffOrder = Order & {
  claim?: Claim
  verifications?: Verification[]
}
export type DelegatedOrder = Omit<HandoffOrder, 'deliveries' | 'verifications'> & {
  claimRequired?: boolean
  deliveries: (Order['deliveries'][number] & { id: string; mine: boolean })[]
}
export type HandoffContext = {
  run: (action: string, payload: Record<string, unknown>) => Promise<Record<string, unknown>>
  pending?: boolean
  hidden: boolean
  refresh?: () => Promise<unknown>
}
type Props = HandoffContext & {
  order: HandoffOrder
  owner?: boolean
  // Held by the list while the dialog is closed. Never persisted or shared across tabs.
  devices: Map<string, string>
}

function Confirmation({
  order,
  resolve,
  busy,
  submit,
  release,
  review,
}: {
  order: HandoffOrder
  resolve: boolean
  busy: boolean
  submit: (payload: Record<string, unknown>) => void
  release: () => void
  review: () => void
}) {
  const [outcome, setOutcome] = useState('')
  const [amount, setAmount] = useState('')
  const [checked, setChecked] = useState(false)
  const [reason, setReason] = useState('')
  const [abandon, setAbandon] = useState(false)
  const none = resolve && outcome === 'none'
  const max = order.amount - order.sent
  const value = none ? 0 : integer(amount)
  const valid = none || (value > 0 && value <= max)
  const ready = valid && (resolve ? outcome && reason.trim() : checked)

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || busy) return
    const input = event.currentTarget.elements.namedItem('pin') as HTMLInputElement
    const pin = input.value
    input.value = ''
    if (!/^[0-9]{6}$/.test(pin)) return
    submit({ amount: value, pin, ...(resolve ? { reason: reason.trim() } : { attested: true }) })
  }

  if (abandon)
    return (
      <div className="stack">
        <p>
          Les espèces sont-elles toujours en caisse ? En cas de doute, demandez une vérification.
        </p>
        <button className="btn" disabled={busy} onClick={release}>
          Je n’ai rien remis, libérer l’ordre
        </button>
        <button className="btn quiet" disabled={busy} onClick={() => setAbandon(false)}>
          Retour
        </button>
      </div>
    )

  return (
    <form className="stack akc-operation" onSubmit={confirm}>
      {resolve && (
        <label>
          Résultat de la vérification
          <select
            value={outcome}
            required
            disabled={busy}
            onChange={(e) => setOutcome(e.target.value)}
          >
            <option value="">En attente de vérification</option>
            <option value="none">Aucune espèce remise</option>
            <option value="paid">Espèces remises</option>
          </select>
        </label>
      )}
      {(!resolve || outcome === 'paid') && (
        <>
          <label>
            {resolve ? 'Montant effectivement remis en GNF' : 'Montant en GNF'}
            <input
              required
              autoComplete="off"
              inputMode="numeric"
              value={amount}
              readOnly={busy}
              onChange={(e) => {
                setAmount(e.target.value)
                setChecked(false)
              }}
            />
          </label>
          {!resolve && (
            <button
              className="btn quiet"
              type="button"
              disabled={busy}
              onClick={() => {
                setAmount(digits(max))
                setChecked(false)
              }}
            >
              Tout remettre · {money(max, 'GNF')}
            </button>
          )}
          {amount && !valid && (
            <p role="alert">Saisissez un montant entier de 1 à {money(max, 'GNF')}.</p>
          )}
          {valid && (
            <dl>
              <DetailLine label="Remise">{money(value, 'GNF')}</DetailLine>
              <DetailLine label="Reste réservé après remise">
                {money(max - value, 'GNF')}
              </DetailLine>
            </dl>
          )}
        </>
      )}
      {resolve ? (
        <>
          {none && <p>Le solde réservé restera inchangé.</p>}
          <label>
            Motif de la vérification
            <textarea
              required
              maxLength={300}
              value={reason}
              readOnly={busy}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
        </>
      ) : (
        <label className="check">
          <input
            required
            type="checkbox"
            checked={checked}
            disabled={busy || !valid}
            onChange={(e) => setChecked(e.target.checked)}
          />
          J’ai vérifié le destinataire et remis ces espèces à {order.recipient}.
        </label>
      )}
      <PinField label="PIN de transaction" name="pin" busy={busy} />
      <button className="btn primary large" disabled={busy || !ready}>
        {resolve ? (none ? 'Libérer l’ordre' : 'Régulariser la remise') : 'Confirmer la remise'}
      </button>
      {!resolve && (
        <>
          <button
            type="button"
            className="btn"
            disabled={busy || checked}
            onClick={() => setAbandon(true)}
          >
            Abandonner avant remise
          </button>
          <button type="button" className="btn quiet" disabled={busy} onClick={review}>
            Signaler un doute sur la remise
          </button>
        </>
      )}
    </form>
  )
}

export default function OrderHandoff({
  order,
  owner,
  devices,
  run,
  refresh,
  hidden,
  pending,
}: Props) {
  const { claim, id } = order
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [expired, setExpired] = useState('')
  const [sending, setSending] = useState(false)
  const locked = useRef(false)
  const busy = sending || !!pending
  const review = claim?.status === 'review'
  const deadline = claim && !review && Date.parse(claim.verifyAt)
  const stale = !!claim && !review && expired === claim.id
  const secret = claim?.mine && devices.get(claim.id)
  const active = !!secret && !review && !stale
  const available = !order.cancelled && order.sent < order.amount
  const gnf = (value: number) => money(value, 'GNF', hidden)

  useEffect(() => {
    if (!deadline || !claim || stale) return
    const timer = window.setTimeout(() => setExpired(claim.id), Math.max(0, deadline - Date.now()))
    return () => window.clearTimeout(timer)
  }, [claim, deadline, stale])

  async function execute(action: string, success: string, data: Record<string, unknown> = {}) {
    if (busy || locked.current) return
    locked.current = true
    setSending(true)
    setNotice('')
    setError('')
    try {
      if (action === 'refresh') {
        await refresh?.()
      } else if (action === 'orderClaim') {
        const token = crypto.randomUUID()
        const { claimId } = await run(action, { id, token })
        if (typeof claimId !== 'string')
          throw Error('Vérifiez la prise en charge avant toute remise.')
        devices.set(claimId, token)
      } else if (claim && (action === 'orderResolve' || active)) {
        if (deadline && deadline <= Date.now()) {
          setExpired(claim.id)
          return
        }
        await run(action, {
          id,
          claimId: claim.id,
          ...(action === 'orderResolve' ? {} : { token: secret }),
          ...data,
        })
        devices.delete(claim.id)
      } else return
      setNotice(success)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Vérifiez l’état de la remise avant de poursuivre.')
    } finally {
      setSending(false)
      locked.current = false
    }
  }

  return (
    <div className="stack">
      {order.verifications?.map((v) => (
        <div key={v.id} className="akc-section">
          <h3>{v.amount ? 'Remise régularisée' : 'Ordre libéré sans remise'}</h3>
          <p>
            Prise en charge par {v.actor} · {dateTime(v.claimedAt)}
          </p>
          {!!v.amount && (
            <p>
              Espèces remises par {v.actor} · {gnf(v.amount)}
            </p>
          )}
          <p>
            Vérification par {v.verifiedBy} · {dateTime(v.at)}
          </p>
          <p className="note">{v.reason}</p>
        </div>
      ))}
      {available && (
        <>
          <div>
            <h3>
              {!claim ? 'Disponible' : review || stale ? 'Remise à vérifier' : 'Remise en cours'}
            </h3>
            {claim && (
              <p className="note">
                {claim.actor ? 'Prise en charge par ' + claim.actor : 'Prise en charge'} ·{' '}
                {dateTime(claim.at)}
              </p>
            )}
          </div>
          {stale ? (
            <p>Ne remettez plus d’espèces. Actualisez la fiche pour vérifier le résultat.</p>
          ) : review ? (
            <p>
              {owner
                ? 'Vérifiez la situation avec la personne concernée. En cas de doute, laissez l’ordre bloqué.'
                : 'Attendez la vérification du titulaire. Ne remettez pas d’espèces.'}
            </p>
          ) : claim && !active ? (
            <p>
              {claim.mine
                ? 'Reprenez la remise dans l’onglet d’origine. Si la session est interrompue, le titulaire devra vérifier la remise.'
                : 'La personne qui a commencé la remise doit la terminer ou l’abandonner.'}
            </p>
          ) : null}
          {refresh && claim && !active && (
            <button className="btn" disabled={busy} onClick={() => execute('refresh', '')}>
              Actualiser la fiche
            </button>
          )}
          {hidden ? (
            <p className="note">Affichez les montants pour effectuer une remise.</p>
          ) : !claim ? (
            <button
              className="btn primary"
              disabled={busy}
              onClick={() => execute('orderClaim', '')}
            >
              Commencer la remise
            </button>
          ) : (
            (active || (review && owner)) && (
              <>
                {active && (
                  <p className="note">
                    Vérifiez le destinataire et le montant avant de remettre les espèces. Confirmez
                    avant le {dateTime(claim.verifyAt)}. Après ce délai, la remise restera bloquée
                    pour vérification.
                  </p>
                )}
                <Confirmation
                  key={claim.id + claim.status}
                  order={order}
                  resolve={review}
                  busy={busy}
                  submit={(payload) =>
                    execute(
                      review ? 'orderResolve' : 'orderDeliver',
                      review ? 'Vérification enregistrée.' : 'Remise enregistrée.',
                      payload,
                    )
                  }
                  release={() => execute('orderRelease', 'Ordre libéré sans remise.')}
                  review={() => execute('orderReview', 'Remise signalée au titulaire.')}
                />
              </>
            )
          )}
        </>
      )}
      {notice && (
        <p className="green" role="status">
          {notice}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
