import type {
  ReconciliationFilters,
  ReconciliationSeverity,
  ReconciliationStatus,
  ReconciliationWorkflowType,
} from './types.ts'

const severityLabels: Record<ReconciliationSeverity, string> = {
  critical: 'Critique',
  info: 'Info',
  warning: 'Avertissement',
}

const statusLabels: Record<ReconciliationStatus, string> = {
  open: 'À traiter',
  resolved: 'Résolu',
}

const workflowLabels: Record<ReconciliationWorkflowType, string> = {
  account_operation: 'Mouvement de compte',
  company_cash: 'Caisse de l’entreprise',
  correspondent_collection: 'Transaction de correspondant',
  correspondent_delivery: 'Retrait de correspondant',
  payment: 'Paiement',
  receipt: 'Reçu',
  remote_agent_payout: 'Paiement par agent distant',
  transaction: 'Transaction',
}

const issueTypeLabels: Record<string, string> = {
  correspondent_collection_missing_account_operation:
    'Transaction de correspondant sans mouvement de compte',
  inactive_transaction_has_active_payment:
    'Paiement actif sur une transaction inactive',
  paid_transaction_missing_receipt: 'Transaction payée sans reçu',
  payment_missing_receipt: 'Paiement sans reçu',
  remote_agent_payout_missing_account_operation:
    'Paiement par agent sans mouvement de compte',
}

export function getSeverityLabel(value: ReconciliationSeverity): string {
  return severityLabels[value] ?? value
}

export function getStatusLabel(value: ReconciliationStatus): string {
  return statusLabels[value] ?? value
}

export function getWorkflowTypeLabel(
  value: ReconciliationWorkflowType,
): string {
  return workflowLabels[value] ?? value
}

export function getIssueTypeLabel(value: string): string {
  return issueTypeLabels[value] ?? sentenceCase(value)
}

export function formatReconciliationAmount(
  amount: number | null | undefined,
  currency: string | null | undefined,
): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return '-'
  }

  return `${new Intl.NumberFormat('en-US').format(amount)} ${currency ?? ''}`.trim()
}

export function normalizeReconciliationFilters(
  filters: ReconciliationFilters,
): ReconciliationFilters {
  const normalized: ReconciliationFilters = {}

  for (const [key, value] of Object.entries(filters)) {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed) {
        normalized[key as keyof ReconciliationFilters] = trimmed as never
      }
      continue
    }

    if (typeof value === 'number') {
      normalized[key as keyof ReconciliationFilters] = value as never
    }
  }

  return normalized
}

export function validateResolutionNote(note: string): string | null {
  const normalized = note.trim()

  if (!normalized) {
    return 'La note de résolution est obligatoire.'
  }

  if (normalized.length > 500) {
    return 'La note de résolution ne peut pas dépasser 500 caractères.'
  }

  return null
}

function sentenceCase(value: string): string {
  const spaced = value.replace(/_/g, ' ')
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
