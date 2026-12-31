import { describe, expect, it } from 'vitest'

import { getTransactionsEmptyStateContent, getTransactionStatusLabel } from './viewModel.ts'

describe('transactions view model', () => {
  it('clarifies that remote agent payouts live outside legacy transactions', () => {
    expect(
      getTransactionsEmptyStateContent({
        enabledModules: ['remote_agent_payout'],
      }),
    ).toEqual({
      title: 'Aucune transaction trouvée',
      description:
        'Consultez les paiements effectués par les agents dans le module Agents distants.',
      actionLabel: 'Ouvrir les agents distants',
      actionTo: '/app/remote-agent-payout',
    })
  })

  it('keeps the generic empty state when legacy transfers are enabled', () => {
    expect(
      getTransactionsEmptyStateContent({
        enabledModules: ['transfers', 'remote_agent_payout'],
      }).description,
    ).toBe('Aucune transaction ne correspond aux filtres sélectionnés.')
  })

  it('redirects correspondent-only companies to the Correspondants module', () => {
    expect(
      getTransactionsEmptyStateContent({
        enabledModules: ['transfers', 'correspondent_collections'],
        transferWorkflows: ['correspondent_collection'],
      }),
    ).toEqual({
      title: 'Transactions gérées dans Correspondants',
      description:
        'Les transactions de cette société sont gérées dans le module Correspondants.',
      actionLabel: 'Ouvrir les correspondants',
      actionTo: '/app/correspondent-collections?tab=transactions',
    })
  })
})

it('distinguishes cancellation from reversal in transaction status labels', () => {
  expect(getTransactionStatusLabel('canceled')).toBe('Annulée')
  expect(getTransactionStatusLabel('reversed')).toBe('Contrepassée')
  expect(getTransactionStatusLabel('unknown')).toBe('Statut inconnu')
})
