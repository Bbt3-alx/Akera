import { useState } from 'react'
import { money } from '../manager/Dialog'
import { ChooseClient, ClientSelection } from './ClientFields'
import { DetailLine, PinAction } from './TransferActions'
import {
  advancesFor,
  dateTime,
  digits,
  formatRate,
  integer,
  rateNumber,
  type ClientRow,
  type TransferRow,
} from './transferData'
import { fifo } from './finance'
import type { Props } from './types'

type AdvanceAction = {
  context: Props
  transfer: TransferRow
  done: (message: string) => void
}

function AmountField({
  name,
  label,
  value,
  change,
  optional = false,
}: {
  name: string
  label: string
  value: string
  change: (text: string) => void
  optional?: boolean
}) {
  return (
    <label className="currency">
      {label}
      <input
        name={name}
        type="text"
        inputMode="numeric"
        value={value}
        required={!optional}
        maxLength={23}
        autoComplete="off"
        onChange={(e) => change(e.target.value)}
      />
      <span>GNF</span>
    </label>
  )
}

export function Repayment({
  context,
  client,
  done,
}: {
  context: Props
  client: ClientRow
  done: (receipt: string) => void
}) {
  const { state, hidden } = context
  const [raw, setRaw] = useState('')
  const [manual, setManual] = useState<Record<string, string>>()
  const value = integer(raw)
  const gnf = (n: number) => money(n, 'GNF', hidden)
  const rows = advancesFor(state, client.id)
    .filter((t) => !['verify', 'incident'].includes(t.status))
    .map((t) => ({ ...t, transferId: t.id, debt: state.finance.privateTerms[t.id].debt }))
    .filter((t) => t.debt > 0)
  const max = rows.reduce((n, row) => n + row.debt, 0)
  const automatic = fifo(rows, value)
  const amounts = Object.fromEntries(
    rows.map(({ id }) => [
      id,
      manual
        ? integer(manual[id] || '0')
        : (automatic.find((part) => part.transferId === id)?.amount ?? 0),
    ]),
  )
  const assigned = rows.reduce((n, row) => n + amounts[row.id], 0)
  const invalid = rows.some((row) => !(amounts[row.id] >= 0) || amounts[row.id] > row.debt)
  const possible = value > 0 && value <= max
  const valid = possible && !invalid && value === assigned
  const allocations = rows
    .filter((row) => amounts[row.id] > 0)
    .map(({ id }) => ({ transferId: id, amount: amounts[id] }))

  if (client.unresolved.length)
    return (
      <p className="notice warn" role="alert">
        Rattachez les anciennes avances de ce nom à leurs fiches avant l’encaissement.
      </p>
    )
  if (!rows.length) return <p role="status">Aucune avance à rembourser sur cette fiche.</p>
  return (
    <PinAction
      context={context}
      disabled={!valid}
      label="Confirmer l’encaissement"
      submit={(pin) =>
        context.run('repayAdvance', {
          pin,
          transferId: allocations[0].transferId,
          amount: value,
          allocations,
        })
      }
      done={(result) => done(String(result.receiptId))}
    >
      <div>
        <h3>{client.name}</h3>
        <p className="meta">{client.phone}</p>
      </div>
      <dl>
        <DetailLine label="Dette du client">{gnf(client.debt)}</DetailLine>
        {client.debt !== max && <DetailLine label="Hors dossiers bloqués">{gnf(max)}</DetailLine>}
      </dl>
      <AmountField
        label="Montant reçu"
        name="amount"
        value={raw}
        change={(text) => {
          setRaw(text)
          setManual(undefined)
        }}
      />
      {raw && !possible && (
        <p role="alert">
          {value > max
            ? 'Le montant dépasse la dette remboursable.'
            : 'Saisissez un montant entier positif.'}
        </p>
      )}
      {possible && (
        <>
          <div className="pair">
            <h3>Répartition</h3>
            {rows.length > 1 && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  setManual(
                    manual
                      ? undefined
                      : Object.fromEntries(rows.map(({ id }) => [id, digits(amounts[id])])),
                  )
                }}
              >
                {manual ? 'Par ancienneté' : 'Modifier'}
              </button>
            )}
          </div>
          {rows.map((t) => (
            <section className="stacked akc-allocation" key={t.id}>
              <div>
                {t.beneficiary}
                <small className="akc-sub">
                  {t.externalRef ?? t.ref} · {dateTime(t.at)}
                </small>
              </div>
              <p className="pair">
                Avant <strong>{gnf(t.debt)}</strong>
              </p>
              {manual ? (
                <AmountField
                  label="Affecter à cette avance"
                  name={'amount-' + t.id}
                  value={manual[t.id] ?? ''}
                  optional
                  change={(text) => setManual({ ...manual, [t.id]: text })}
                />
              ) : (
                <p className="pair">
                  Affecté <strong>{gnf(amounts[t.id])}</strong>
                </p>
              )}
              {amounts[t.id] >= 0 && amounts[t.id] <= t.debt ? (
                <p className="pair">
                  Reste dû <strong>{gnf(t.debt - amounts[t.id])}</strong>
                </p>
              ) : (
                <p role="alert">Saisissez un montant compris entre zéro et la dette de cette avance.</p>
              )}
            </section>
          ))}
          {!invalid && assigned !== value && (
            <p role="alert">
              {assigned < value ? 'Reste à répartir' : 'Répartition en trop'} ·{' '}
              {gnf(Math.abs(value - assigned))}
            </p>
          )}
          {valid && (
            <p className="pair">
              Dette après encaissement <strong>{gnf(client.debt - value)}</strong>
            </p>
          )}
        </>
      )}
    </PinAction>
  )
}

export function DefaultAction({ context, transfer: t, done }: AdvanceAction) {
  const { state, hidden } = context
  const advance = state.advances.find((a) => a.transferId === t.id)
  const [amount, setAmount] = useState(() => (hidden ? '' : digits(advance?.due ?? 0)))
  const [profit, setProfit] = useState('0')
  if (!advance?.due) return <p role="status">La part de l’entreprise a déjà été couverte.</p>
  const gnf = (n: number) => money(n, 'GNF', hidden)
  const value = integer(amount)
  const contribution = integer(profit)
  const validAmount = value > 0 && value <= advance.due
  const validProfit = contribution >= 0 && contribution <= Math.min(state.finance.available, value)
  const report = !advance.unrecoverable
  return (
    <PinAction
      context={context}
      disabled={!report && (!validAmount || !validProfit)}
      label={report ? 'Signaler l’impayé' : 'Confirmer la couverture'}
      submit={(pin) =>
        report
          ? context.run('reportDefault', { transferId: t.id, pin })
          : context.run('coverAdvance', { transferId: t.id, pin, amount: value, profit: contribution })
      }
      done={() =>
        done(
          report
            ? 'Impayé signalé. La créance reste ouverte.'
            : 'Couverture enregistrée. Le client reste redevable.',
        )
      }
    >
      <div>
        <h3>{t.client}</h3>
        <p className="meta">{t.externalRef ?? t.ref}</p>
      </div>
      <dl>
        <DetailLine label="Part entreprise à couvrir">{gnf(advance.due)}</DetailLine>
        {!report && (
          <DetailLine label="Bénéfices disponibles">{gnf(state.finance.available)}</DetailLine>
        )}
      </dl>
      {report ? (
        <p className="notice warn">
          Vous restez responsable de la part entreprise. Ce signalement ne bloque pas les versements au
          bénéficiaire.
        </p>
      ) : (
        <>
          <AmountField name="amount" label="Total à couvrir" value={amount} change={setAmount} />
          {amount && !validAmount && (
            <p role="alert">
              Vérifiez le montant à couvrir. Il ne peut pas dépasser la part entreprise.
            </p>
          )}
          <AmountField
            name="profit"
            label="Dont bénéfices à utiliser"
            value={profit}
            change={setProfit}
          />
          {validAmount && !validProfit && (
            <p role="alert">
              Saisissez zéro ou une part couverte par vos bénéfices disponibles, dans la limite du total.
            </p>
          )}
          {validAmount && validProfit && (
            <dl>
              <DetailLine label="Apport personnel en espèces">{gnf(value - contribution)}</DetailLine>
              <DetailLine label="Solde à couvrir">{gnf(advance.due - value)}</DetailLine>
            </dl>
          )}
          <p className="note">
            Seul votre apport augmente la caisse physique. Un encaissement tardif vous revient à hauteur
            de votre couverture.
          </p>
        </>
      )}
    </PinAction>
  )
}

export function Reconcile({ context, transfer: t, done }: AdvanceAction) {
  const { state, hidden } = context
  const existing = state.finance.privateTerms[t.id]
  const withdrawnOnly = !!existing?.incomplete && (!t.advance || !!existing.clientId)
  const [clientId, setClientId] = useState(existing?.clientId)
  const [pick, setPick] = useState(false)
  const [rate, setRate] = useState(existing ? formatRate(existing.rate) : '')
  const [gross, setGross] = useState(existing ? digits(existing.gross) : '')
  const [repaid, setRepaid] = useState(existing ? digits(existing.repaid) : '')
  const [withdrawn, setWithdrawn] = useState('')
  const client = state.finance.clients.find((c) => c.id === clientId)
  const valid =
    (!withdrawnOnly || !!withdrawn.trim()) &&
    (!withdrawn.trim() || integer(withdrawn) >= 0) &&
    (withdrawnOnly ||
      ((!t.advance || client) &&
        rateNumber(rate) > 0 &&
        integer(gross) > 0 &&
        (!t.advance || (integer(repaid) >= 0 && integer(repaid) <= integer(gross)))))
  const reference = t.externalRef ?? t.ref
  if (t.status === 'incident')
    return <p role="alert">Attendez le règlement de l’incident avant la reprise.</p>
  return (
    <>
      <PinAction
        key={clientId ?? 'new'}
        context={context}
        disabled={!valid}
        label="Confirmer la reprise"
        submit={(pin) =>
          context.run('reconcileTransfer', {
            pin,
            transferId: t.id,
            reference,
            ...(!withdrawnOnly && {
              ...(clientId && { clientId }),
              clientRate: rateNumber(rate),
              gross: integer(gross),
              repaid: integer(t.advance ? repaid : gross),
            }),
            ...(withdrawn.trim() && { withdrawn: integer(withdrawn) }),
          })
        }
        done={() => done('Reprise enregistrée sans nouvelle entrée de caisse.')}
      >
        <dl>
          <DetailLine label="Référence d’origine">{reference}</DetailLine>
          <DetailLine label="Expéditeur du registre">{t.client}</DetailLine>
          <DetailLine label="Bénéficiaire">{t.beneficiary}</DetailLine>
          <DetailLine label="Montant du transfert">{money(t.total, 'FCFA', hidden)}</DetailLine>
          <DetailLine label="Déjà versé">{money(t.paid, 'FCFA', hidden)}</DetailLine>
          <DetailLine label="Part entreprise détenue">{money(t.held, 'GNF', hidden)}</DetailLine>
        </dl>
        {!withdrawnOnly && (
          <>
            <ClientSelection
              client={client}
              picker={() => setPick(true)}
              required={t.advance}
              clear={t.advance ? undefined : () => setClientId(undefined)}
            />
            <label>
              Taux client d’origine · GNF pour 1 FCFA
              <input
                required
                inputMode="decimal"
                autoComplete="off"
                name="clientRate"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
              />
            </label>
            <AmountField
              label={t.advance ? 'Dette d’origine' : 'Montant encaissé'}
              name="gross"
              value={gross}
              change={setGross}
            />
            {t.advance && (
              <AmountField
                label="Déjà encaissé auprès du client"
                name="repaid"
                value={repaid}
                change={setRepaid}
              />
            )}
            {t.advance && integer(repaid) > integer(gross) && (
              <p role="alert">Les encaissements dépassent la dette.</p>
            )}
          </>
        )}
        <AmountField
          label="Bénéfices déjà retirés"
          name="withdrawn"
          value={withdrawn}
          change={setWithdrawn}
          optional={!withdrawnOnly}
        />
        {!withdrawnOnly && (
          <p className="note">
            Si le montant retiré est inconnu, laissez le champ vide. Le bénéfice restera indisponible
            jusqu’à vérification.
          </p>
        )}
        <label className="check">
          <input type="checkbox" required />
          J’ai vérifié la référence et les montants sur les pièces d’origine.
        </label>
        <p className="note">
          Cette reprise ne crée aucun encaissement supplémentaire ni justificatif rétroactif.
        </p>
      </PinAction>
      {pick && (
        <ChooseClient
          context={context}
          initial={t.client}
          close={() => setPick(false)}
          select={(id) => {
            setClientId(id)
            setPick(false)
          }}
        />
      )}
    </>
  )
}
