import type { TransactionStatus } from './types.ts'
import { hasCompanyModule } from '../companies/companyModules.ts'
import type { CompanyModule, CompanyTransferWorkflow } from '../companies/types.ts'

export type TransactionsEmptyStateContent = {
  actionLabel?: string
  actionTo?: string
  description: string
  title: string
}

export function getTransactionsEmptyStateContent({
  enabledModules,
  transferWorkflows = [],
}: {
  enabledModules: readonly CompanyModule[]
  transferWorkflows?: readonly CompanyTransferWorkflow[]
}): TransactionsEmptyStateContent {
  const hasLegacyTransfers = hasCompanyModule(enabledModules, 'transfers')
  const hasRemoteAgentPayout = hasCompanyModule(
    enabledModules,
    'remote_agent_payout',
  )
  const isCorrespondentOnly =
    hasCompanyModule(enabledModules, 'correspondent_collections') &&
    transferWorkflows.length === 1 &&
    transferWorkflows[0] === 'correspondent_collection'

  if (isCorrespondentOnly) {
    return {
      title: 'Transactions gérées dans Correspondants',
      description:
        'Les transactions de cette société sont gérées dans le module Correspondants.',
      actionLabel: 'Ouvrir les correspondants',
      actionTo: '/app/correspondent-collections?tab=transactions',
    }
  }

  if (hasRemoteAgentPayout && !hasLegacyTransfers) {
    return {
      title: 'Aucune transaction trouvée',
      description:
        'Consultez les paiements effectués par les agents dans le module Agents distants.',
      actionLabel: 'Ouvrir les agents distants',
      actionTo: '/app/remote-agent-payout',
    }
  }

  return {
    title: 'Aucune transaction trouvée',
    description: 'Aucune transaction ne correspond aux filtres sélectionnés.',
  }
}

const transactionStatusLabels = {
  pending: 'En attente',
  processing: 'En cours',
  completed: 'Effectuée',
  canceling: 'Annulation en cours',
  canceled: 'Annulée',
  reversing: 'Contrepassation en cours',
  reversed: 'Contrepassée',
  archived: 'Archivée',
} satisfies Record<TransactionStatus, string>

export function getTransactionStatusLabel(status: string) {
  return Object.hasOwn(transactionStatusLabels, status)
    ? transactionStatusLabels[status as TransactionStatus]
    : 'Statut inconnu'
}
