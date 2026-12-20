import type { AuditOutcome, AuditTimelineEvent } from './types.ts'
import { eventOutcome, outcomes } from './viewModel.ts'

export function OutcomeFilter({ onChange, value }: {
  onChange: (value: string) => void
  value: string
}) {
  return (
    <label className="text-sm font-medium text-slate-700">
      Résultat
      <select
        className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
        onChange={event => onChange(event.target.value)}
        value={value}
      >
        <option value="">Toutes les issues</option>
        {Object.entries(outcomes).map(([key, label]) => (
          <option key={key} value={key}>{label}</option>
        ))}
      </select>
    </label>
  )
}

const accounts = new Map([
  ['PARTNER_BALANCE', 'Solde partenaire'],
  ['COMPANY_CASH', 'Caisse de l’entreprise'],
  ['CLEARING', 'Compensation'],
  ['FX_POSITION', 'Position de change'],
])

const explanations: Record<Exclude<AuditOutcome, 'recorded'>, string> = {
  attempt: 'Demande reçue. Aucun résultat définitif disponible.',
  replay: 'Le serveur a retrouvé la transaction d’origine sans ajouter d’écriture.',
  rejected: 'Cette demande a été refusée. Vérifiez séparément toute tentative antérieure.',
  unknown: 'Vérifiez la transaction et les écritures avant toute nouvelle décision.',
  legacy: 'Cette trace ne permet pas de savoir si la demande a créé un mouvement ou retrouvé une opération existante.',
}

export function JournalEvidence({ log }: { log: AuditTimelineEvent }) {
  const outcome = eventOutcome(log)
  if (!outcome) return null
  if (outcome !== 'recorded') {
    return (
      <p className="mt-4 rounded bg-slate-100 p-3 text-sm text-slate-800">
        {explanations[outcome]} {log.httpStatus ? 'HTTP ' + log.httpStatus : ''}
      </p>
    )
  }
  return (
    <section className="mt-5 border-t border-slate-200 pt-4">
      <h3 className="text-sm font-semibold text-slate-950">Écritures comptables</h3>
      <ul className="mt-2 divide-y divide-slate-200 text-sm">
        {log.entries?.map((row, index) => (
          <li key={index} className="flex flex-wrap justify-between gap-x-2 py-2">
            <span>{accounts.get(row.accountCode) ?? row.accountCode}</span>
            <span className="font-medium tabular-nums">
              {row.debit ? 'Débit' : 'Crédit'} {(row.debit || row.credit).toLocaleString('fr-FR') + ' ' + row.currency}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
