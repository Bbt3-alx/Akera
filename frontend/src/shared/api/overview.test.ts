import { describe, expect, it } from 'vitest'
import { loadOverview } from './overview.ts'
import { buildCorrespondentOverview } from '../../features/correspondentCollection/viewModel.ts'
import type { CorrespondentTransaction } from '../../features/correspondentCollection/types.ts'

describe('overview pagination', () => {
  it('counts paid and legacy confirmed rows beyond page one using the server limit', async () => {
    const rows = Array.from({ length: 101 }, (_, i) => ({
      id: String(i), status: i < 50 ? 'pending' : i === 100 ? 'confirmed' : 'paid',
    })) as CorrespondentTransaction[]
    const { data } = await loadOverview(async (page) => ({
      data: rows.slice((page - 1) * 50, page * 50),
      pagination: { page, limit: 50, total: 101 },
    }), new AbortController().signal)
    const result = buildCorrespondentOverview({ correspondents: [], transactions: data, withdrawals: [] })
    expect(result.pendingTransactionCount).toBe(50)
    expect(result.paidTransactionCount).toBe(51)
  })

  it('rejects overlapping pages rather than publishing duplicate totals', async () => {
    await expect(loadOverview(async (page) => ({
      data: [{ id: 'same' }], pagination: { page, limit: 1, total: 2 },
    }), new AbortController().signal)).rejects.toThrow()
  })

  it('stops loading on a change of context', async () => {
    const controller = new AbortController()
    let calls = 0
    await expect(loadOverview(async (page) => {
      calls++
      controller.abort()
      return { data: [{ id: String(page) }], pagination: { page, limit: 1, total: 2 } }
    }, controller.signal)).rejects.toThrow()
    expect(calls).toBe(1)
  })
})
