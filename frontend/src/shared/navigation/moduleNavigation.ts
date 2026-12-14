import {
  hasAnyTransferModule,
  hasCompanyModule,
} from '../../features/companies/companyModules.ts'
import type {
  CompanyModule,
  CompanyTransferWorkflow,
} from '../../features/companies/types.ts'

export type NavigationItem = {
  count?: number
  label: string
  to: string
}

export type NavigationSection = {
  items: NavigationItem[]
  label: string | null
}

type BuildNavigationSectionsInput = {
  enabledModules: readonly CompanyModule[]
  isManager: boolean
  pendingInvitationCount: number
  transferWorkflows?: readonly CompanyTransferWorkflow[]
}

export function buildNavigationSections({
  enabledModules,
  isManager,
  pendingInvitationCount,
  transferWorkflows,
}: BuildNavigationSectionsInput): NavigationSection[] {
  const transferItems = getTransferItems(enabledModules, transferWorkflows)
  const administrationItems = getAdministrationItems({
    enabledModules,
    isManager,
    pendingInvitationCount,
    transferWorkflows,
  })

  const treasury = new Set(['/app/company/cash', '/app/company/exchange-rate'])
  return [
    { label: 'Activité', items: transferItems },
    { label: 'Trésorerie', items: administrationItems.filter(({ to }) => treasury.has(to)) },
    { label: 'Administration', items: administrationItems.filter(({ to }) => !treasury.has(to)) },
  ].filter((section) => section.items.length > 0)
}

function getTransferItems(
  enabledModules: readonly CompanyModule[],
  transferWorkflows: readonly CompanyTransferWorkflow[] = [],
): NavigationItem[] {
  const items: NavigationItem[] = []
  const hasRemoteAgentPayout = hasCompanyModule(
    enabledModules,
    'remote_agent_payout',
  )
  const hasWorkflowMetadata = transferWorkflows.length > 0
  const hasCorrespondentCollectionWorkflow = hasWorkflowMetadata
    ? transferWorkflows.includes('correspondent_collection')
    : hasCompanyModule(enabledModules, 'correspondent_collections')
  const isCorrespondentOnlyWorkflow =
    hasWorkflowMetadata &&
    transferWorkflows.length === 1 &&
    transferWorkflows[0] === 'correspondent_collection'
  const hasLegacyTransferWorkflow = hasWorkflowMetadata
    ? hasCorrespondentCollectionWorkflow && !isCorrespondentOnlyWorkflow
    : hasCompanyModule(enabledModules, 'transfers') && !hasRemoteAgentPayout

  if (hasAnyTransferModule(enabledModules)) {
    items.push({ label: 'Tableau de bord', to: '/app/dashboard' })
  }

  if (hasCompanyModule(enabledModules, 'transfers') && hasLegacyTransferWorkflow) {
    items.push({ label: 'Transactions', to: '/app/transactions' })
  }

  if (
    hasCompanyModule(enabledModules, 'correspondent_collections') &&
    hasCorrespondentCollectionWorkflow
  ) {
    items.push({
      label: 'Correspondants',
      to: '/app/correspondent-collections',
    })
  }

  if (hasRemoteAgentPayout) {
    items.push({ label: 'Agents distants', to: '/app/remote-agent-payout' })
    items.push({ label: 'Historique des agents', to: '/app/operations' })
  }

  return items
}

function getAdministrationItems({
  enabledModules,
  isManager,
  pendingInvitationCount,
}: BuildNavigationSectionsInput): NavigationItem[] {
  const items: NavigationItem[] = [
    {
      count: pendingInvitationCount,
      label: 'Invitations reçues',
      to: '/app/invitations',
    },
  ]

  if (!isManager) {
    return items
  }

  items.push({ label: 'Invitations envoyées', to: '/app/company/invitations' })

  if (hasCompanyModule(enabledModules, 'exchange_rate')) {
    items.push({ label: 'Taux de change', to: '/app/company/exchange-rate' })
  }

  if (hasCompanyModule(enabledModules, 'company_cash')) {
    items.push({ label: 'Caisse de l’entreprise', to: '/app/company/cash' })
  }

  items.push({ label: 'Rapprochement', to: '/app/reconciliation' })

  items.push({ label: 'Journal d’audit', to: '/app/audit-timeline' })

  items.push({
    label: 'PIN de transaction',
    to: '/app/security/transaction-pin',
  })

  return items
}
