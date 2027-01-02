import { useRef, useState, type FormEvent } from 'react'
import { ChevronRight, FileText, Plus } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import { PinField } from '../manager/TransactionPin'
import { quote as transferQuote } from '../correspondent/finance'
import { formatRate, integer } from '../correspondent/transferData'
import type { MobileOperation, MobileProps } from './types'
import './mobileMoney.css'

const providers = { orange: 'Orange Money', wave: 'Wave' }
const kinds = { deposit: 'Dépôt', withdrawal: 'Retrait' }
const statuses = { pending: 'En attente', confirmed: 'Confirmé', rejected: 'Refusé' }
const tones = { pending: 'wait', confirmed: 'ok', rejected: 'stop' }
const dates = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Africa/Bamako',
})
const date = (at: string) => dates.format(new Date(at))
const source = (row: MobileOperation) =>
  row.source === 'counter' ? 'Guichet' : row.correspondentName || 'À distance'
const digits = (phone: string) => phone.replace(/[\s()-]/g, '')
const field = (data: FormData, name: string) => String(data.get(name) ?? '').trim()

type Draft = Pick<
  MobileOperation,
  'kind' | 'provider' | 'amount' | 'phone' | 'operatorRef' | 'client' | 'gross'
>
type Action = 'requestMobile' | 'postMobile' | 'confirmMobile' | 'rejectMobile'
const success = {
  requestMobile: 'Demande envoyée à l’entreprise.',
  postMobile: 'Opération enregistrée au guichet.',
  confirmMobile: 'Dépôt confirmé. Le justificatif est disponible.',
  rejectMobile: 'Demande refusée. Le correspondant doit rembourser le client.',
}

function Status({ status }: Pick<MobileOperation, 'status'>) {
  return <span className={'badge ' + tones[status]}>{statuses[status]}</span>
}

function Summary({ item, hidden }: { item: Draft | MobileOperation; hidden: boolean }) {
  const row = 'id' in item ? item : undefined
  return (
    <dl className="mm-summary">
      <div>
        <dt>Opération</dt>
        <dd>
          {kinds[item.kind]} · {providers[item.provider]}
        </dd>
      </div>
      <div>
        <dt>Numéro</dt>
        <dd>{item.phone}</dd>
      </div>
      {item.client && (
        <div>
          <dt>Client</dt>
          <dd>{item.client}</dd>
        </div>
      )}
      <div>
        <dt>Montant</dt>
        <dd>{money(item.amount, 'FCFA', hidden)}</dd>
      </div>
      {item.gross !== undefined && (
        <div>
          <dt>{row ? 'Encaissé' : 'À encaisser'}</dt>
          <dd>{money(item.gross, 'GNF', hidden)}</dd>
        </div>
      )}
      {row?.transferRef && (
        <div>
          <dt>Transfert</dt>
          <dd>{row.transferRef}</dd>
        </div>
      )}
      {row && (
        <>
          <div>
            <dt>Origine</dt>
            <dd>{source(row)}</dd>
          </div>
          <div>
            <dt>Référence Akera</dt>
            <dd>{row.ref}</dd>
          </div>
          <div>
            <dt>{row.source === 'counter' ? 'Enregistrement' : 'Demande'}</dt>
            <dd>{date(row.at)}</dd>
          </div>
          <div>
            <dt>Statut</dt>
            <dd>
              <Status status={row.status} />
            </dd>
          </div>
          {row.confirmedAt && row.source === 'request' && (
            <div>
              <dt>Confirmation</dt>
              <dd>{date(row.confirmedAt)}</dd>
            </div>
          )}
          {row.rejectedAt && (
            <div>
              <dt>Refus</dt>
              <dd>{date(row.rejectedAt)}</dd>
            </div>
          )}
          {row.reason && (
            <div>
              <dt>Motif</dt>
              <dd>{row.reason}</dd>
            </div>
          )}
        </>
      )}
      {item.operatorRef && (
        <div>
          <dt>Référence opérateur</dt>
          <dd>{item.operatorRef}</dd>
        </div>
      )}
    </dl>
  )
}

function Reference({ value }: { value?: string }) {
  return (
    <label>
      Référence opérateur
      <input
        required
        autoComplete="off"
        name="operatorRef"
        defaultValue={value}
        minLength={3}
        maxLength={80}
        placeholder="Référence de l’opération effectuée"
      />
    </label>
  )
}

function validateRef(ref: string) {
  return /^[A-Za-z0-9][A-Za-z0-9 ./_-]{2,79}$/.test(ref) && ref.replace(/\s/g, '').length >= 3
}

const invalidRef =
  'Saisissez une référence de 3 à 80 caractères avec des lettres, des chiffres ou les séparateurs . - _ / et espace.'

function OperationDialog({
  row,
  creating,
  role,
  quote,
  cash,
  hidden,
  pending,
  run,
  proof,
  close,
}: Pick<MobileProps, 'pending' | 'hidden' | 'run' | 'proof' | 'role' | 'quote' | 'cash'> & {
  row?: MobileOperation
  creating: boolean
  close: (notice?: string) => void
}) {
  const manager = role === 'manager'
  const [raw, setRaw] = useState('')
  const [offer, setOffer] = useState<MobileProps['quote']>()
  const estimate =
    quote &&
    !manager &&
    transferQuote(
      integer(raw),
      'FCFA',
      quote.clientRate,
      role === 'partner' ? (quote.expectedRate ?? 0) : quote.clientRate,
      quote.roundGNF,
    )
  const [draft, setDraft] = useState<Draft>()
  const [action, setAction] = useState<Action>()
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const lock = useRef(false)
  const busy = pending || sending
  const review = action && (creating || row?.status === 'pending')
  const current = row ?? draft
  const debit = creating ? draft?.kind === 'withdrawal' : row?.status === 'pending'
  const insufficient = !!(
    manager &&
    debit &&
    current &&
    cash !== undefined &&
    cash < current.amount
  )
  const cashMessage = insufficient && cash !== undefined && (
    <p role="alert">
      Solde insuffisant dans la caisse principale. Disponible · {money(cash, 'FCFA', hidden)}
    </p>
  )
  const changed =
    action === 'requestMobile' &&
    (!offer ||
      !estimate ||
      offer.clientRate !== quote?.clientRate ||
      offer.expectedRate !== quote?.expectedRate ||
      offer.roundGNF !== quote?.roundGNF ||
      offer.offerVersion !== quote?.offerVersion)
  const submitLabels = {
    requestMobile: 'Envoyer la demande',
    postMobile: draft?.kind === 'withdrawal' ? 'Enregistrer le retrait' : 'Enregistrer le dépôt',
    confirmMobile: 'Confirmer le dépôt',
    rejectMobile: 'Confirmer le refus',
  }
  const title = review
    ? 'Vérifier l’opération'
    : creating
      ? manager
        ? 'Opération au guichet'
        : 'Demander un dépôt'
      : 'Détail de l’opération'

  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || hidden) return
    const data = new FormData(event.currentTarget)
    const provider = field(data, 'provider')
    const phone = digits(field(data, 'phone'))
    const amount = integer(raw)
    const client = field(data, 'client')
    const kind = manager && field(data, 'kind') === 'withdrawal' ? 'withdrawal' : 'deposit'
    if (provider !== 'orange' && provider !== 'wave') return setError('Choisissez un opérateur.')
    if (!/^\+?[0-9]{8,15}$/.test(phone)) return setError('Le numéro doit contenir 8 à 15 chiffres.')
    if (!Number.isSafeInteger(amount) || amount <= 0)
      return setError('Le montant en FCFA doit être un entier positif.')
    if (manager) {
      const operatorRef = field(data, 'operatorRef')
      if (!validateRef(operatorRef)) return setError(invalidRef)
      setDraft({ provider, phone, amount, kind, operatorRef })
    } else {
      if (!client) return setError('Indiquez le nom du client.')
      if (!estimate) return setError('Vérifiez le montant et le taux de votre établissement.')
      setDraft({ provider, phone, amount, kind, client, gross: estimate.gross })
      setOffer(quote)
    }
    setError('')
    setAction(manager ? 'postMobile' : 'requestMobile')
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!action || !review || lock.current || busy || hidden || changed) return
    if (insufficient && action !== 'rejectMobile') return
    const input = event.currentTarget.querySelector<HTMLInputElement>('input[name="pin"]')!
    const pin = input.value
    input.value = ''
    const data = new FormData(event.currentTarget)
    if (!/^\d{6}$/.test(pin)) return setError('Saisissez votre PIN à 6 chiffres.')
    let payload: Record<string, unknown>
    if (creating && manager && draft && action === 'postMobile') {
      payload = { ...draft }
    } else if (creating && draft && action === 'requestMobile' && offer && estimate) {
      const { provider, phone, amount, client } = draft
      if (estimate.loss && !data.has('acceptLoss'))
        return setError('Acceptez la couverture de la perte.')
      payload = {
        provider,
        phone,
        amount,
        client,
        clientRate: offer.clientRate,
        ...(role === 'partner'
          ? {
              expectedRate: offer.expectedRate,
              coverage: estimate.loss,
              acceptLoss: !!estimate.loss,
            }
          : { offerVersion: offer.offerVersion }),
      }
    } else if (manager && row?.status === 'pending') {
      if (action === 'rejectMobile') {
        const reason = field(data, 'reason')
        if (!reason) return setError('Indiquez le motif du refus.')
        payload = { id: row.id, reason }
      } else {
        const operatorRef = field(data, 'operatorRef')
        if (!validateRef(operatorRef)) return setError(invalidRef)
        payload = { id: row.id, operatorRef }
      }
    } else return
    lock.current = true
    setSending(true)
    setError('')
    try {
      await run(action, { ...payload, pin })
      close(success[action])
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Opération non confirmée. Vérifiez votre connexion.',
      )
      input.focus()
    } finally {
      lock.current = false
      setSending(false)
    }
  }

  return (
    <Dialog
      title={title}
      closeDisabled={busy}
      onClose={() => {
        if (!busy) close()
      }}
      onBack={
        review
          ? () => {
              setAction(undefined)
              setError('')
            }
          : undefined
      }
      backDisabled={busy}
    >
      {hidden && creating ? (
        <p className="note">Affichez les soldes pour poursuivre.</p>
      ) : creating && !review ? (
        <form
          className="stack mm-form"
          key="draft"
          onSubmit={prepare}
          onChange={() => setError('')}
        >
          <p className="note">
            {manager
              ? 'Enregistrez une opération déjà effectuée chez l’opérateur pour un client de passage.'
              : 'Encaissez les GNF du client avant de transmettre la demande à l’entreprise.'}
          </p>
          {!manager && (
            <label>
              Nom du client
              <input
                name="client"
                required
                autoComplete="off"
                maxLength={100}
                defaultValue={draft?.client}
              />
            </label>
          )}
          {manager && (
            <label>
              Type d’opération
              <select name="kind" defaultValue={draft?.kind}>
                <option value="deposit">Dépôt</option>
                <option value="withdrawal">Retrait</option>
              </select>
            </label>
          )}
          <label>
            Opérateur
            <select required name="provider" defaultValue={draft?.provider ?? ''}>
              <option value="" disabled>
                Choisir un opérateur
              </option>
              <option value="orange">Orange Money</option>
              <option value="wave">Wave</option>
            </select>
          </label>
          <label>
            Numéro de téléphone
            <input
              type="tel"
              name="phone"
              autoComplete="off"
              required
              maxLength={32}
              defaultValue={draft?.phone}
            />
          </label>
          <label>
            Montant (FCFA)
            <input
              inputMode="numeric"
              name="amount"
              autoComplete="off"
              required
              maxLength={24}
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
          </label>
          {!manager && quote && (
            <p className="note" aria-live="polite">
              Taux client · {formatRate(quote.clientRate)} GNF/FCFA
              {estimate && (
                <strong className="mm-gross">À encaisser · {money(estimate.gross, 'GNF')}</strong>
              )}
            </p>
          )}
          {manager && <Reference value={draft?.operatorRef} />}
          {error && (
            <p role="alert" className="notice warn">
              {error}
            </p>
          )}
          <button type="submit" className="btn primary large" disabled={busy}>
            Vérifier l’opération
          </button>
        </form>
      ) : current ? (
        <>
          <Summary item={current} hidden={hidden} />
          {row?.status === 'rejected' && row.source === 'request' && (
            <p className="note">
              {row.refunded
                ? 'Restitution confirmée sur le transfert associé.'
                : 'Vérifiez la restitution sur le transfert associé avant tout remboursement.'}
            </p>
          )}
          {hidden ? (
            <p className="note">Affichez les soldes pour poursuivre.</p>
          ) : changed ? (
            <p role="alert">
              Les conditions ont changé. Revenez à la saisie pour vérifier les nouveaux montants.
            </p>
          ) : review && insufficient && action !== 'rejectMobile' ? (
            cashMessage
          ) : review && action ? (
            <form
              key={action}
              className="stack mm-form"
              onSubmit={confirm}
              onChange={() => setError('')}
            >
              {action === 'requestMobile' && offer && estimate && (
                <>
                  <p className="note">Taux client · {formatRate(offer.clientRate)} GNF/FCFA</p>
                  {estimate.loss > 0 && (
                    <label className="mm-accept">
                      <input type="checkbox" name="acceptLoss" required />
                      J’accepte de couvrir la perte de {money(estimate.loss, 'GNF')} sur mes fonds.
                    </label>
                  )}
                </>
              )}
              {(action === 'postMobile' || action === 'confirmMobile') && (
                <p>
                  {debit ? 'Sortie de caisse principale' : 'Entrée en caisse principale'} ·{' '}
                  {money(current.amount)}
                </p>
              )}
              {action === 'confirmMobile' && (
                <>
                  <p className="note">
                    Vérifiez le montant et le numéro sur le reçu de l’opérateur avant de confirmer.
                  </p>
                  <Reference />
                </>
              )}
              {action === 'rejectMobile' && (
                <>
                  <p className="note">
                    Ce refus annule le transfert. Le correspondant devra rembourser le client.
                  </p>
                  <label>
                    Motif transmis au demandeur
                    <input name="reason" required maxLength={300} autoComplete="off" />
                  </label>
                </>
              )}
              <PinField name="pin" label="PIN de transaction" busy={busy} />
              {error && (
                <p role="alert" className="notice warn">
                  {error}
                </p>
              )}
              <button type="submit" className="btn primary large" disabled={busy}>
                {busy ? 'Vérification…' : submitLabels[action]}
              </button>
            </form>
          ) : row?.status === 'confirmed' ? (
            <button
              className="btn primary large"
              type="button"
              disabled={busy}
              onClick={() => proof(row.id)}
            >
              <FileText size={16} aria-hidden /> Aperçu du justificatif
            </button>
          ) : row?.status === 'pending' && manager ? (
            <div className="stack">
              {cashMessage || (
                <p className="note">
                  Effectuez le dépôt hors d’Akera, puis saisissez la référence fournie par{' '}
                  {providers[row.provider]}.
                </p>
              )}
              <div className="group">
                <button
                  type="button"
                  className="btn primary large"
                  disabled={busy || insufficient}
                  onClick={() => setAction('confirmMobile')}
                >
                  Dépôt effectué
                </button>
                <button
                  type="button"
                  className="btn large"
                  disabled={busy}
                  onClick={() => setAction('rejectMobile')}
                >
                  Refuser
                </button>
              </div>
            </div>
          ) : (
            row?.status === 'pending' && (
              <p className="note">
                Le justificatif sera disponible après confirmation par l’entreprise.
              </p>
            )
          )}
        </>
      ) : (
        <p className="note">Cette opération n’est plus disponible.</p>
      )}
    </Dialog>
  )
}

export default function MobileMoney({
  role,
  data,
  hidden,
  pending,
  run,
  proof,
  quote,
  cash,
  initialSelection,
  onDismissSelection,
}: MobileProps) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [selected, setSelected] = useState(
    () => data.operations.find((row) => row.id === initialSelection)?.id,
  )
  const [notice, setNotice] = useState('')
  const [limit, setLimit] = useState(25)
  const manager = role === 'manager'
  const term = digits(query).toLowerCase()
  const rows = data.operations.filter(
    (row) =>
      (!status || row.status === status) &&
      (!term ||
        [
          row.phone,
          row.ref,
          row.transferRef,
          row.operatorRef,
          row.correspondentName,
          row.client,
          providers[row.provider],
        ].some((value) => value && digits(value).toLowerCase().includes(term))),
  )
  const open = (id: string) => {
    setNotice('')
    setSelected(id)
  }
  return (
    <section className="mm-page">
      <div className="titlebar">
        <h1>Mobile Money</h1>
        <button
          className="btn primary large"
          type="button"
          disabled={hidden || pending}
          onClick={() => open('new')}
        >
          <Plus size={16} aria-hidden />
          {manager ? 'Opération au guichet' : 'Demander un dépôt'}
        </button>
      </div>
      <p className="note">
        {manager
          ? 'Effectuez les opérations chez l’opérateur, puis enregistrez leur référence dans Akera.'
          : 'L’entreprise réalise le dépôt hors d’Akera et vous transmet le justificatif après confirmation.'}
      </p>
      {hidden && (
        <p className="note">
          Affichez les soldes pour enregistrer une opération ou consulter un justificatif.
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      <div className="mm-filters">
        <label>
          Recherche
          <input
            type="search"
            placeholder="Numéro, référence ou opérateur"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setLimit(25)
            }}
          />
        </label>
        <label>
          Statut
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value)
              setLimit(25)
            }}
          >
            <option value="">Tous les statuts</option>
            {Object.entries(statuses).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="empty note">
          {data.operations.length
            ? 'Aucune opération ne correspond à ces filtres.'
            : 'Aucune opération Mobile Money.'}
        </p>
      ) : (
        <div className="mm-list">
          <div className="mm-line mm-head tiny muted" aria-hidden="true">
            <span>Opération</span>
            <span>Numéro</span>
            <span>Référence Akera</span>
            <span>Montant</span>
            <span>Statut</span>
          </div>
          {rows.slice(0, limit).map((row) => (
            <button type="button" key={row.id} className="mm-line" onClick={() => open(row.id)}>
              <span>
                {kinds[row.kind]}
                <small>{providers[row.provider]}</small>
              </span>
              <span>
                {row.phone}
                <small>{source(row)}</small>
              </span>
              <span>
                {row.ref}
                <small>{date(row.at)}</small>
              </span>
              <span>{money(row.amount, 'FCFA', hidden)}</span>
              <Status status={row.status} />
              <ChevronRight size={16} aria-hidden />
            </button>
          ))}
          {rows.length > limit && (
            <button className="btn quiet" type="button" onClick={() => setLimit(limit + 25)}>
              Afficher plus
            </button>
          )}
        </div>
      )}
      {selected && (
        <OperationDialog
          key={selected}
          role={role}
          quote={quote}
          cash={cash}
          pending={pending}
          hidden={hidden}
          run={run}
          proof={(id) => {
            setSelected(undefined)
            proof(id)
          }}
          creating={selected === 'new'}
          row={data.operations.find((row) => row.id === selected)}
          close={(message) => {
            setSelected(undefined)
            if (selected === initialSelection) onDismissSelection?.()
            if (message) {
              setNotice(message)
              setQuery('')
              setStatus('')
              setLimit(25)
            }
          }}
        />
      )}
    </section>
  )
}
