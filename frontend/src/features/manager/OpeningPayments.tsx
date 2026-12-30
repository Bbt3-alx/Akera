import { Plus, Trash2 } from 'lucide-react'
import { money } from './Dialog'
import type { OpeningProps } from './types'
import { ZeroDefaultAmount } from './ZeroDefaultAmount'

type Previous = {
  key: string
  reference: string
  amount: string
  at: string
  actor: string
  proof: string
}
type Row = Record<
  | 'key'
  | 'paid'
  | 'held'
  | 'proof'
  | 'total'
  | 'externalRef'
  | 'beneficiary'
  | 'correspondentId'
  | 'client'
  | 'at'
  | 'rate'
  | 'reason'
  | 'amount',
  string
> & {
  installments?: Previous[]
}
type Collection = 'transfers' | 'advances' | 'paymentIncidents' | 'paymentRefunds'
const labels = {
  transfers: 'transfert',
  advances: 'avance',
  paymentIncidents: 'trop-versé',
  paymentRefunds: 'remboursement',
}

function Rows({ value, onChange, members, kind }: OpeningProps & { kind: Collection }) {
  const entries = (value[kind] ?? []) as Row[]
  const today = new Date().toISOString().slice(0, 10)
  const add = () =>
    onChange({ [kind]: [...entries, { key: crypto.randomUUID(), at: today, paid: '0', held: '0' }] })
  const remove = (i: number) => onChange({ [kind]: entries.filter((_, index) => i !== index) })
  const refs = [...((value.transfers ?? []) as Row[]), ...((value.advances ?? []) as Row[])]
  const original = kind === 'transfers' || kind === 'advances'
  const name = labels[kind]
  const partners = members.filter((m) => m.role === 'correspondent')
  return (
    <div className="stack">
      <h3>
        {
          {
            transfers: 'Transferts au comptant',
            advances: 'Avances en cours',
            paymentIncidents: 'Trop-versés',
            paymentRefunds: 'Remboursements approuvés',
          }[kind]
        }
      </h3>
      {original && !partners.length && (
        <p className="note">Ajoutez un correspondant à l’étape Équipe pour rattacher une opération.</p>
      )}
      {entries.map((row, i) => {
        const modify = (values: Partial<Row>) =>
          onChange({ [kind]: entries.map((r, j) => (i === j ? { ...r, ...values } : r)) })
        const update = (key: string, next: string) => modify({ [key]: next })
        const previous = row.installments ?? []
        const history = (installments: Previous[]) =>
          modify({
            installments,
            paid: String(installments.reduce((n, x) => n + Number(x.amount), 0)),
            proof: '',
          })
        const input = (
          key: Exclude<keyof Row, 'installments' | 'paid' | 'held'>,
          label: string,
          type = 'text',
          min = 1,
        ) => (
          <label>
            {label}
            <input
              type={type}
              required={key !== 'proof'}
              min={type === 'number' ? min : undefined}
              max={type === 'date' ? today : undefined}
              step={key === 'rate' ? 'any' : undefined}
              maxLength={key === 'externalRef' ? 80 : 100}
              value={row[key] ?? ''}
              onChange={(e) => update(key, e.target.value)}
            />
          </label>
        )
        const left = Number(row.total) - Number(row.paid)
        return (
          <fieldset className="stack" key={row.key}>
            <legend>
              {name.charAt(0).toUpperCase() + name.slice(1)} {i + 1}
            </legend>
            {original ? (
              <>
                <div className="duo">
                  {input('externalRef', 'Référence externe')}
                  {input('at', 'Date du transfert', 'date')}
                </div>
                <label>
                  Correspondant
                  <select
                    required
                    value={row.correspondentId ?? ''}
                    onChange={(e) => update('correspondentId', e.target.value)}
                  >
                    <option value="">Sélectionner</option>
                    {partners.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="duo">
                  {input('client', 'Expéditeur')}
                  {input('beneficiary', 'Bénéficiaire')}
                </div>
                <div className="duo">
                  {input('total', 'Montant initial en FCFA', 'number')}
                  <label>
                    Déjà versé en FCFA
                    <ZeroDefaultAmount
                      value={row.paid ?? '0'}
                      readOnly={previous.length > 0}
                      onValue={(amount) => update('paid', amount)}
                    />
                  </label>
                </div>
                {row.total && (
                  <p className="pair">
                    Reste à payer <strong>{money(left)}</strong>
                  </p>
                )}
                {input('rate', 'Taux d’origine en GNF pour 1 FCFA', 'number', 0.000001)}
                {kind === 'advances' && (
                  <>
                    <label>
                      Part entreprise déjà encaissée en GNF
                      <ZeroDefaultAmount
                        value={row.held ?? '0'}
                        onValue={(amount) => update('held', amount)}
                      />
                    </label>
                    <p className="note">
                      Cette part est déjà comprise dans l’avoir déclaré chez le correspondant.
                    </p>
                  </>
                )}
                {previous.map((item, index) => {
                  const change = (key: keyof Previous, value: string) =>
                    history(previous.map((p, j) => (j === index ? { ...p, [key]: value } : p)))
                  return (
                    <fieldset className="stack" key={item.key}>
                      <legend>Versement passé {index + 1}</legend>
                      <div className="duo">
                        <label>
                          Référence du versement
                          <input
                            required
                            value={item.reference}
                            maxLength={80}
                            onChange={(e) => change('reference', e.target.value)}
                          />
                        </label>
                        <label>
                          Date du versement
                          <input
                            type="date"
                            required
                            value={item.at}
                            min={row.at}
                            max={today}
                            onChange={(e) => change('at', e.target.value)}
                          />
                        </label>
                      </div>
                      <div className="duo">
                        <label>
                          Payeur d’origine
                          <input
                            required
                            maxLength={100}
                            value={item.actor}
                            onChange={(e) => change('actor', e.target.value)}
                          />
                        </label>
                        <label>
                          Somme en FCFA
                          <input
                            required
                            min={1}
                            type="number"
                            value={item.amount}
                            onChange={(e) => change('amount', e.target.value)}
                          />
                        </label>
                      </div>
                      <label>
                        Justificatif du versement · facultatif
                        <input
                          maxLength={180}
                          value={item.proof}
                          onChange={(e) => change('proof', e.target.value)}
                        />
                      </label>
                      {!item.proof.trim() && (
                        <p className="notice warn">Le versement sera à vérifier après l’ouverture.</p>
                      )}
                      <button
                        className="btn quiet"
                        type="button"
                        onClick={() => history(previous.filter((_, j) => index !== j))}
                      >
                        <Trash2 size={16} />
                        Retirer ce versement
                      </button>
                    </fieldset>
                  )
                })}
                {Number(row.paid) > 0 && !previous.length && (
                  <>
                    {input('proof', 'Références des versements passés')}
                    {!row.proof?.trim() && (
                      <p className="notice warn">
                        À vérifier. Les retraits de ce dossier resteront bloqués jusqu’au contrôle du
                        justificatif original ou de deux preuves concordantes.
                      </p>
                    )}
                  </>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    history([
                      ...previous,
                      {
                        key: crypto.randomUUID(),
                        reference: '',
                        actor: '',
                        at: today,
                        amount: !previous.length && Number(row.paid) > 0 ? row.paid : '',
                        proof: previous.length ? '' : row.proof || '',
                      },
                    ])
                  }
                >
                  <Plus size={16} />
                  Ajouter un versement passé
                </button>
              </>
            ) : (
              <>
                <label>
                  Référence du transfert repris
                  <select
                    required
                    value={row.externalRef ?? ''}
                    onChange={(e) => update('externalRef', e.target.value)}
                  >
                    <option value="">Sélectionner</option>
                    {refs
                      .filter((r) => r.externalRef)
                      .map((r) => (
                        <option key={r.key} value={r.externalRef}>
                          {r.externalRef} · {r.beneficiary}
                        </option>
                      ))}
                  </select>
                </label>
                {kind === 'paymentIncidents' ? (
                  <>
                    {input('total', 'Montant réel dû en FCFA', 'number')}
                    {input('reason', 'Motif')}
                  </>
                ) : (
                  <>
                    {input('amount', 'Part entreprise à restituer en GNF', 'number')}
                    {input('at', 'Date d’approbation', 'date')}
                  </>
                )}
              </>
            )}
            <button className="btn quiet" type="button" onClick={() => remove(i)}>
              <Trash2 size={16} />
              Retirer cette ligne
            </button>
          </fieldset>
        )
      })}
      <button
        className="btn"
        type="button"
        onClick={add}
        disabled={original ? !partners.length : !refs.length}
      >
        <Plus size={16} />
        Ajouter {kind === 'advances' ? 'une' : 'un'} {name}
      </button>
    </div>
  )
}

export default function OpeningPayments(props: OpeningProps) {
  if (props.step === 5) return <Rows {...props} kind="advances" />
  if (props.step === 6) return <Rows {...props} kind="transfers" />
  if (props.step === 7)
    return (
      <>
        <Rows {...props} kind="paymentIncidents" />
        <Rows {...props} kind="paymentRefunds" />
      </>
    )
  return null
}
