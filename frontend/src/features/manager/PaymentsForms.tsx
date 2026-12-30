import { useState, type FormEvent } from 'react'
import { Banknote, Check, Clipboard, MessageCircle, MessageSquareText } from 'lucide-react'
import { money } from './Dialog'
import type { ManagerProps } from './types'
import type { DecisionKind, Transfer } from './paymentTypes'

type FormProps = ManagerProps & { t: Transfer; done: (ref?: string) => void }

function Pin() {
  return (
    <label>
      PIN de transaction
      <input
        name="pin"
        type="password"
        autoComplete="off"
        inputMode="numeric"
        maxLength={6}
        pattern="[0-9]{6}"
        required
        title="Saisissez les six chiffres du PIN"
      />
    </label>
  )
}

function DocumentFields({ required }: { required: boolean }) {
  return (
    <div className="duo">
      <label>
        Type de pièce
        <input name="documentType" required={required} maxLength={60} />
      </label>
      <label>
        Numéro de pièce
        <input name="documentNumber" required={required} maxLength={80} autoComplete="off" />
      </label>
    </div>
  )
}

type Values = Record<string, string>
function values(event: FormEvent<HTMLFormElement>) {
  event.preventDefault()
  return Object.fromEntries(new FormData(event.currentTarget)) as Values
}

function useCommand({ run, t, done }: FormProps) {
  const [error, setError] = useState('')
  const send = async (action: string, data: object) => {
    setError('')
    try {
      const result = await run(action, { transferId: t.id, ...data })
      done(action === 'payTransfer' ? String(result.ref) : undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de confirmer. Vérifiez les données.')
    }
  }
  return {
    send,
    problem: error && (
      <p className="notice warn" role="alert">
        {error}
      </p>
    ),
  }
}

export function ShareCode({ t }: { t: Transfer }) {
  const [feedback, setFeedback] = useState('')
  const message = encodeURIComponent(
    'Votre nouveau code de retrait Akera est ' +
      t.code +
      '. Présentez-le avec votre pièce d’identité à chaque retrait.',
  )
  async function copy() {
    try {
      await navigator.clipboard.writeText(t.code!)
      setFeedback('Code copié.')
    } catch {
      setFeedback('Sélectionnez et copiez le code affiché ci-dessus.')
    }
  }
  return (
    <>
      <p className="value selectable">{t.code}</p>
      <p className="note">
        Vérifiez le destinataire avant d’envoyer le message. L’ancienne référence ne permet aucun retrait.
      </p>
      <div className="row">
        <button className="btn primary" onClick={copy}>
          <Clipboard size={16} />
          Copier
        </button>
        <a className="btn" target="_blank" rel="noreferrer" href={'https://wa.me/?text=' + message}>
          <MessageCircle size={16} />
          WhatsApp
        </a>
        <a className="btn" href={'sms:?body=' + message}>
          <MessageSquareText size={16} />
          SMS
        </a>
      </div>
      {feedback && <p role="status">{feedback}</p>}
    </>
  )
}

export function PaymentForm(props: FormProps & { code: string }) {
  const { t, state, hidden, pending, code } = props
  const { send, problem } = useCommand(props)
  const [value, setValue] = useState(hidden ? '' : String(t.total - t.paid))
  const [revision] = useState(state.revision)
  const [review, setReview] = useState<Values>()
  const left = t.total - t.paid
  const cash = state.cash.main
  const chosen = Number(value)
  const partial = chosen > 0 && chosen < left
  const identity = t.initial >= state.settings.threshold
  const fcfa = (n: number) => money(n, 'FCFA', hidden)

  if (revision !== state.revision)
    return (
      <p className="notice warn" role="alert">
        Les données ont changé. Revenez au dossier pour vérifier le bénéficiaire, les versements et le
        solde avant de recommencer.
      </p>
    )
  if (review)
    return (
      <form
        key="confirm"
        className="stack"
        onSubmit={(event) => {
          const { pin } = values(event)
          void send('payTransfer', {
            pin,
            code,
            identityChecked: true,
            documentType: review.documentType,
            documentNumber: review.documentNumber,
            amount: chosen,
            agreement: !!review.agreement,
          })
        }}
      >
        <p className="value">{fcfa(chosen)}</p>
        <h3>{t.beneficiary}</h3>
        <dl>
          <div className="line">
            <dt>Référence</dt>
            <dd>{t.ref}</dd>
          </div>
          <div className="line">
            <dt>Caisse principale après versement</dt>
            <dd>{fcfa(cash - chosen)}</dd>
          </div>
          <div className="line">
            <dt>Reste à payer</dt>
            <dd>{fcfa(left - chosen)}</dd>
          </div>
          <div className="line">
            <dt>Identité vérifiée</dt>
            <dd>{identity ? review.documentType + ' · ' + review.documentNumber : 'Oui'}</dd>
          </div>
        </dl>
        <Pin />
        {problem}
        <button className="btn primary large" disabled={pending}>
          <Banknote size={16} />
          {pending ? 'Confirmation…' : 'Confirmer le versement'}
        </button>
        <button
          type="button"
          className="btn quiet"
          disabled={pending}
          onClick={() => setReview(undefined)}
        >
          Modifier le versement
        </button>
      </form>
    )

  return (
    <form key="prepare" className="stack" onSubmit={(event) => setReview(values(event))}>
      <h3>{t.beneficiary}</h3>
      <dl>
        <div className="line">
          <dt>Montant initial</dt>
          <dd>{fcfa(t.initial)}</dd>
        </div>
        <div className="line">
          <dt>Reste à payer</dt>
          <dd>{fcfa(left)}</dd>
        </div>
        <div className="line">
          <dt>Caisse principale disponible</dt>
          <dd>{fcfa(cash)}</dd>
        </div>
      </dl>
      {cash < left && (
        <p className="notice warn">
          {cash > 0
            ? 'Proposez une tranche avec l’accord du bénéficiaire ou attendez un approvisionnement.'
            : 'Aucun fonds disponible. Approvisionnez la caisse principale avant de payer.'}
        </p>
      )}
      <label>
        Montant à verser en FCFA
        <input
          type="number"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          required
          min={1}
          max={Math.min(left, cash)}
          step={1}
          inputMode="numeric"
        />
      </label>
      {chosen > 0 && chosen <= left && (
        <p className="pair">
          Reste après versement <strong>{fcfa(left - chosen)}</strong>
        </p>
      )}
      {partial && (
        <label className="check">
          <input name="agreement" type="checkbox" required />
          Le bénéficiaire accepte ce versement partiel.
        </label>
      )}
      {identity && <DocumentFields required />}
      <label className="check">
        <input name="identityChecked" type="checkbox" required />
        J’ai vérifié la pièce et l’identité du bénéficiaire pour ce versement.
      </label>
      <button
        className="btn primary large"
        disabled={!cash || chosen > cash || chosen > left || chosen <= 0}
      >
        Vérifier avant de verser
      </button>
    </form>
  )
}

export function VerifyForm(props: FormProps) {
  const { t, hidden, pending } = props
  const installment = t.installments?.find((row) => !row.proof && !row.verified)
  const [original, setOriginal] = useState(true)
  const { send, problem } = useCommand(props)
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        const v = values(event)
        const proofs = [1, 2]
          .slice(0, original ? 1 : 2)
          .map((i) => ({ original, reference: v['ref' + i], amount: Number(v['amount' + i]) }))
        void send('verifyTransfer', { proofs, pin: v.pin, reference: installment?.reference })
      }}
    >
      <h3>
        {t.beneficiary} · {t.externalRef}
      </h3>
      {installment ? (
        <p>
          Versement à justifier · {installment.reference}
          <br />
          {installment.actor} ·{' '}
          {new Date(installment.at).toLocaleDateString('fr-FR', { timeZone: 'UTC' })} ·{' '}
          <strong>{money(installment.amount, 'FCFA', hidden)}</strong>
        </p>
      ) : (
        <p>
          Cumul déclaré avant reprise <strong>{money(t.previous, 'FCFA', hidden)}</strong>
        </p>
      )}
      <label>
        Pièces contrôlées
        <select
          value={original ? 'original' : 'proofs'}
          onChange={(e) => setOriginal(e.target.value === 'original')}
        >
          <option value="original">Justificatif original</option>
          <option value="proofs">Deux preuves concordantes</option>
        </select>
      </label>
      {[1, 2].slice(0, original ? 1 : 2).map((i) => (
        <div key={i} className="duo">
          <label>
            Référence {original ? '' : i}
            <input name={'ref' + i} required maxLength={180} />
          </label>
          <label>
            Versement en FCFA
            <input name={'amount' + i} type="number" min={0} required inputMode="numeric" />
          </label>
        </div>
      ))}
      <label className="check">
        <input type="checkbox" required />
        Je confirme que les pièces correspondent au versement de ce dossier.
      </label>
      <p className="note">Cette vérification ne débite aucune caisse.</p>
      <Pin />
      {problem}
      <button className="btn primary" disabled={pending}>
        Valider les justificatifs
      </button>
    </form>
  )
}

const labels: Record<DecisionKind, string> = {
  name: 'Corriger une faute dans le nom',
  replace: 'Remplacer le bénéficiaire',
  amount: 'Corriger le montant',
  cancel: 'Annuler le solde',
  hold: 'Suspendre le paiement',
}

export function ChangeForm(props: FormProps) {
  const { t, pending, hidden } = props
  const { send, problem } = useCommand(props)
  const [kind, setKind] = useState<DecisionKind>(t.request?.kind ?? 'name')
  const [total, setTotal] = useState(String(t.total))
  const [approval, setApproval] = useState(t.request?.kind !== 'hold')
  const [direct, setDirect] = useState(false)
  const [revision] = useState(props.state.revision)
  const review = t.request
  const corrected = review?.total ?? Number(total)
  const identity = review && kind === 'name' && approval && t.paid > 0
  const cancelled = kind === 'cancel' || (kind === 'hold' && review && approval)
  const fcfa = (value: number) => money(value, 'FCFA', hidden)
  const label = review
    ? !approval
      ? 'Lever la suspension'
      : cancelled
        ? 'Confirmer l’annulation'
        : 'Approuver la correction'
    : direct && cancelled
      ? 'Confirmer l’annulation'
      : kind === 'hold'
        ? 'Suspendre le paiement'
        : 'Enregistrer et suspendre'
  if (revision !== props.state.revision)
    return (
      <p className="notice warn" role="alert">
        Le dossier a changé. Revenez au détail pour relire la demande avant de décider.
      </p>
    )
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        const v = values(event)
        if (review || (direct && cancelled)) {
          void send('decideChange', {
            ...v,
            approve: review ? approval : true,
            samePerson: !!v.samePerson,
            kind: cancelled ? 'cancel' : kind,
          })
        } else void send('requestChange', { ...v, kind, total: corrected })
      }}
    >
      <h3>{t.beneficiary}</h3>
      {review ? (
        <>
          <p>{labels[kind]}</p>
          <p className="note">
            {review.actor} · {new Date(review.at).toLocaleString('fr-FR')}
            <br />
            {review.reason}
          </p>
          {review.beneficiary && (
            <p>
              Nouveau nom proposé <strong>{review.beneficiary}</strong>
            </p>
          )}
          <label>
            Décision
            <select
              value={approval ? 'approve' : 'refuse'}
              onChange={(event) => setApproval(event.target.value === 'approve')}
            >
              <option value="approve">{kind === 'hold' ? 'Annuler le solde' : 'Approuver'}</option>
              <option value="refuse">
                {kind === 'hold' ? 'Réactiver le paiement' : 'Refuser et réactiver le paiement'}
              </option>
            </select>
          </label>
        </>
      ) : (
        <>
          <label>
            Opération
            <select value={kind} onChange={(event) => setKind(event.target.value as DecisionKind)}>
              {Object.entries(labels)
                .filter(([value]) => value !== 'replace' || !t.paid)
                .map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
          {(kind === 'name' || kind === 'replace') && (
            <label>
              Nouveau nom
              <input name="beneficiary" required maxLength={100} />
            </label>
          )}
          {kind === 'amount' && (
            <label>
              Nouveau total en FCFA
              <input
                type="number"
                required
                value={total}
                min={1}
                onChange={(e) => setTotal(e.target.value)}
              />
            </label>
          )}
          {kind === 'cancel' && (
            <label className="check">
              <input type="checkbox" checked={direct} onChange={(e) => setDirect(e.target.checked)} />
              Annuler directement après vérification
            </label>
          )}
        </>
      )}
      {kind === 'amount' && (
        <>
          <p className="pair">
            Total actuel <strong>{fcfa(t.total)}</strong>
          </p>
          <p className="pair">
            Déjà versé <strong>{fcfa(t.paid)}</strong>
          </p>
          {corrected < t.paid ? (
            <p className="notice warn">
              Trop-versé de {fcfa(t.paid - corrected)}. L’approbation ouvrira un incident.
            </p>
          ) : (
            <p className="pair">
              Reste recalculé <strong>{fcfa(corrected - t.paid)}</strong>
            </p>
          )}
        </>
      )}
      {kind === 'replace' && (
        <p className="notice warn">L’approbation désactivera le code actuel et créera un nouveau code.</p>
      )}
      {identity && (
        <>
          <p className="notice">
            Saisissez les références d’une pièce déjà contrôlée ou indiquez un justificatif d’origine.
          </p>
          <DocumentFields required={false} />
          <label>
            Référence du justificatif d’origine
            <input name="originalProof" maxLength={180} />
          </label>
          <label className="check">
            <input type="checkbox" name="samePerson" required />
            J’ai vérifié qu’il s’agit de la même personne.
          </label>
        </>
      )}
      {cancelled && approval && (
        <p className="notice warn">
          Seul le solde de {fcfa(t.total - t.paid)} sera annulé. Les versements déjà effectués et leurs
          reçus seront conservés.
        </p>
      )}
      {!review && !(cancelled && direct) && (
        <p className="note">
          Le paiement sera suspendu dès l’enregistrement, jusqu’à la décision du gestionnaire.
        </p>
      )}
      <label>
        Motif de {review ? 'la décision' : 'la demande'}
        <input name="reason" required maxLength={300} />
      </label>
      <Pin />
      {problem}
      <button className="btn primary large" disabled={pending}>
        <Check size={16} />
        {label}
      </button>
    </form>
  )
}

export function IncidentForm(props: FormProps) {
  const { state, t, hidden, pending } = props
  const { send, problem } = useCommand(props)
  const incident = state.incidents.find((x) => x.transferId === t.id)!
  return (
    <form className="stack" onSubmit={(event) => void send('resolveOverpayment', values(event))}>
      <h3>{incident.ref}</h3>
      <dl>
        {[
          ['Trop-versé', incident.amount],
          ['Récupéré', incident.recovered],
          ['Perte justifiée', incident.loss],
          ['Reste à justifier', incident.remaining],
        ].map(([label, value]) => (
          <div className="line" key={label}>
            <dt>{label}</dt>
            <dd>{money(Number(value), 'FCFA', hidden)}</dd>
          </div>
        ))}
      </dl>
      <label>
        Décision
        <select name="kind">
          <option value="recovery">Espèces récupérées en caisse principale</option>
          <option value="loss">Constater une perte</option>
        </select>
      </label>
      <label>
        Montant en FCFA
        <input
          type="number"
          name="amount"
          required
          min={1}
          max={incident.remaining}
          inputMode="numeric"
        />
      </label>
      <label>
        Justification
        <input name="reason" required maxLength={300} />
      </label>
      <Pin />
      {problem}
      <button className="btn primary" disabled={pending}>
        Confirmer la régularisation
      </button>
    </form>
  )
}
