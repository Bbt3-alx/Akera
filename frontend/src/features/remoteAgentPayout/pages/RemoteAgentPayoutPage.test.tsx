// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RemoteAgentPayoutPage } from './RemoteAgentPayoutPage.tsx'

const mocks = vi.hoisted(() => ({
  role: 'employee',
  lookup: vi.fn(),
  pay: vi.fn(),
  list: vi.fn(),
}))
vi.mock('../../auth/hooks.ts', () => ({
  useMe: () => ({ data: { memberships: [{
    membershipId: 'employee-1', companyId: 'demo', status: 'active', role: mocks.role,
  }] } }),
}))
vi.mock('../../companies/store.ts', () => ({ useCompaniesStore: () => 'demo' }))
vi.mock('../../security/hooks.ts', () => ({
  useTransactionPinStatus: () => ({ data: { configured: true } }),
}))
vi.mock('../hooks.ts', () => {
  const group = {
    id: 'group-1', name: 'Bamako', members: [], balance: 100000, status: 'active',
    currentMemberPermissions: ['remote_payout:pay', 'remote_payout:deposit'],
  }
  return {
    useRemoteAgentGroups: () => ({ data: { data: [group] } }),
    useMyRemoteAgentGroups: () => ({ data: { data: [
      group, { ...group, id: 'group-2', name: 'Sikasso', currentMemberPermissions: ['remote_payout:view'] },
    ] } }),
    useRemoteAgentOperations: () => ({}),
    useRemoteAgentPayouts: mocks.list,
    useLookupRemoteAgentPayout: () => ({ mutateAsync: mocks.lookup, reset: vi.fn() }),
    usePayRemoteAgentPayout: () => ({ mutateAsync: mocks.pay, reset: vi.fn() }),
    useRecordRemoteAgentGroupDeposit: () => ({}),
  }
})

function page(tab: string) {
  return (
    <MemoryRouter initialEntries={['/app/remote-agent-payout?tab=' + tab]}>
      <RemoteAgentPayoutPage />
    </MemoryRouter>
  )
}

afterEach(() => {
  mocks.role = 'employee'
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('remote agent workspace', () => {
  it('uses the full order count per status even if only one record was returned', () => {
    mocks.role = 'manager'
    mocks.list.mockImplementation(({ status }) => ({
      data: { data: [{}], pagination: { total: status === 'pending' ? 58 : 2 } },
    }))
    const html = renderToString(page('overview'))
    expect(html).toContain('>58<')
    expect(mocks.list).toHaveBeenCalledWith({ status: 'pending', page: 1, limit: 1 })
  })

  it('does not substitute zero when totals are unavailable', () => {
    mocks.role = 'manager'
    mocks.list.mockReturnValue({ error: new Error('Indisponible') })
    const html = renderToString(page('overview'))
    expect(html).toContain('Synthèse indisponible')
    expect(html).not.toContain('Ordres en attente')
  })

  it('only offers groups with deposit permission', () => {
    const html = renderToString(page('record-deposit'))
    expect(html).toContain('Bamako')
    expect(html).not.toContain('Sikasso')
  })

  it('clears the reviewed order and PIN on code edits and on dismissed confirmation', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('confirm', vi.fn(() => false))
    const node = document.createElement('div')
    document.body.append(node)
    const root = createRoot(node)
    const change = (name: string, value: string) => act(() => {
      const input = node.querySelector('input[name=' + name + ']')
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input!.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const submit = (index: number) => act(async () => {
      node.querySelectorAll('form')[index].requestSubmit()
    })
    const pin = () => node.querySelector<HTMLInputElement>('input[type=password]')
    mocks.lookup.mockResolvedValue({
      status: 'pending', payoutCode: 'PA-100', amount: 80000, currency: 'FCFA',
      beneficiaryName: 'Awa', assignedAgentGroup: 'group-1',
    })
    try {
      await act(async () => root.render(page('pay-beneficiary')))
      await change('beneficiaryCode', 'TEST1234')
      await submit(0)
      await change('transactionPin', '123456')
      await change('beneficiaryCode', 'TEST4321')
      expect(pin()).toBeNull()
      expect(node.textContent).not.toContain('Awa')
      await submit(0)
      expect(pin()?.value).toBe('')
      await change('transactionPin', '654321')
      await submit(1)
      expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Awa'))
      expect(pin()?.value).toBe('')
      expect(mocks.pay).not.toHaveBeenCalled()
    } finally {
      await act(async () => root.unmount())
      node.remove()
    }
  })
})
