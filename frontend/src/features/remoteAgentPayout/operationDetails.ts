import type { RemoteAgentOperation } from './types.ts'
import { buildRemoteAgentOperationDisplayRow, formatFcfaAmount } from './viewModel.ts'

export type AgentReceipt = {
  title: string
  company: string
  reference: string
  amount: string
  fields: [string, string][]
}

export function operationDetails(operation: RemoteAgentOperation, company: string) {
  const row = buildRemoteAgentOperationDisplayRow(operation)
  const deposit = operation.type === 'remote_agent_deposit'
  const payment = operation.type === 'remote_payout_paid'
  const posted = (deposit && operation.status === 'completed') || (payment && operation.status === 'paid')
  const before = operation.previousBalance
  const after = operation.currentBalance
  const balances = posted && typeof before === 'number' && typeof after === 'number' &&
    Number.isFinite(before) && Number.isFinite(after)
    ? { before: formatFcfaAmount(before), after: formatFcfaAmount(after) }
    : null

  const date = new Date(operation.date)
  const timestamp = Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat('fr-FR', {
        timeZone: 'Africa/Bamako', dateStyle: 'short', timeStyle: 'medium',
      }).format(date)
    : null

  // A creation row can carry today's paid status. Only the payment event is a receipt.
  let receipt: AgentReceipt | null = null
  if (posted && company.trim() && timestamp && operation.reference?.trim() &&
      Number.isSafeInteger(operation.amount) && operation.amount > 0 && operation.currency === 'FCFA') {
    const fields: AgentReceipt['fields'] = [
      ['Référence', row.referenceLabel],
      ['Date et heure (Bamako)', timestamp],
      ['Groupe', row.groupLabel],
    ]
    if (payment) fields.push(['Bénéficiaire', operation.beneficiaryName?.trim() || 'Non renseigné'])
    // The actor label can fall back to a private email address.
    if (!row.actorLabel.includes('@')) fields.push(['Réalisé par', row.actorLabel])
    fields.push(['Statut', row.statusLabel])
    receipt = {
      title: deposit ? 'Reçu de dépôt' : 'Reçu de paiement',
      company,
      reference: row.referenceLabel,
      amount: row.amountLabel,
      fields,
    }
  }
  return { row, receipt, balances, posted, timestamp }
}
