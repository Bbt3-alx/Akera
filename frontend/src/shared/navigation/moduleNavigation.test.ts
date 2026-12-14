import { describe, expect, it } from 'vitest'

import { buildNavigationSections } from './moduleNavigation.ts'

describe('module-aware navigation', () => {
  it('hides transfer links for a gold-only company', () => {
    const sections = buildNavigationSections({
      enabledModules: [
        'gold_trading',
        'gold_buy_operations',
        'gold_sell_operations',
        'gold_shipping',
        'company_cash',
      ],
      isManager: true,
      pendingInvitationCount: 0,
      transferWorkflows: ['correspondent_collection'],
    })

    expect(flattenLabels(sections)).not.toContain('Transactions')
    expect(flattenLabels(sections)).toEqual(
      expect.arrayContaining([
        'Tableau de bord or',
        'Achats d’or',
        'Ventes d’or',
        'Expéditions d’or',
        'Règlements sur l’or',
      ]),
    )
  })

  it('hides legacy transactions for a correspondent-only transfer company', () => {
    const sections = buildNavigationSections({
      enabledModules: [
        'transfers',
        'correspondent_collections',
        'account_operations',
        'company_cash',
        'exchange_rate',
      ],
      isManager: true,
      pendingInvitationCount: 0,
      transferWorkflows: ['correspondent_collection'],
    })

    expect(flattenLabels(sections)).toEqual(
      expect.arrayContaining([
        'Tableau de bord',
        'Correspondants',
        'Mouvements de compte',
        'Taux de change',
        'Caisse de l’entreprise',
      ]),
    )
    expect(flattenLabels(sections)).not.toContain('Transactions')
    expect(flattenLabels(sections)).not.toContain('Achats d’or')
  })

  it('shows transfer, gold, and administration groups for a mixed company', () => {
    const sections = buildNavigationSections({
      enabledModules: [
        'transfers',
        'correspondent_collections',
        'account_operations',
        'company_cash',
        'exchange_rate',
        'gold_trading',
        'gold_buy_operations',
        'gold_sell_operations',
        'gold_shipping',
      ],
      isManager: true,
      pendingInvitationCount: 2,
      transferWorkflows: ['correspondent_collection'],
    })

    expect(sections.map((section) => section.label)).toEqual([
      'Transferts',
      'Négoce d’or',
      'Administration',
    ])
    expect(flattenLabels(sections)).toEqual(
      expect.arrayContaining(['Correspondants', 'Achats d’or', 'Caisse de l’entreprise']),
    )
    expect(flattenLabels(sections)).not.toContain('Transactions')
  })

  it('shows operations instead of legacy transactions for remote-agent-only companies', () => {
    const sections = buildNavigationSections({
      enabledModules: [
        'transfers',
        'remote_agent_payout',
        'account_operations',
        'company_cash',
      ],
      isManager: true,
      pendingInvitationCount: 0,
      transferWorkflows: ['remote_agent_payout'],
    })

    expect(flattenLabels(sections)).toEqual(
      expect.arrayContaining([
        'Tableau de bord',
        'Agents distants',
        'Historique des agents',
        'Mouvements de compte',
        'Caisse de l’entreprise',
      ]),
    )
    expect(flattenLabels(sections)).not.toContain('Transactions')
    expect(flattenLabels(sections)).not.toContain('Correspondants')
    expect(flattenLabels(sections)).not.toContain('Taux de change')
  })

  it('keeps legacy transactions visible when transfers are enabled with remote payouts', () => {
    const sections = buildNavigationSections({
      enabledModules: ['transfers', 'remote_agent_payout'],
      isManager: true,
      pendingInvitationCount: 0,
      transferWorkflows: ['correspondent_collection', 'remote_agent_payout'],
    })

    expect(flattenLabels(sections)).toEqual(
      expect.arrayContaining(['Transactions', 'Agents distants', 'Historique des agents']),
    )
  })

  it('distinguishes correspondent transactions when legacy transactions are visible', () => {
    const sections = buildNavigationSections({
      enabledModules: [
        'transfers',
        'correspondent_collections',
        'remote_agent_payout',
      ],
      isManager: true,
      pendingInvitationCount: 0,
      transferWorkflows: ['correspondent_collection', 'remote_agent_payout'],
    })

    expect(flattenLabels(sections)).toEqual(
      expect.arrayContaining(['Transactions', 'Correspondants']),
    )
  })

  it('does not expose the legacy Collections label for correspondent companies', () => {
    const sections = buildNavigationSections({
      enabledModules: ['transfers', 'correspondent_collections'],
      isManager: true,
      pendingInvitationCount: 0,
      transferWorkflows: ['correspondent_collection'],
    })

    expect(flattenLabels(sections)).toContain('Correspondants')
    expect(flattenLabels(sections)).not.toContain('Collections')
  })

  it('shows reconciliation and audit timeline only for managers', () => {
    const managerSections = buildNavigationSections({
      enabledModules: ['transfers', 'company_cash'],
      isManager: true,
      pendingInvitationCount: 0,
      transferWorkflows: ['correspondent_collection'],
    })
    const employeeSections = buildNavigationSections({
      enabledModules: ['transfers', 'company_cash'],
      isManager: false,
      pendingInvitationCount: 0,
      transferWorkflows: ['correspondent_collection'],
    })

    expect(flattenLabels(managerSections)).toContain('Rapprochement')
    expect(flattenLabels(managerSections)).toContain('Journal d’audit')
    expect(flattenLabels(employeeSections)).not.toContain('Rapprochement')
    expect(flattenLabels(employeeSections)).not.toContain('Journal d’audit')
  })
})

function flattenLabels(
  sections: ReturnType<typeof buildNavigationSections>,
): string[] {
  return sections.flatMap((section) => section.items.map((item) => item.label))
}

it('keeps the payment and withdrawal destinations distinct for mixed transfers', () => {
  const items = buildNavigationSections({
    enabledModules: ['transfers', 'account_operations', 'correspondent_collections', 'remote_agent_payout'],
    isManager: true,
    pendingInvitationCount: 0,
    transferWorkflows: ['correspondent_collection', 'remote_agent_payout'],
  }).flatMap((section) => section.items)

  expect(items).toEqual(expect.arrayContaining([
    { label: 'Correspondants', to: '/app/correspondent-collections' },
    { label: 'Mouvements de compte', to: '/app/account-operations' },
    { label: 'Agents distants', to: '/app/remote-agent-payout' },
    { label: 'Historique des agents', to: '/app/operations' },
  ]))
  expect(new Set(items.map((item) => item.label)).size).toBe(items.length)
})
