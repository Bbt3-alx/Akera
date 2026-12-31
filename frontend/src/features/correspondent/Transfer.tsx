import { useState, type FormEvent } from 'react'
import { ArrowRight, X } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import { ClientSelection, ChooseClient } from './ClientFields'
import { DetailLine, PinAction, ReceiptLink, ShareCode } from './TransferActions'
import { digits, formatRate, integer, isPayable, rateNumber, receiptNames } from './transferData'
import { quote } from './finance'
import type { Props } from './types'

type Currency = 'GNF' | 'FCFA'
type Offer = Pick<Props['state'], 'revision' | 'settings'>
type Result = { id: string; ref: string; code?: string; receiptId?: string }

const sameOffer = (a: Offer, b: Offer) =>
  a.revision === b.revision &&
  a.settings.rate === b.settings.rate &&
  a.settings.roundFCFA === b.settings.roundFCFA &&
  a.settings.roundGNF === b.settings.roundGNF

export default function Transfer(props: Props) {
  const { state, go, goBack, hidden, run, pending, refresh } = props
  const [clientId, setClientId] = useState(props.selected ?? '')
  const [name, setName] = useState('')
  const [beneficiary, setBeneficiary] = useState('')
  const [advance, setAdvance] = useState(false)
  const [choose, setChoose] = useState(false)
  const [currency, setCurrency] = useState<Currency>('FCFA')
  const [value, setValue] = useState('')
  const [rate, setRate] = useState(() => (state.clientRate ? formatRate(state.clientRate) : ''))
  const [offer, setOffer] = useState<Offer>({ revision: state.revision, settings: state.settings })
  const [review, setReview] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState<Result>()
  const [acceptedLoss, setAcceptedLoss] = useState(false)
  const client = state.finance.clients.find((row) => row.id === clientId)
  const sender = client?.name ?? name.trim()
  const fixed = integer(value)
  const clientRate = rateNumber(rate)
  const gnf = (v: number) => money(v, 'GNF', hidden)
  const fcfa = (v: number) => money(v, 'FCFA', hidden)
  const calculate = ({ settings }: Offer) =>
    quote(fixed, currency, clientRate, settings.rate, settings.roundGNF, settings.roundFCFA)
  const current = calculate(state)
  const estimate = calculate(offer)
  const preview = estimate ?? current
  const changed = !sameOffer(offer, state)
  const unavailable = !(state.settings.rate > 0)
  const problem = unavailable
    ? 'Taux entreprise indisponible. Actualisez les conditions avant de continuer.'
    : !(clientRate > 0)
      ? 'Saisissez un taux client positif.'
      : value && !preview
        ? 'Vérifiez le montant. La conversion doit donner deux montants entiers positifs.'
        : ''
  const busy = checking || pending
  const valid = Boolean(
    preview &&
    !problem &&
    sender &&
    beneficiary.trim() &&
    (!clientId || client) &&
    (!advance || (client && !client.unresolved.length)),
  )

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || !valid || confirmed) return
    setError('')
    setAcceptedLoss(false)
    setChecking(true)
    try {
      await refresh()
      setReview(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de vérifier les conditions. Réessayez.')
    } finally {
      setChecking(false)
    }
  }

  function amountInput(side: Currency, label: string) {
    const calculated = preview ? digits(side === 'GNF' ? preview.gross : preview.total) : ''
    return (
      <label className="currency">
        {label}
        <input
          name={side}
          type="text"
          required
          inputMode="numeric"
          autoComplete="off"
          aria-label={label + ' en ' + side}
          placeholder="0"
          maxLength={23}
          value={side === currency ? value : hidden && calculated ? '••••' : calculated}
          onFocus={(e) => {
            if (side !== currency) e.target.select()
          }}
          onChange={(e) => {
            setCurrency(side)
            setValue(e.target.value)
            setError('')
          }}
          onBlur={() => {
            if (side === currency && fixed > 0) setValue(digits(fixed))
          }}
        />
        <span>{side}</span>
      </label>
    )
  }

  function closeReview() {
    if (!pending) {
      setReview(false)
      setAcceptedLoss(false)
    }
  }

  if (confirmed) {
    const t = state.transfers.find((row) => row.id === confirmed.id)
    if (confirmed.code && t && (!t.canReveal || !isPayable(t))) {
      setConfirmed({ ...confirmed, code: undefined })
    }
    const receipt = state.finance.receipts.find(
      (r) => r.transferId === confirmed.id && (r.kind === 'cash' || r.kind === 'advance'),
    )
    const receiptId = confirmed.receiptId ?? receipt?.id
    const open = () => go('transactions', confirmed.id)
    return (
      <Dialog wide title={advance ? 'Avance confirmée' : 'Transfert confirmé'} onClose={open}>
        <div>
          <p className="value">{fcfa(t?.total ?? estimate!.total)}</p>
          <h3>{t?.beneficiary ?? beneficiary}</h3>
        </div>
        <dl>
          <DetailLine label="Référence">{confirmed.ref}</DetailLine>
          <DetailLine label={advance ? 'Dette à l’octroi' : 'Montant encaissé'}>
            {gnf(estimate!.gross)}
          </DetailLine>
        </dl>
        {confirmed.code && t && t.canReveal && isPayable(t) && !hidden ? (
          <ShareCode code={confirmed.code} />
        ) : (
          <p className="note">
            Retrouvez le statut et les actions disponibles dans le détail du transfert.
          </p>
        )}
        {receiptId && (
          <ReceiptLink
            context={props}
            reference={receiptId}
            label={receiptNames[advance ? 'advance' : 'cash']}
          />
        )}
        <button className="btn primary large" onClick={open}>
          Voir le transfert <ArrowRight size={16} />
        </button>
      </Dialog>
    )
  }

  return (
    <>
      <div className="titlebar">
        <h1>Nouveau transfert</h1>
        <button className="icon" aria-label="Quitter la saisie" onClick={goBack} disabled={busy}>
          <X size={19} />
        </button>
      </div>
      <form className="akc-transfer" onSubmit={verify}>
        <fieldset className="stack" disabled={busy}>
          <div className="duo">
            {client || advance ? (
              <ClientSelection
                client={client}
                picker={() => setChoose(true)}
                required={advance}
                clear={
                  advance
                    ? undefined
                    : () => {
                        setClientId('')
                        setName('')
                      }
                }
              />
            ) : (
              <label>
                Client
                <input
                  required
                  name="client"
                  value={name}
                  maxLength={100}
                  autoComplete="off"
                  placeholder="Nom complet"
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
            )}
            <label>
              Bénéficiaire
              <input
                required
                name="beneficiary"
                value={beneficiary}
                maxLength={100}
                autoComplete="off"
                placeholder="Nom complet"
                onChange={(event) => setBeneficiary(event.target.value)}
              />
            </label>
          </div>
          {clientId && !client && (
            <div className="stacked">
              <p role="alert">Cette fiche est indisponible. Choisissez un autre client.</p>
              {!advance && (
                <button type="button" className="link" onClick={() => setClientId('')}>
                  Continuer sans fiche
                </button>
              )}
            </div>
          )}
          {!advance && !client && (
            <button type="button" className="link akc-pick" onClick={() => setChoose(true)}>
              Choisir ou créer une fiche client
            </button>
          )}
          <div className="tabs" role="group" aria-label="Type de transfert">
            <button
              className="facet"
              type="button"
              aria-pressed={!advance}
              onClick={() => setAdvance(false)}
            >
              Au comptant
            </button>
            <button
              className="facet"
              type="button"
              aria-pressed={advance}
              onClick={() => setAdvance(true)}
            >
              Avance client
            </button>
          </div>
          {advance &&
            client &&
            (client.unresolved.length ? (
              <p className="notice warn" role="alert">
                Dette à vérifier. Rattachez les avances {client.unresolved.join(', ')} à la bonne fiche
                avant de continuer.
              </p>
            ) : (
              <p className="pair">
                Dette existante <strong>{gnf(client.debt)}</strong>
              </p>
            ))}
          <div className="stacked">
            {amountInput('GNF', advance ? 'Dette initiale' : 'Montant encaissé')}
            <p className="meta">
              {value ? 'Montant fixé en ' + currency : 'Saisissez les GNF ou les FCFA.'}
            </p>
            {amountInput('FCFA', 'À payer au bénéficiaire')}
          </div>
          <div className="duo">
            <label>
              Taux client privé · GNF pour 1 FCFA
              <input
                name="clientRate"
                required
                value={rate}
                inputMode="decimal"
                autoComplete="off"
                maxLength={19}
                onChange={(e) => setRate(e.target.value)}
              />
            </label>
            <div className="meta">
              Taux entreprise ·{' '}
              {offer.settings.rate > 0 ? formatRate(offer.settings.rate) + ' GNF' : 'indisponible'}
              <br />
              Votre tarif reste privé.
            </div>
          </div>
          {problem && <p role="alert">{problem}</p>}
          {unavailable && (
            <button
              type="button"
              className="btn"
              onClick={async () => {
                try {
                  const next = await refresh()
                  setOffer(next)
                  setError('')
                } catch {
                  setError('Actualisation impossible. Réessayez.')
                }
              }}
            >
              Actualiser les conditions
            </button>
          )}
          {estimate && !problem && (
            <dl aria-live="polite">
              <DetailLine label={advance ? 'Créance de l’entreprise' : 'Part de l’entreprise'}>
                {gnf(estimate.share)}
              </DetailLine>
              <DetailLine label={estimate.loss ? 'Perte à couvrir' : 'Marge potentielle'}>
                <span className={estimate.loss ? 'red' : ''}>
                  {gnf(estimate.loss || estimate.margin)}
                </span>
              </DetailLine>
            </dl>
          )}
          {advance && (
            <p className="note">
              Aucun encaissement à l’octroi. Vous restez redevable de la part entreprise.
            </p>
          )}
          {changed && !unavailable && (
            <p className="notice warn">
              Les conditions ont été actualisées. Relisez les montants à la vérification.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="formfoot">
            <button className="btn primary large" disabled={!valid || busy}>
              {checking ? 'Vérification…' : 'Vérifier le transfert'} <ArrowRight size={16} />
            </button>
          </div>
        </fieldset>
      </form>
      {choose && (
        <ChooseClient
          context={props}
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
            Vérifiez l’offre actualisée. Votre taux client et le montant fixé en {currency} sont
            conservés.
          </p>
          <dl>
            <DetailLine label={'Avant · ' + formatRate(offer.settings.rate)}>
              {estimate ? gnf(estimate.share) : 'Indisponible'}
            </DetailLine>
            <DetailLine label={'Maintenant · ' + formatRate(state.settings.rate)}>
              {current ? gnf(current.share) : 'Indisponible'}
            </DetailLine>
            {current && (
              <>
                {estimate && (
                  <DetailLine label="Écart de la part entreprise">
                    {gnf(current.share - estimate.share)}
                  </DetailLine>
                )}
                <DetailLine label={advance ? 'Nouvelle dette' : 'À encaisser'}>
                  {gnf(current.gross)}
                </DetailLine>
                <DetailLine label="Bénéficiaire">{fcfa(current.total)}</DetailLine>
                <DetailLine label={current.loss ? 'Perte à couvrir' : 'Marge potentielle'}>
                  {gnf(current.loss || current.margin)}
                </DetailLine>
              </>
            )}
          </dl>
          <button
            className="btn primary large"
            disabled={!current}
            onClick={() => {
              setOffer({ revision: state.revision, settings: state.settings })
              setAcceptedLoss(false)
            }}
          >
            Accepter les conditions
          </button>
          <button className="btn quiet" onClick={closeReview}>
            Revenir à la saisie
          </button>
        </Dialog>
      )}
      {review && !changed && estimate && (
        <Dialog wide title="Vérifier le transfert" onClose={closeReview} closeDisabled={pending}>
          <div>
            <p className="meta">À payer à {beneficiary}</p>
            <p className="value">{fcfa(estimate.total)}</p>
          </div>
          <dl>
            <DetailLine label="Client">
              {sender}
              {client ? ' · ' + client.phone : ''}
            </DetailLine>
            {advance && client && <DetailLine label="Dette existante">{gnf(client.debt)}</DetailLine>}
            <DetailLine label={advance ? 'Nouvelle avance' : 'GNF encaissés'}>
              {gnf(estimate.gross)}
            </DetailLine>
            {advance && client && (
              <DetailLine label="Dette après l’avance">{gnf(client.debt + estimate.gross)}</DetailLine>
            )}
            <DetailLine label="Taux client / entreprise">
              {formatRate(clientRate)} / {formatRate(offer.settings.rate)}
            </DetailLine>
            <DetailLine label="Part entreprise">{gnf(estimate.share)}</DetailLine>
            <DetailLine label={estimate.loss ? 'Perte personnelle' : 'Marge potentielle'}>
              {gnf(estimate.loss || estimate.margin)}
            </DetailLine>
          </dl>
          <p className="note">
            {advance ? 'Aucun GNF encaissé auprès du client. ' : ''}Aucun FCFA débité ni réservé à cette
            étape.
          </p>
          <PinAction
            context={props}
            label={advance ? 'Confirmer l’avance' : 'Confirmer la collecte'}
            disabled={!valid || (!!estimate.loss && !acceptedLoss)}
            submit={(pin) =>
              run('collectTransfer', {
                pin,
                client: sender,
                ...(client && { clientId: client.id }),
                beneficiary: beneficiary.trim(),
                amount: fixed,
                currency,
                advance,
                clientRate,
                expectedRate: offer.settings.rate,
                coverage: estimate.loss,
                acceptLoss: !!estimate.loss && acceptedLoss,
              })
            }
            done={(result) => setConfirmed(result as Result)}
          >
            {!!estimate.loss && (
              <label className="check">
                <input
                  type="checkbox"
                  required
                  checked={acceptedLoss}
                  onChange={(event) => setAcceptedLoss(event.target.checked)}
                />
                Je couvre maintenant la perte de {gnf(estimate.loss)} avec mes fonds personnels.
              </label>
            )}
          </PinAction>
          <button type="button" className="btn quiet" disabled={pending} onClick={closeReview}>
            Modifier la saisie
          </button>
        </Dialog>
      )}
    </>
  )
}
