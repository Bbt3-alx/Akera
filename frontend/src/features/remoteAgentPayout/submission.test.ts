import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppApiError } from '../../shared/api/types.ts'
import { forgetAttempt, readAttempt, submitOnce } from './submission.ts'

const slot = 'company.member.agent-deposit'
const deposit = { groupId: 'g1', amount: 500000, currency: 'FCFA', method: 'cash' } as const
const order = {
  assignedAgentGroupId: 'g1', amount: 20000000, currency: 'FCFA',
  beneficiaryName: 'Test', beneficiaryPhone: '70000000', note: 'Private',
} as const
const error = (statusCode: number) => new AppApiError({ statusCode, message: 'Failed' })

describe('remote agent submissions', () => {
  beforeEach(() => {
    const items = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => items.set(key, value),
      removeItem: (key: string) => items.delete(key),
    })
    vi.stubGlobal('navigator', {})
  })
  afterEach(() => { vi.unstubAllGlobals() })

  it('reuses the deposit key after a lost reply, then rotates it after confirmation', async () => {
    const send = vi.fn().mockRejectedValueOnce(error(0)).mockResolvedValue({ operationCode: 'DEP-1' })
    await submitOnce(slot, 'agent-deposit', null, deposit, send)
    const previous = readAttempt(slot)
    expect(previous?.key).toBeTruthy()
    expect(readAttempt('other.member.agent-deposit')).toBeNull()
    const retry = await submitOnce(slot, 'agent-deposit', previous, deposit, send)
    expect(retry).toMatchObject({ state: 'success', result: { operationCode: 'DEP-1' } })
    expect(readAttempt(slot)).toBeNull()
    await submitOnce(slot, 'agent-deposit', null, deposit, send)
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
    expect(send.mock.calls[2]).not.toEqual(send.mock.calls[0])
  })

  it('does not persist order fields or send a modified order on recovery', async () => {
    const send = vi.fn().mockRejectedValueOnce(error(503)).mockResolvedValue({ payout: { payoutCode: 'PA-1' } })
    await submitOnce(slot, 'remote-payout', null, order, send)
    const previous = readAttempt(slot)
    expect(previous).toEqual({ key: expect.any(String), fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) })
    expect(localStorage.getItem(slot)).not.toContain('Private')
    for (const change of [{ beneficiaryName: 'Other' }, { amount: 1 }, { note: '' }, { beneficiaryPhone: '' }]) {
      const result = await submitOnce(slot, 'remote-payout', previous, { ...order, ...change }, send)
      expect(result.state).toBe('changed')
    }
    expect(send).toHaveBeenCalledTimes(1)
    const retry = await submitOnce(slot, 'remote-payout', previous, order, send)
    expect(retry).toMatchObject({ state: 'success', result: { payout: { payoutCode: 'PA-1' } } })
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
    expect(readAttempt(slot)).toBeNull()
  })

  it('rejects a different deposit group and a stale tab without sending', async () => {
    const send = vi.fn().mockRejectedValue(error(408))
    await submitOnce(slot, 'agent-deposit', null, deposit, send)
    const previous = readAttempt(slot)
    const changed = { ...deposit, groupId: 'g2' }
    expect((await submitOnce(slot, 'agent-deposit', previous, changed, send)).state).toBe('changed')
    expect((await submitOnce(slot, 'agent-deposit', null, deposit, send)).state).toBe('stale')
    await forgetAttempt(slot, previous!.key)
    expect((await submitOnce(slot, 'agent-deposit', previous, deposit, send)).state).toBe('stale')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('clears a first refusal but retains an uncertain attempt after a rejected PIN', async () => {
    const send = vi.fn().mockRejectedValueOnce(error(400)).mockRejectedValueOnce(error(0)).mockRejectedValue(error(403))
    await submitOnce(slot, 'agent-deposit', null, deposit, send)
    expect(readAttempt(slot)).toBeNull()
    await submitOnce(slot, 'agent-deposit', null, deposit, send)
    const previous = readAttempt(slot)
    await submitOnce(slot, 'agent-deposit', previous, deposit, send)
    expect(readAttempt(slot)).toEqual(previous)
    expect(previous).not.toBeNull()
  })

  it('does not send when storage cannot save the retry key', async () => {
    const send = vi.fn()
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('Storage blocked') })
    await expect(submitOnce(slot, 'agent-deposit', null, deposit, send)).rejects.toThrow('Storage blocked')
    expect(send).not.toHaveBeenCalled()
  })
})
