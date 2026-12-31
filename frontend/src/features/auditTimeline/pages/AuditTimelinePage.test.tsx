import { renderToString } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  activeCompanyId: 'company-1',
  refetch: vi.fn(),
  useAuditTimeline: vi.fn(),
  useMe: vi.fn(),
}))

vi.mock('../../companies/store.ts', () => ({
  useCompaniesStore: (
    selector: (state: { activeCompanyId: string | null }) => unknown,
  ) => selector({ activeCompanyId: mocks.activeCompanyId }),
}))

vi.mock('../../auth/hooks.ts', () => ({
  useMe: mocks.useMe,
}))

vi.mock('../hooks.ts', () => ({
  useAuditTimeline: mocks.useAuditTimeline,
}))

import { AuditTimelinePage } from './AuditTimelinePage.tsx'

describe('AuditTimelinePage', () => {
  beforeEach(() => {
    mocks.activeCompanyId = 'company-1'
    mocks.refetch = vi.fn()
    mocks.useMe.mockReturnValue({
      data: {
        memberships: [
          {
            companyId: 'company-1',
            role: 'manager',
            status: 'active',
          },
        ],
      },
      isLoading: false,
    })
    mocks.useAuditTimeline.mockReturnValue({
      data: {
        logs: [createLog()],
        pagination: { page: 1, limit: 25, total: 1, pages: 1 },
        summary: { total: 1, today: 1, security: 0 },
      },
      error: null,
      isFetching: false,
      isLoading: false,
      refetch: mocks.refetch,
    })
  })

  it('renders summary cards, filters, timeline cards, and selected detail panel', () => {
    const html = renderToString(<AuditTimelinePage />)

    expect(html).toContain('Journal d’audit')
    expect(html).toContain('Événements affichés')
    expect(html).toContain('Aujourd’hui')
    expect(html).toContain('Événements de sécurité')
    expect(html).toContain('Toutes les actions')
    expect(html).toContain('Transaction payée')
    expect(html).toContain('TRX-001')
    expect(html).toContain('Détails de l’événement')
    expect(html).toContain('Statut')
    expect(html).not.toContain('<table')
  })

  it('suppresses any unsupported claim of payment for historic and replayed requests', () => {
    const rows = ['legacy', 'attempt', 'unknown', 'rejected', 'replay'].map((outcome) => ({
      ...createLog(), id: outcome, outcome,
    }))
    mocks.useAuditTimeline.mockReturnValue({ data: { logs: rows } })
    const html = renderToString(<AuditTimelinePage />)
    const events = html.slice(html.indexOf('<article'))
    expect(events).toContain('Tentative')
    expect(events).toContain('Effet non documenté')
    expect(events).toContain('Résultat à vérifier')
    expect(events).toContain('Refus')
    expect(events).toContain('Rejeu sans nouvel effet financier')
    expect(events).not.toContain('Transaction payée')
    expect(events).not.toContain('Paiement enregistré')
    expect(events).not.toContain('Montant: 25')
  })

  it('shows the exact journal entries for the selected posting and a separate outcome filter', () => {
    mocks.useAuditTimeline.mockReturnValue({
      data: {
        logs: [{
          ...createLog(), outcome: 'recorded',
          entries: [
            { accountCode: 'COMPANY_CASH', currency: 'FCFA', debit: 0, credit: 12500 },
            { accountCode: 'FX_POSITION', currency: 'FCFA', debit: 12500, credit: 0 },
          ],
        }],
      },
    })
    const html = renderToString(<AuditTimelinePage />).replaceAll('\u202f', ' ')
    expect(html).toContain('Paiement enregistré')
    expect(html).toContain('Toutes les issues')
    expect(html).toContain('Écritures comptables')
    expect(html).toContain('Caisse de l’entreprise')
    expect(html).toContain('Crédit')
    expect(html).toContain('Débit')
    expect(html).toContain('12 500 FCFA')
  })

  it('names a resolved closure without displaying a technical identifier or a financial posting', () => {
    mocks.useAuditTimeline.mockReturnValue({
      data: {
        logs: [{
          ...createLog(), collectionName: 'FinancialIntentClosure', action: 'CREATE', targetCode: undefined,
          targetId: '000000000000000000000009', changes: undefined,
          details: { kind: 'transaction', state: 'closed', intentId: 'internal-attempt-id' },
        }],
      },
    })
    const html = renderToString(<AuditTimelinePage />)
    expect(html).toContain('Tentative clôturée sans mouvement')
    expect(html).not.toContain('000000000000000000000009')
    expect(html).not.toContain('internal-attempt-id')
    expect(html).not.toContain('Écritures comptables')
  })

  it('shows an empty state when no logs match the filters', () => {
    mocks.useAuditTimeline.mockReturnValue({
      data: {
        logs: [],
        pagination: { page: 1, limit: 25, total: 0, pages: 0 },
        summary: { total: 0, today: 0, security: 0 },
      },
      error: null,
      isFetching: false,
      isLoading: false,
      refetch: mocks.refetch,
    })

    const html = renderToString(<AuditTimelinePage />)

    expect(html).toContain('Aucun événement ne correspond aux filtres.')
  })

  it('blocks non-manager memberships', () => {
    mocks.useMe.mockReturnValue({
      data: {
        memberships: [
          {
            companyId: 'company-1',
            role: 'employee',
            status: 'active',
          },
        ],
      },
      isLoading: false,
    })

    const html = renderToString(<AuditTimelinePage />)

    expect(html).toContain('Votre rôle ne donne pas accès au journal d’audit.')
  })
})

function createLog() {
  return {
    action: 'TRANSACTION_PAY',
    actionLabel: 'Transaction paid',
    actor: {
      email: 'manager@akera.test',
      id: 'user-1',
      name: 'Mariam Manager',
    },
    category: 'transactions',
    changes: {
      status: { from: 'pending', to: 'completed' },
    },
    collectionName: 'Transaction',
    details: {
      amount: 25000,
      currency: 'FCFA',
      status: 'completed',
    },
    id: 'log-1',
    occurredAt: '2026-07-07T10:00:00.000Z',
    targetCode: 'TRX-001',
    targetId: 'target-1',
  }
}
