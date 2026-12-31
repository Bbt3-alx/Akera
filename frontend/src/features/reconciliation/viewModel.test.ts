import { describe, expect, it } from 'vitest'

import {
  formatReconciliationAmount,
  getIssueTypeLabel,
  getSeverityLabel,
  getStatusLabel,
  getWorkflowTypeLabel,
  normalizeReconciliationFilters,
  validateResolutionNote,
} from './viewModel.ts'

describe('reconciliation view model', () => {
  it('formats labels for known issue dimensions', () => {
    expect(getSeverityLabel('critical')).toBe('Critique')
    expect(getStatusLabel('resolved')).toBe('Résolu')
    expect(getWorkflowTypeLabel('remote_agent_payout')).toBe('Paiement par agent distant')
    expect(getIssueTypeLabel('paid_transaction_missing_receipt')).toBe(
      'Transaction payée sans reçu',
    )
  })

  it('formats amounts with currency and fallback dash', () => {
    expect(formatReconciliationAmount(12500, 'FCFA')).toBe('12,500 FCFA')
    expect(formatReconciliationAmount(null, 'FCFA')).toBe('-')
  })

  it('removes empty filters before API calls', () => {
    expect(
      normalizeReconciliationFilters({
        status: 'open',
        severity: '',
        workflowType: undefined,
        search: '  TRX-001  ',
        page: 1,
        limit: 25,
      }),
    ).toEqual({
      status: 'open',
      search: 'TRX-001',
      page: 1,
      limit: 25,
    })
  })

  it('requires a resolution note', () => {
    expect(validateResolutionNote('')).toBe('La note de résolution est obligatoire.')
    expect(validateResolutionNote('  matched manually  ')).toBeNull()
  })
})
