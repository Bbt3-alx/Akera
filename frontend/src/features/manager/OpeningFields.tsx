import { Plus, Trash2 } from 'lucide-react'
import type { ManagerMember, Rules } from './types'
import { money } from './Dialog'
import { ZeroDefaultAmount } from './ZeroDefaultAmount'

type Invitation = ManagerMember & { cash?: number }
export type OpeningData = Record<string, unknown> & {
  name: string
  contact: string
  address: string
  baseCurrency: 'FCFA' | 'GNF'
  mode: 'resume' | 'new'
  cash: number
  cost: number
  estimated: boolean
  members: Invitation[]
  settings: Rules
}

export function RuleFields({ value, onChange }: { value: Rules; onChange: (value: Rules) => void }) {
  function multiple(name: 'roundGNF' | 'roundFCFA', label: string) {
    return (
      <label>
        {label}
        <input
          type="number"
          inputMode="numeric"
          min={1}
          required
          value={value[name] || ''}
          onChange={(e) => onChange({ ...value, [name]: Number(e.target.value) })}
        />
      </label>
    )
  }
  return (
    <div className="stack">
      <div className="duo">
        <label>
          Taux pour 5 000 FCFA en GNF
          <input
            type="number"
            inputMode="decimal"
            min="0.0001"
            step="any"
            required
            value={value.rate ? Number((value.rate * 5000).toFixed(6)) : ''}
            onChange={(e) => onChange({ ...value, rate: Number(e.target.value) / 5000 })}
          />
        </label>
        <label>
          Seuil des références de pièce en FCFA
          <ZeroDefaultAmount
            value={value.threshold}
            onValue={(amount) => onChange({ ...value, threshold: Number(amount) })}
          />
        </label>
      </div>
      <div className="duo">
        {multiple('roundGNF', 'Multiple en GNF · arrondi supérieur')}
        {multiple('roundFCFA', 'Multiple en FCFA · arrondi inférieur')}
      </div>
      <p className="note">
        Le payeur vérifie l’identité à chaque passage. À partir du seuil, il relève le type et le numéro
        de pièce. Un seuil de zéro les exige dès le premier franc.
      </p>
    </div>
  )
}

export function MemberFields({
  data,
  update,
  step,
}: {
  data: OpeningData
  update: (p: Partial<OpeningData>) => void
  step: number
}) {
  const edit = (id: string, p: Partial<Invitation>) =>
    update({ members: data.members.map((m) => (m.id === id ? { ...m, ...p } : m)) })
  const add = (role: Invitation['role']) =>
    update({
      members: [
        ...data.members,
        {
          id: crypto.randomUUID(),
          email: '',
          role,
          name: '',
          status: 'invited',
          permissions: [],
          gnf: 0,
          cash: 0,
        },
      ],
    })
  const relevant = data.members.filter(
    (m) =>
      step === 3 ||
      (step === 4 ? m.role === 'employee' && m.permissions.includes('pay') : m.role === 'correspondent'),
  )
  return (
    <>
      {relevant.map((m) =>
        step === 3 ? (
          <fieldset className="stack open-person" key={m.id}>
            <div className="pair">
              <h3>{m.role === 'employee' ? 'Employé' : 'Correspondant'}</h3>
              <button
                type="button"
                className="icon"
                aria-label={'Retirer ' + (m.name || 'ce membre')}
                onClick={() => update({ members: data.members.filter((x) => x.id !== m.id) })}
              >
                <Trash2 size={16} />
              </button>
            </div>
            <div className="duo">
              <label>
                Nom
                <input required value={m.name} onChange={(e) => edit(m.id, { name: e.target.value })} />
              </label>
              <label>
                Adresse e-mail
                <input
                  required
                  type="email"
                  value={m.email}
                  onChange={(e) => edit(m.id, { email: e.target.value })}
                />
              </label>
            </div>
            {m.role === 'employee' ? (
              <div className="row">
                {Object.entries({
                  pay: 'Payer',
                  collect: 'Récupérer les FCFA',
                  exchange: 'Conclure un change',
                }).map(([key, label]) => (
                  <label className="check" key={key}>
                    <input
                      type="checkbox"
                      checked={m.permissions.includes(key)}
                      onChange={(e) =>
                        edit(m.id, {
                          permissions: e.target.checked
                            ? [...m.permissions, key]
                            : m.permissions.filter((p) => p !== key),
                          ...(key === 'pay' && !e.target.checked ? { cash: 0 } : {}),
                        })
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            ) : (
              <label>
                Taux individuel pour 5 000 FCFA en GNF · facultatif
                <input
                  type="number"
                  min="0.0001"
                  step="any"
                  placeholder="Taux général"
                  value={m.rate ? Number((m.rate * 5000).toFixed(6)) : ''}
                  onChange={(e) =>
                    edit(m.id, { rate: e.target.value ? Number(e.target.value) / 5000 : undefined })
                  }
                />
              </label>
            )}
          </fieldset>
        ) : (
          <label key={m.id}>
            {m.name} · {step === 4 ? 'Caisse individuelle en FCFA' : 'Avoir en GNF'}
            <ZeroDefaultAmount
              value={step === 4 ? m.cash ?? 0 : m.gnf}
              onValue={(amount) => edit(m.id, { [step === 4 ? 'cash' : 'gnf']: Number(amount) })}
            />
          </label>
        ),
      )}
      {step === 3 && (
        <div className="row">
          {(['correspondent', 'employee'] as const).map((role) => (
            <button key={role} type="button" className="btn" onClick={() => add(role)}>
              <Plus size={16} />
              {role === 'employee' ? 'Ajouter un employé' : 'Ajouter un correspondant'}
            </button>
          ))}
        </div>
      )}
    </>
  )
}

export function OpeningSummary({ data, edit }: { data: OpeningData; edit: (step: number) => void }) {
  const resume = data.mode === 'resume'
  const rows = (key: string): Record<string, unknown>[] =>
    resume && Array.isArray(data[key]) ? data[key] : []
  const sum = (key: string, field: string, minus?: string) =>
    rows(key).reduce((n, t) => n + Number(t[field] || 0) - (minus ? Number(t[minus] || 0) : 0), 0)
  const all = [...rows('transfers'), ...rows('advances')]
  const stopped = new Set(
    [...rows('paymentRefunds'), ...rows('paymentIncidents')].map((t) => t.externalRef),
  )
  const remaining = (t: Record<string, unknown>) => Math.max(0, Number(t.total) - Number(t.paid))
  const missing = all.filter(
    (t) =>
      Number(t.paid) > 0 &&
      (Array.isArray(t.installments) && t.installments.length
        ? t.installments.some((row) => !row.proof?.trim())
        : !String(t.proof || '').trim()),
  )
  const payable = all.filter((t) => !stopped.has(t.externalRef) && !missing.includes(t))
  const line = (label: string, value: string, step: number) => (
    <button type="button" className="line open-line" onClick={() => edit(step)}>
      <span>{label}</span>
      <strong>{value}</strong>
    </button>
  )
  return (
    <div>
      {line('Entreprise', data.name + ' · ' + data.baseCurrency, 2)}
      {line('Invitations en attente', String(data.members.length), 3)}
      {line('Taux pour 5 000 FCFA', money(data.settings.rate * 5000, 'GNF'), 3)}
      {line('Caisse principale', money(resume ? data.cash : 0), resume ? 4 : 2)}
      {resume && (
        <>
          {line('Caisses individuelles', money(data.members.reduce((n, m) => n + (m.cash || 0), 0)), 4)}
          {line('En transit · indisponible', money(sum('transits', 'amount')), 4)}
          {line(
            'Coût moyen' + (data.estimated ? ' estimé' : ''),
            data.cost.toLocaleString('fr-FR', { maximumFractionDigits: 8 }) + ' GNF / FCFA',
            4,
          )}
          {line(
            'Chez les correspondants',
            money(
              data.members.reduce((n, m) => n + m.gnf, 0),
              'GNF',
            ),
            5,
          )}
          {line('Avances reprises', String(rows('advances').length), 5)}
          {line(
            'Reste payable aux bénéficiaires',
            money(payable.reduce((n, t) => n + remaining(t), 0)),
            6,
          )}
          {missing.length > 0 &&
            line('À vérifier avant paiement', money(missing.reduce((n, t) => n + remaining(t), 0)), 6)}
          {line('GNF à livrer aux acheteurs', money(sum('exchanges', 'gnf', 'delivered'), 'GNF'), 7)}
          {line('Dont ordres en cours', money(sum('orders', 'amount', 'sent'), 'GNF'), 7)}
          {line('FCFA à recevoir', money(sum('exchanges', 'fcfa', 'received')), 7)}
          {line('Remboursements prévus', money(sum('paymentRefunds', 'amount'), 'GNF'), 7)}
          {line('Incidents de versement', String(rows('paymentIncidents').length), 7)}
          {missing.length > 0 && (
            <p className="notice warn">
              {missing.length} dossier(s) à vérifier. Seul le paiement de ces dossiers sera bloqué.
            </p>
          )}
        </>
      )}
    </div>
  )
}
