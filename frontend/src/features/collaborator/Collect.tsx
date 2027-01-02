import { useState, type FormEvent } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import { DetailLine } from '../correspondent/TransferActions'
import {
  digits,
  formatRate,
  integer,
  rateNumber,
  receiptNames,
} from '../correspondent/transferData'
import { quote } from '../correspondent/finance'
import { ClientPicker } from './ClientDirectory'
import { Confirmation, FormTitle, ReceiptButton, WithdrawalCode } from './OperationControls'
import type { OperationProps, State } from './types'

type Currency = 'GNF' | 'FCFA'
type Offer = Pick<State, 'offerVersion' | 'clientRate' | 'settings'>
type Result = { id: string; ref: string; code?: string; receiptId?: string }

function terms({ offerVersion, clientRate, settings }: State): Offer {
  return { offerVersion, clientRate, settings }
}

function sameOffer(a: Offer, b: Offer) {
  return (
    a.offerVersion === b.offerVersion &&
    a.clientRate === b.clientRate &&
    a.settings.roundGNF === b.settings.roundGNF &&
    a.settings.roundFCFA === b.settings.roundFCFA
  )
}

// Use the same decimal rounding as the correspondent. Only the customer rate
// exists here, and only the two customer amounts leave this function.
function convert(fixed: number, currency: Currency, rate: number, settings: Offer['settings']) {
  const estimate = quote(fixed, currency, rate, rate, settings.roundGNF, settings.roundFCFA)
  return estimate && { gross: estimate.gross, total: estimate.total }
}

export function Collect(context: OperationProps) {
  const { page, state, pending, hidden } = context
  const simulate = page === 'simulate'
  const canAdjust = state.permissions.includes('rate')
  const canPick = state.permissions.includes('advance')
  const [advance, setAdvance] = useState(page === 'advance')
  const [clientId, setClientId] = useState(context.selected ?? '')
  const [name, setName] = useState('')
  const [beneficiary, setBeneficiary] = useState('')
  const [choose, setChoose] = useState(false)
  const [currency, setCurrency] = useState<Currency>('FCFA')
  const [raw, setRaw] = useState('')
  const [rate, setRate] = useState<string>()
  const [offer, setOffer] = useState(() => terms(state))
  const [checking, setChecking] = useState(false)
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result>()
  const client = canPick ? state.clients.find((c) => c.id === clientId) : undefined
  const sender = client?.name ?? name.trim()
  const fixed = integer(raw)
  const lockedRate = simulate ? state.clientRate : offer.clientRate
  const inputRate = (canAdjust ? rate : undefined) ?? (lockedRate > 0 ? formatRate(lockedRate) : '')
  const clientRate = rateNumber(inputRate)
  const adjusted = canAdjust && clientRate !== offer.clientRate
  const nextRate = adjusted ? clientRate : state.clientRate
  const estimate = convert(fixed, currency, clientRate, simulate ? state.settings : offer.settings)
  const current = convert(fixed, currency, nextRate, state.settings)
  const changed = !simulate && !sameOffer(offer, state)
  const gnf = (value: number) => money(value, 'GNF', hidden)
  const fcfa = (value: number) => money(value, 'FCFA', hidden)
  const busy = checking || pending
  const title = simulate
    ? 'Simuler un transfert'
    : advance
      ? 'Nouvelle avance'
      : 'Nouveau transfert'
  const valid =
    !simulate &&
    !hidden &&
    !!(
      estimate &&
      sender &&
      beneficiary.trim() &&
      (!clientId || client) &&
      (!advance || (client && !client.unresolved))
    )
  const problem = !(clientRate > 0)
    ? canAdjust
      ? 'Saisissez un taux client positif.'
      : 'Taux client indisponible. Contactez votre correspondant.'
    : raw && !estimate
      ? 'Vérifiez le montant. La conversion doit donner deux montants entiers positifs.'
      : ''

  async function verify(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy || !valid) return
    setError('')
    setChecking(true)
    try {
      await context.refresh()
      setReview(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de vérifier les conditions. Réessayez.')
    } finally {
      setChecking(false)
    }
  }

  function amountInput(side: Currency, label: string) {
    const other = estimate ? digits(side === 'GNF' ? estimate.gross : estimate.total) : ''
    const value = side === currency ? raw : other
    return (
      <label className="currency">
        {label}
        <input
          name={side}
          aria-label={label + ' en ' + side}
          inputMode="numeric"
          autoComplete="off"
          placeholder="0"
          maxLength={23}
          required
          readOnly={hidden}
          value={hidden && value ? '••••' : value}
          onFocus={(e) => {
            if (side !== currency) e.target.select()
          }}
          onChange={(e) => {
            setCurrency(side)
            setRaw(e.target.value)
            setError('')
          }}
          onBlur={() => {
            if (currency === side && fixed > 0) setRaw(digits(fixed))
          }}
        />
        <span>{side}</span>
      </label>
    )
  }

  function closeReview() {
    if (!pending) setReview(false)
  }

  if (result) {
    const transfer = state.transfers.find((t) => t.id === result.id)
    const available =
      !hidden &&
      transfer?.canReveal &&
      transfer.paid < transfer.total &&
      (transfer.status === 'pending' || transfer.status === 'partial')
    if (result.code && !available) setResult({ ...result, code: undefined })
    const receiptId =
      result.receiptId ??
      state.receipts.find(
        (r) => r.transferId === result.id && r.kind === (advance ? 'advance' : 'cash'),
      )?.id
    const open = () => context.navigate('detail', result.id)
    return (
      <Dialog wide title={advance ? 'Avance confirmée' : 'Transfert confirmé'} onClose={open}>
        <div>
          <p className="value">{fcfa(transfer?.total ?? estimate!.total)}</p>
          <h3>{transfer?.beneficiary ?? beneficiary}</h3>
        </div>
        <dl>
          <DetailLine label="Référence">{result.ref}</DetailLine>
          <DetailLine label={advance ? 'Dette à l’octroi' : 'Montant encaissé'}>
            {gnf(transfer?.gross ?? estimate!.gross)}
          </DetailLine>
        </dl>
        {result.code && available ? (
          <WithdrawalCode code={result.code} />
        ) : (
          <p className="note">Retrouvez les actions disponibles dans le détail du transfert.</p>
        )}
        {receiptId && (
          <ReceiptButton
            context={context}
            id={receiptId}
            label={receiptNames[advance ? 'advance' : 'cash']}
          />
        )}
        <button className="btn primary large" type="button" onClick={open}>
          Voir le transfert <ArrowRight size={16} aria-hidden />
        </button>
      </Dialog>
    )
  }

  return (
    <>
      <FormTitle context={{ ...context, pending: busy }} title={title} />
      <form className="akc-transfer acl-collect" onSubmit={verify}>
        <fieldset className="stack" disabled={busy}>
          {simulate ? (
            <p className="note">Simulation · Aucun transfert ne sera enregistré.</p>
          ) : (
            <>
              {canPick && state.permissions.includes('transfer') && (
                <div className="tabs" role="group" aria-label="Type de transfert">
                  <button
                    type="button"
                    className="facet"
                    aria-pressed={!advance}
                    onClick={() => setAdvance(false)}
                  >
                    Au comptant
                  </button>
                  <button
                    type="button"
                    className="facet"
                    aria-pressed={advance}
                    onClick={() => setAdvance(true)}
                  >
                    Avance client
                  </button>
                </div>
              )}
              <div className="duo">
                {client || advance ? (
                  <div className="stacked">
                    <span className="meta">Client</span>
                    <button
                      type="button"
                      className="btn akc-person"
                      onClick={() => setChoose(true)}
                    >
                      {client ? client.name : 'Choisir ou créer une fiche client'}
                    </button>
                    {client && <small>{client.phone}</small>}
                    {client && !advance && (
                      <button
                        type="button"
                        className="link"
                        onClick={() => {
                          setClientId('')
                          setName(client.name)
                        }}
                      >
                        Continuer sans fiche
                      </button>
                    )}
                  </div>
                ) : (
                  <label>
                    Client
                    <input
                      name="client"
                      required
                      maxLength={100}
                      autoComplete="off"
                      placeholder="Nom complet"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                )}
                <label>
                  Bénéficiaire
                  <input
                    name="beneficiary"
                    required
                    maxLength={100}
                    autoComplete="off"
                    placeholder="Nom complet"
                    value={beneficiary}
                    onChange={(e) => setBeneficiary(e.target.value)}
                  />
                </label>
              </div>
              {!client && !advance && canPick && (
                <button type="button" className="link akc-pick" onClick={() => setChoose(true)}>
                  Choisir ou créer une fiche client
                </button>
              )}
              {clientId && !client && (
                <p role="alert">Fiche indisponible. Choisissez un autre client.</p>
              )}
              {advance &&
                client &&
                (client.unresolved ? (
                  <p role="alert" className="notice warn">
                    Demandez à {state.ownerName} de vérifier les anciennes avances de ce client.
                  </p>
                ) : (
                  <p className="pair">
                    Dette existante <strong>{gnf(client.debt)}</strong>
                  </p>
                ))}
            </>
          )}
          <div className="stacked">
            {amountInput('GNF', advance ? 'Nouvelle dette' : 'Montant à remettre')}
            <p className="meta">
              {raw ? 'Montant fixé en ' + currency : 'Saisissez les GNF ou les FCFA.'}
            </p>
            {amountInput('FCFA', 'À payer au bénéficiaire')}
          </div>
          <div className="duo">
            <label>
              Taux client · GNF pour 1 FCFA
              <input
                name="clientRate"
                inputMode="decimal"
                autoComplete="off"
                required
                maxLength={19}
                readOnly={!canAdjust}
                value={inputRate}
                onChange={(e) => setRate(e.target.value)}
              />
            </label>
            {!canAdjust ? (
              <p className="meta">
                <LockKeyhole size={14} aria-hidden /> Taux fixé par {state.ownerName}.
              </p>
            ) : (
              !simulate && <p className="meta">Ce taux s’applique uniquement à cette opération.</p>
            )}
          </div>
          {problem && <p role="alert">{problem}</p>}
          {hidden && <p role="status">Affichez les montants pour continuer.</p>}
          {advance && (
            <p className="note">
              L’avance crée une dette. Aucun montant n’est encaissé aujourd’hui.
            </p>
          )}
          {estimate && (
            <p className="pair" aria-live="polite">
              {simulate ? 'Simulation' : advance ? 'Nouvelle dette' : 'À encaisser'}
              <strong>
                {gnf(estimate.gross)} → {fcfa(estimate.total)}
              </strong>
            </p>
          )}
          {changed && (
            <p className="notice warn">
              Conditions actualisées. Relisez les montants à la vérification.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {!simulate && (
            <div className="formfoot">
              <button className="btn primary large" type="submit" disabled={!valid || busy}>
                {checking
                  ? 'Vérification…'
                  : advance
                    ? 'Vérifier l’avance'
                    : 'Vérifier le transfert'}
                <ArrowRight size={16} aria-hidden />
              </button>
            </div>
          )}
        </fieldset>
      </form>
      {choose && canPick && !simulate && (
        <ClientPicker
          context={context}
          initial={client ? '' : name}
          close={() => setChoose(false)}
          select={(id) => {
            setClientId(id)
            setChoose(false)
          }}
        />
      )}
      {review && changed && (
        <Dialog wide title="Les conditions ont changé" onClose={closeReview}>
          <p>
            Le montant fixé en {currency} est conservé. Vérifiez le taux et les montants actualisés.
          </p>
          <dl>
            <DetailLine label={'Avant · ' + formatRate(clientRate)}>
              {estimate ? gnf(estimate.gross) + ' → ' + fcfa(estimate.total) : 'Indisponible'}
            </DetailLine>
            <DetailLine label={'Maintenant · ' + formatRate(nextRate)}>
              {current ? gnf(current.gross) + ' → ' + fcfa(current.total) : 'Indisponible'}
            </DetailLine>
          </dl>
          <button
            className="btn primary large"
            type="button"
            disabled={!current || hidden}
            onClick={() => {
              setOffer(terms(state))
              if (!adjusted) setRate(undefined)
            }}
          >
            Accepter les conditions
          </button>
        </Dialog>
      )}
      {review && !changed && (
        <Dialog
          wide
          title={advance ? 'Vérifier l’avance' : 'Vérifier le transfert'}
          onClose={closeReview}
          onBack={closeReview}
          closeDisabled={pending}
          backDisabled={pending}
        >
          {!valid || !estimate ? (
            <p role="alert">Revenez à la saisie et vérifiez les données.</p>
          ) : (
            <Confirmation
              context={context}
              action="collectTransfer"
              label={advance ? 'Confirmer l’avance' : 'Confirmer le transfert'}
              payload={{
                client: sender,
                ...(client && { clientId: client.id }),
                beneficiary: beneficiary.trim(),
                amount: fixed,
                currency,
                advance,
                clientRate,
              }}
              done={(r) =>
                setResult({
                  id: String(r.id),
                  ref: String(r.ref),
                  code: typeof r.code === 'string' ? r.code : undefined,
                  receiptId: typeof r.receiptId === 'string' ? r.receiptId : undefined,
                })
              }
            >
              <dl>
                <DetailLine label="Client">{sender}</DetailLine>
                {client && <DetailLine label="Téléphone">{client.phone}</DetailLine>}
                <DetailLine label="Bénéficiaire">{beneficiary.trim()}</DetailLine>
                <DetailLine label="Taux client">
                  {formatRate(clientRate)} GNF pour 1 FCFA
                </DetailLine>
                {advance && client && (
                  <DetailLine label="Dette existante">{gnf(client.debt)}</DetailLine>
                )}
                <DetailLine label={advance ? 'Nouvelle dette' : 'À encaisser'}>
                  {gnf(estimate.gross)}
                </DetailLine>
                {advance && client && (
                  <DetailLine label="Dette après avance">
                    {gnf(client.debt + estimate.gross)}
                  </DetailLine>
                )}
                <DetailLine label="À payer au bénéficiaire">{fcfa(estimate.total)}</DetailLine>
              </dl>
              {advance && <p className="note">Aucun encaissement lors de cette avance.</p>}
            </Confirmation>
          )}
        </Dialog>
      )}
    </>
  )
}
