import { Plus, Trash2 } from 'lucide-react'
import type { OpeningProps } from './types'

type Row = { id: string } & Record<string, string>
type Choice = { id: string; name: string }
type Entry = [key: string, label: string, kind?: 'amount' | 'date' | Choice[], optional?: boolean]

export default function OpeningTreasury({ step, value, members, onChange }: OpeningProps) {
  const list = (key: string) => (value[key] ?? []) as Row[]
  const staff = members.filter((m) => m.role === 'employee')
  const partners = members.filter((m) => m.role === 'correspondent')
  const buyers = list('buyers').map((b) => ({ id: b.id, name: b.name || 'Acheteur sans nom' }))
  const exchanges = list('exchanges').map((e) => ({ id: e.id, name: e.ref || 'Accord sans référence' }))
  const common: Entry[] = [
    ['ref', 'Référence du registre'],
    ['at', 'Date d’origine', 'date'],
  ]
  function section(key: string, title: string, entries: Entry[], description: string) {
    const rows = list(key)
    const save = (next: Row[]) => onChange({ [key]: next })
    return (
      <section className="stack">
        <h3>{title}</h3>
        <p className="note">{description}</p>
        {rows.map((row, i) => (
          <div key={row.id} className="stack">
            <div className="pair">
              <strong>
                {title} · {i + 1}
              </strong>
              <button
                type="button"
                className="icon"
                aria-label={'Retirer ' + title + ' ' + (i + 1)}
                onClick={() => save(rows.filter((r) => r.id !== row.id))}
              >
                <Trash2 size={16} />
              </button>
            </div>
            {entries.map(([name, label, kind, optional]) => {
              const set = (v: string) =>
                save(rows.map((r) => (r.id === row.id ? { ...r, [name]: v } : r)))
              return (
                <label key={name}>
                  {label}
                  {optional ? ' (facultatif)' : ''}
                  {Array.isArray(kind) ? (
                    <select
                      value={row[name] || ''}
                      required={!optional}
                      onChange={(e) => set(e.target.value)}
                    >
                      <option value="">Choisir</option>
                      {kind.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required={!optional}
                      type={kind === 'date' ? 'date' : 'text'}
                      inputMode={kind === 'amount' ? 'numeric' : undefined}
                      pattern={kind === 'amount' ? '[0-9]+' : undefined}
                      maxLength={name === 'ref' ? 80 : 180}
                      value={row[name] || ''}
                      onChange={(e) => set(e.target.value)}
                    />
                  )}
                </label>
              )
            })}
          </div>
        ))}
        <div>
          <button
            className="btn"
            type="button"
            onClick={() => save([...rows, { id: crypto.randomUUID() }])}
          >
            <Plus size={16} />
            Ajouter · {title}
          </button>
        </div>
      </section>
    )
  }

  if (step === 4)
    return section(
      'transits',
      'Remise en transit',
      [
        ...common,
        [
          'direction',
          'Trajet',
          [
            { id: 'in', name: 'Collecteur vers caisse principale' },
            { id: 'out', name: 'Caisse principale vers employé' },
          ],
        ],
        ['employeeId', 'Employé habilité', staff],
        ['amount', 'Montant annoncé en FCFA', 'amount'],
        ['counted', 'Comptage différent en FCFA', 'amount', true],
      ],
      'Excluez ces sommes des caisses. Saisissez un comptage seulement en cas d’écart. Toute la remise reste alors bloquée.',
    )
  if (step === 5)
    return section(
      'buyers',
      'Acheteur',
      [['name', 'Nom de l’acheteur']],
      'Un compte Akera est facultatif. Renseignez les dettes et créances par accord à l’étape des engagements.',
    )
  if (step !== 7) return null
  return (
    <>
      {section(
        'exchanges',
        'Change partenaire',
        [
          ...common,
          ['buyerId', 'Acheteur', buyers],
          ['gnf', 'GNF convenus', 'amount'],
          ['fcfa', 'FCFA convenus', 'amount'],
          ['delivered', 'GNF déjà remis', 'amount', true],
          ['received', 'FCFA déjà collectés', 'amount', true],
        ],
        'Le solde à remettre en GNF est réservé une fois. Incluez les FCFA déjà en transit dans les montants collectés.',
      )}
      {list('transits')
        .filter((t) => t.direction === 'in')
        .map((t) => (
          <label key={t.id}>
            Accord de la remise {t.ref} (facultatif)
            <select
              value={t.exchangeId ?? ''}
              onChange={(ev) =>
                onChange({
                  transits: list('transits').map((r) =>
                    r.id === t.id ? { ...r, exchangeId: ev.target.value } : r,
                  ),
                })
              }
            >
              <option value="">Sans accord associé</option>
              {exchanges.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
          </label>
        ))}
      {section(
        'orders',
        'Ordre de retrait',
        [
          ...common,
          ['exchangeId', 'Accord', exchanges],
          ['correspondentId', 'Correspondant', partners],
          ['recipient', 'Destinataire'],
          ['amount', 'Montant initial en GNF', 'amount'],
          ['sent', 'Déjà remis en GNF', 'amount', true],
        ],
        'Le reliquat de l’ordre reste protégé chez le correspondant. Les GNF déjà remis doivent figurer dans le règlement de l’accord.',
      )}
    </>
  )
}
