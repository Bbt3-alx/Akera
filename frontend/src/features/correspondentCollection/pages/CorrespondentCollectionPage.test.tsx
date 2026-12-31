// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  activeCompanyId: 'company-1',
  useApproveCorrespondentModificationRequest: vi.fn(),
  useCancelCorrespondentTransaction: vi.fn(),
  useCancelCorrespondentTransactionById: vi.fn(),
  useCancelCorrespondentWithdrawal: vi.fn(),
  useCancelCorrespondentWithdrawalById: vi.fn(),
  useConfirmCorrespondentWithdrawal: vi.fn(),
  useConfirmCorrespondentWithdrawalById: vi.fn(),
  useCorrespondentModificationRequests: vi.fn(),
  useCorrespondentTransaction: vi.fn(),
  useCorrespondentTransactions: vi.fn(),
  useCorrespondentWithdrawals: vi.fn(),
  useCorrespondents: vi.fn(),
  useCreateCorrespondentTransaction: vi.fn(),
  useCreateCorrespondentWithdrawal: vi.fn(),
  useCurrentExchangeRate: vi.fn(),
  useMe: vi.fn(),
  usePayCorrespondentTransactionByCode: vi.fn(),
  usePayCorrespondentTransactionById: vi.fn(),
  useRejectCorrespondentModificationRequest: vi.fn(),
  useRequestCorrespondentTransactionModification: vi.fn(),
  useRequestCorrespondentWithdrawalModification: vi.fn(),
  useTransactionPinStatus: vi.fn(),
}))

vi.mock('../../auth/hooks.ts', () => ({
  useMe: mocks.useMe,
}))

vi.mock('../../companies/store.ts', () => ({
  useCompaniesStore: (
    selector: (state: { activeCompanyId: string | null }) => unknown,
  ) => selector({ activeCompanyId: mocks.activeCompanyId }),
}))

vi.mock('../../exchangeRates/hooks.ts', () => ({
  useCurrentExchangeRate: mocks.useCurrentExchangeRate,
}))

vi.mock('../../security/hooks.ts', () => ({
  useTransactionPinStatus: mocks.useTransactionPinStatus,
}))

vi.mock('../hooks.ts', () => ({
  useApproveCorrespondentModificationRequest:
    mocks.useApproveCorrespondentModificationRequest,
  useCancelCorrespondentTransaction: mocks.useCancelCorrespondentTransaction,
  useCancelCorrespondentTransactionById: mocks.useCancelCorrespondentTransactionById,
  useCancelCorrespondentWithdrawal: mocks.useCancelCorrespondentWithdrawal,
  useCancelCorrespondentWithdrawalById: mocks.useCancelCorrespondentWithdrawalById,
  useConfirmCorrespondentWithdrawal: mocks.useConfirmCorrespondentWithdrawal,
  useConfirmCorrespondentWithdrawalById: mocks.useConfirmCorrespondentWithdrawalById,
  useCorrespondentModificationRequests: mocks.useCorrespondentModificationRequests,
  useCorrespondentTransaction: mocks.useCorrespondentTransaction,
  useCorrespondentTransactions: mocks.useCorrespondentTransactions,
  useCorrespondentWithdrawals: mocks.useCorrespondentWithdrawals,
  useCorrespondents: mocks.useCorrespondents,
  useCreateCorrespondentTransaction: mocks.useCreateCorrespondentTransaction,
  useCreateCorrespondentWithdrawal: mocks.useCreateCorrespondentWithdrawal,
  usePayCorrespondentTransactionByCode: mocks.usePayCorrespondentTransactionByCode,
  usePayCorrespondentTransactionById: mocks.usePayCorrespondentTransactionById,
  useRejectCorrespondentModificationRequest:
    mocks.useRejectCorrespondentModificationRequest,
  useRequestCorrespondentTransactionModification:
    mocks.useRequestCorrespondentTransactionModification,
  useRequestCorrespondentWithdrawalModification:
    mocks.useRequestCorrespondentWithdrawalModification,
}))

import {
  CorrespondentCollectionPage,
  PaymentResult,
  WithdrawalSuccessCard,
} from './CorrespondentCollectionPage.tsx'

describe('CorrespondentCollectionPage', () => {
  beforeEach(() => {
    mocks.activeCompanyId = 'company-1'
    mocks.useMe.mockReturnValue({
      data: {
        memberships: [createMembership('partner')],
      },
      isLoading: false,
    })
    mocks.useCorrespondents.mockReturnValue({
      data: [createCorrespondent()],
      error: null,
      isLoading: false,
    })
    mocks.useCorrespondentTransactions.mockReturnValue({
      data: { data: [] },
      error: null,
      isLoading: false,
    })
    mocks.useCorrespondentWithdrawals.mockReturnValue({
      data: { data: [] },
      error: null,
      isLoading: false,
    })
    mocks.useCorrespondentModificationRequests.mockReturnValue({
      data: { data: [] },
      error: null,
      isLoading: false,
    })
    mocks.useCurrentExchangeRate.mockReturnValue({
      data: {
        id: 'rate-1',
        company: 'company-1',
        rate: 82000,
        from: 'FCFA',
        to: 'GNF',
        setBy: 'manager-1',
        createdAt: '2026-06-27T10:00:00.000Z',
        updatedAt: '2026-06-27T10:00:00.000Z',
      },
      error: null,
      isError: false,
      isFetching: false,
      isLoading: false,
      refetch: vi.fn(),
    })
    mocks.useTransactionPinStatus.mockReturnValue({
      data: { configured: true },
      error: null,
      isError: false,
      isLoading: false,
      refetch: vi.fn(),
    })
    const intent = { status: 'draft', busy: false, unresolved: false }
    mocks.useCreateCorrespondentTransaction.mockReturnValue({ intent, mutation: createMutation() })
    mocks.useCreateCorrespondentWithdrawal.mockReturnValue({ intent, mutation: createMutation() })
    mocks.useCancelCorrespondentTransaction.mockReturnValue(createMutation())
    mocks.useCancelCorrespondentTransactionById.mockReturnValue(createMutation())
    mocks.useCancelCorrespondentWithdrawal.mockReturnValue(createMutation())
    mocks.useCancelCorrespondentWithdrawalById.mockReturnValue(createMutation())
    mocks.useConfirmCorrespondentWithdrawal.mockReturnValue(createMutation())
    mocks.useConfirmCorrespondentWithdrawalById.mockReturnValue(createMutation())
    mocks.usePayCorrespondentTransactionByCode.mockReturnValue(createMutation())
    mocks.usePayCorrespondentTransactionById.mockReturnValue(createMutation())
    mocks.useRequestCorrespondentTransactionModification.mockReturnValue(createMutation())
    mocks.useRequestCorrespondentWithdrawalModification.mockReturnValue(createMutation())
    mocks.useApproveCorrespondentModificationRequest.mockReturnValue(createMutation())
    mocks.useRejectCorrespondentModificationRequest.mockReturnValue(createMutation())
    mocks.useCorrespondentTransaction.mockReturnValue({
      data: null,
      error: null,
      isFetching: false,
    })
  })

  it('shows the transaction PIN setup CTA before partner transaction creation', () => {
    mocks.useTransactionPinStatus.mockReturnValue({
      data: { configured: false },
      error: null,
      isError: false,
      isLoading: false,
      refetch: vi.fn(),
    })

    const html = renderPage()

    expect(html).toContain('PIN de transaction requis')
    expect(html).toContain('Configurer mon PIN')
    expect(html).not.toContain('Montant reçu en GNF')
  })

  it('shows rate-driven payout information without editable rate fields', () => {
    const html = renderPage()

    expect(html).toContain('Taux actuel : 82')
    expect(html).toContain('000 GNF / 5')
    expect(html).toContain('000 FCFA')
    expect(html).toContain('Aperçu de conversion')
    expect(html).toContain('Montant saisi')
    expect(html).toContain('Nature du montant')
    expect(html).toContain('Devise saisie')
    expect(html).not.toContain('Taux utilisé')
    expect(html).not.toContain('Base du taux')
    expect(html).not.toContain('Devise de paiement')
  })

  it('orders partner transaction fields for mobile and desktop priority', () => {
    const html = renderPage()

    expectInOrder(html, [
      'Nom du bénéficiaire',
      'Téléphone du bénéficiaire',
      'Montant saisi',
      'Aperçu de conversion',
      'Taux actuel',
      'Note',
      'PIN de transaction',
    ])
    expect(html).toContain('data-correspondent-form-column="primary"')
    expect(html).toContain('data-correspondent-form-column="secondary"')
    expect(html).toContain('md:col-start-1 md:row-start-1')
    expect(html).toContain('md:col-start-1 md:row-start-2')
    expect(html).toContain('md:col-start-1 md:row-start-3')
    expect(html).toContain('md:col-start-1 md:row-start-4')
    expect(html).toContain('md:col-start-2 md:row-start-1')
    expect(html).toContain('md:col-start-2 md:row-start-2')
    expect(html).toContain('md:col-start-2 md:row-start-3')
    expect(html).toContain('md:col-start-2 md:row-start-4')
  })

  it('allows FCFA correspondent transaction creation through the dual-currency controls', () => {
    mocks.useCorrespondents.mockReturnValue({
      data: [createCorrespondent({ currency: 'FCFA' })],
      error: null,
      isLoading: false,
    })

    const html = renderPage()

    expect(html).toContain('Nature du montant')
    expect(html).toContain('Devise compte')
    expect(html).toContain('Devise entreprise')
    expect(html).toContain('Devise saisie')
    expect(html).not.toContain(
      'La création de transaction correspondant est disponible uniquement pour les correspondants en GNF pour le moment.',
    )
  })

  it('shows payout amount as primary and held funds as secondary in transaction cards', () => {
    mocks.useMe.mockReturnValue({
      data: {
        memberships: [createMembership('manager')],
      },
      isLoading: false,
    })
    mocks.useCorrespondentTransactions.mockReturnValue({
      data: {
        data: [
          createTransaction({ status: 'pending' }),
          createTransaction({
            id: 'tx-2',
            transactionCode: 'TX-99210453',
            status: 'paid',
          }),
          createTransaction({
            id: 'tx-3',
            transactionCode: 'TX-99210454',
            status: 'canceled',
          }),
        ],
      },
      error: null,
      isLoading: false,
    })

    const html = renderPage('/app/correspondent-collections?tab=transactions')

    expect(html).toContain('Montant à payer')
    expect(html).toContain('Fonds détenus')
    expectInOrder(html, [
      'Montant à payer',
      '20',
      '000',
      '000 FCFA',
      'Fonds détenus',
      '328',
      '000',
      '000 GNF',
    ])
    expect(html).toContain(
      'Fonds reçus par le correspondant, bénéficiaire pas encore payé.',
    )
    expect(html).toContain('Bénéficiaire payé')
    expect(html).toContain('Annulée')
    expect(html).not.toMatch(/payoutAmount|payoutCurrency|amount|currency/)
  })

  it('renders a compact manager transaction list with partner filters and detail panel', () => {
    mocks.useMe.mockReturnValue({
      data: { memberships: [createMembership('manager')] },
      isLoading: false,
    })
    mocks.useCorrespondentTransactions.mockReturnValue({
      data: { data: [createTransaction()] },
      error: null,
      isLoading: false,
    })

    const html = renderPage('/app/correspondent-collections?tab=transactions')

    expect(html).toContain('data-transaction-list="true"')
    expect(html).toContain('data-transaction-card="true"')
    expect(html).toContain('data-transaction-detail="true"')
    expect(html).toContain('TX-99210452')
    expect(html).toContain('Filtrer par correspondant')
    expect(html).toContain('Détails de la transaction')
    expect(html).toContain('Créée le')
    expect(html).toContain('Taux appliqué')
  })

  it('keeps partner transaction filters scoped without a partner selector', () => {
    mocks.useCorrespondentTransactions.mockReturnValue({
      data: { data: [createTransaction()] },
      error: null,
      isLoading: false,
    })

    const html = renderPage('/app/correspondent-collections?tab=my-transactions')

    expect(html).toContain('Rechercher par code ou bénéficiaire')
    expect(html).not.toContain('Filtrer par correspondant')
  })

  it.each(['pay-by-code', 'transactions'])('clears authorization when changing beneficiary in %s', async (tab) => {
    const first = createTransaction()
    const second = createTransaction({ id: 'tx-2', transactionCode: 'TX-99210454', beneficiaryName: 'Fatou' })
    const pay = createMutation()
    pay.mutateAsync.mockRejectedValue({ errorCode: 'CONFIRMATION_STALE' })
    mocks.usePayCorrespondentTransactionById.mockReturnValue(pay)
    mocks.usePayCorrespondentTransactionByCode.mockReturnValue(pay)
    mocks.useMe.mockReturnValue({ data: { memberships: [createMembership('manager')] } })
    mocks.useCorrespondentTransactions.mockReturnValue({ data: { data: [first, second] } })
    mocks.useCorrespondentTransaction.mockImplementation((code) => ({
      data: [first, second].find((tx) => tx.transactionCode === code),
    }))
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const pin = () => container.querySelector<HTMLInputElement>('input[type=password]')!
    const enter = (input: HTMLInputElement, value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const click = (text: string) => act(() => {
      Array.from(container.querySelectorAll('button')).find((b) => b.textContent.includes(text))!.click()
    })
    try {
      await act(async () => root.render(
        <MemoryRouter initialEntries={['/app/correspondent-collections?tab=' + tab]}>
          <CorrespondentCollectionPage />
        </MemoryRouter>,
      ))
      const code = container.querySelector<HTMLInputElement>('#code-de-transaction')!
      if (tab === 'pay-by-code') {
        await enter(code, first.transactionCode)
        await click('Rechercher')
      }
      await enter(pin(), '123456')
      expect(pin().value).toBe('123456')
      if (tab === 'pay-by-code') {
        await enter(code, second.transactionCode)
        expect(container.textContent).not.toContain('Confirmer le paiement')
        expect(container.textContent).not.toContain('Kadidia')
        await click('Rechercher')
      } else {
        await click('Fatou')
      }
      expect(container.textContent).toContain('Fatou')
      expect(pin().value).toBe('')
      expect(pin().closest('form')!.querySelector('button')!.disabled).toBe(true)
      await enter(pin(), '654321')
      await act(async () => pin().closest('form')!.requestSubmit())
      expect(pay.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({
        payload: { transactionPin: '654321', confirmationVersion: 'reviewed' },
      }))
      expect(pin().value).toBe('')
      expect(container.textContent).toContain('Opération modifiée')
    } finally {
      await act(async () => root.unmount())
      container.remove()
      vi.unstubAllGlobals()
    }
  })

  it('shows payout amount first and contextual status message in pay-by-code', () => {
    mocks.useMe.mockReturnValue({
      data: {
        memberships: [createMembership('manager')],
      },
      isLoading: false,
    })
    const html = renderToString(<PaymentResult transaction={createTransaction({
      rateValue: 82000,
      rateBaseAmount: 5000,
      status: 'paid',
    })} />)

    expectInOrder(html, [
      'Montant payé',
      '20',
      '000',
      '000 FCFA',
      'Fonds détenus',
      '328',
      '000',
      '000 GNF',
    ])
    expect(html).toContain('Taux utilisé')
    expect(html).toContain(
      'Paiement confirmé. Le solde du correspondant reste inchangé.',
    )
    expect(html).not.toContain('Confirmer le paiement')
    expect(html).toContain('Télécharger le reçu')
    expect(html).toContain('Imprimer')
  })

  it('offers neither payment nor a receipt after cancellation', () => {
    const html = renderToString(<PaymentResult transaction={createTransaction({
      status: 'canceled',
      cancelReason: 'Erreur de saisie',
    })} />)

    expect(html).toContain('Montant annulé')
    expect(html).toContain('Erreur de saisie')
    expect(html).not.toContain('PIN de transaction')
    expect(html).not.toContain('Télécharger le reçu')
  })

  it('offers the receipt for a previously confirmed transaction', () => {
    const html = renderToString(<PaymentResult transaction={createTransaction({
      status: 'confirmed',
    })} />)

    expect(html).toContain('Montant payé')
    expect(html).toContain('Télécharger le reçu')
    expect(html).not.toContain('Montant à payer')
    expect(html).not.toContain('PIN de transaction')
  })

  it('does not show the withdrawal amount integer error on initial render', () => {
    mocks.useMe.mockReturnValue({
      data: {
        memberships: [createMembership('manager')],
      },
      isLoading: false,
    })

    const html = renderPage('/app/correspondent-collections?tab=create-withdrawal')

    expect(html).toContain('Montant à retirer')
    expect(html).not.toContain('Le montant doit être un nombre entier FCFA/GNF.')
  })

  it('distinguishes equal-name equal-balance accounts and keeps full names private when absent', () => {
    const a = 'PT-1234-5678-0001-0001'
    const b = 'PT-1234-5678-0001-0002'
    const c = 'PT-1234-5678-0001-0003'
    const name = 'Élise ' + 'Konaté'.repeat(20)
    mocks.useMe.mockReturnValue({ data: { memberships: [createMembership('manager')] } })
    mocks.useCorrespondents.mockReturnValue({ data: [
      createCorrespondent({ name, partnerReference: a }),
      createCorrespondent({ name, membershipId: '2', partnerReference: b }),
      createCorrespondent({ name: 'kalil@example.com', membershipId: '3', partnerReference: c }),
    ] })
    const html = renderPage('/app/correspondent-collections?tab=create-withdrawal')
    expect(html).toContain('Rechercher un correspondant')
    for (const ref of [a, b, c]) expect(html).toContain(ref)
    expect(html).toContain(name)
    expect(html).not.toContain('kalil@example.com')
  })

  it('does not silently substitute another sole active partner after data refresh', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    mocks.useMe.mockReturnValue({ data: { memberships: [createMembership('manager')] } })
    const host = document.createElement('div')
    const root = createRoot(host)
    const update = async (id: string) => {
      mocks.useCorrespondents.mockReturnValue({ data: [createCorrespondent({ membershipId: id })] })
      await act(() => root.render(
        <MemoryRouter initialEntries={['/app/correspondent-collections?tab=create-withdrawal']}>
          <CorrespondentCollectionPage />
        </MemoryRouter>,
      ))
    }
    try {
      await update('first')
      const select = host.querySelector('select')!
      expect(select.value).toBe('first')
      const input = host.querySelector<HTMLInputElement>('input[inputmode=numeric]')!
      await act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '500')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await update('second')
      expect(select.value).toBe('')
    } finally {
      await act(() => root.unmount())
      vi.unstubAllGlobals()
    }
  })

  it('shows the chosen public reference even after the partner leaves the active list', () => {
    const partnerReference = 'PT-AFFE-1111-2222-3333'
    const withdrawal = { ...createWithdrawal(), partnerReference, correspondentName: 'Awa Démo' }
    const html = renderToString(<WithdrawalSuccessCard correspondent={null} withdrawal={withdrawal} />)
    expect(html).toContain(partnerReference)
    expect(html).toContain('Awa Démo')
    expect(html).not.toContain(withdrawal.correspondentMembership)
  })

  it('renders withdrawal creation success confirmation without backend terminology', () => {
    const html = renderToString(
      <WithdrawalSuccessCard
        correspondent={createCorrespondent()}
        withdrawal={createWithdrawal()}
      />,
    )

    expect(html).toContain(
      'Demande de retrait enregistrée. Le solde sera vérifié de nouveau et débité à la confirmation.',
    )
    expect(html).toContain('Référence du retrait')
    expect(html).toContain('CDL-260627-ABCD')
    expect(html).toContain('Correspondant')
    expect(html).toContain('Kalil Diallo')
    expect(html).toContain('Bénéficiaire')
    expect(html).toContain('Kallo')
    expect(html).toContain('Montant à retirer')
    expect(html).toContain('326')
    expect(html).toContain('000')
    expect(html).toContain('000 GNF')
    expect(html).toContain('Retrait en attente')
    expect(html).not.toMatch(/delivery|Livraison|membership/i)
  })
})

function renderPage(initialEntry = '/app/correspondent-collections') {
  return renderToString(
    <MemoryRouter initialEntries={[initialEntry]}>
      <CorrespondentCollectionPage />
    </MemoryRouter>,
  )
}

function createMutation() {
  return {
    error: null,
    isPending: false,
    mutateAsync: vi.fn(),
    reset: vi.fn(),
  }
}

function createMembership(role: 'manager' | 'partner') {
  return {
    membershipId: `${role}-membership-1`,
    companyId: 'company-1',
    companyName: 'Akera',
    company: {
      id: 'company-1',
      name: 'Akera',
      businessType: 'transfer',
      transferWorkflows: ['correspondent_collection'],
      enabledModules: ['transfers', 'correspondent_collections', 'exchange_rate'],
    },
    companyBusinessType: 'transfer',
    companyTransferWorkflows: ['correspondent_collection'],
    companyEnabledModules: ['transfers', 'correspondent_collections', 'exchange_rate'],
    role,
    status: 'active',
    permissions: [],
  }
}

function createCorrespondent(override = {}) {
  return {
    membershipId: 'partner-membership-1',
    name: 'Kalil Diallo',
    email: 'kalil@example.com',
    currency: 'GNF' as const,
    balance: 328000000,
    reservedBalance: 2000000,
    availableBalance: 326000000,
    status: 'active' as const,
    ...override,
  }
}

function createTransaction(override = {}) {
  return {
    confirmationVersion: 'reviewed',
    id: 'tx-1',
    transactionCode: 'TX-99210452',
    amount: 328000000,
    currency: 'GNF' as const,
    payoutAmount: 20000000,
    payoutCurrency: 'FCFA' as const,
    beneficiaryName: 'Kadidia',
    beneficiaryPhone: '+22370000000',
    status: 'pending' as const,
    correspondentMembership: 'partner-membership-1',
    correspondentName: 'Kalil Diallo',
    correspondentEmail: 'kalil@example.com',
    createdAt: '2026-06-27T10:00:00.000Z',
    updatedAt: '2026-06-27T10:00:00.000Z',
    ...override,
  }
}

function createWithdrawal(override = {}) {
  return {
    confirmationVersion: 'reviewed',
    id: 'wd-1',
    deliveryCode: 'CDL-260627-ABCD',
    amount: 326000000,
    currency: 'GNF' as const,
    beneficiaryName: 'Kallo',
    beneficiaryPhone: '+22371000000',
    status: 'pending' as const,
    correspondentMembership: 'partner-membership-1',
    correspondentName: 'Kalil Diallo',
    correspondentEmail: 'kalil@example.com',
    createdAt: '2026-06-27T11:00:00.000Z',
    updatedAt: '2026-06-27T11:00:00.000Z',
    ...override,
  }
}

function expectInOrder(html: string, fragments: string[]) {
  let cursor = -1

  for (const fragment of fragments) {
    const next = html.indexOf(fragment, cursor + 1)
    expect(next, `${fragment} should appear after index ${cursor}`).toBeGreaterThan(
      cursor,
    )
    cursor = next
  }
}
