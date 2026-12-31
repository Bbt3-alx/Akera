import { QueryClient } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { companyCashKeys } from '../companyCash/hooks.ts'
import { transactionKeys } from '../transactions/hooks.ts'
import { invalidatePayment } from './hooks.ts'

it('marks cash and trial balance stale only for the company that paid', async () => {
  const client = new QueryClient()
  for (const key of [companyCashKeys.current, transactionKeys.trialBalance]) {
    client.setQueryData(key('A'), 50_000_000)
    client.setQueryData(key('B'), 10_000_000)
  }
  await invalidatePayment(client, 'A')
  for (const key of [companyCashKeys.current, transactionKeys.trialBalance]) {
    expect(client.getQueryState(key('A'))?.isInvalidated).toBe(true)
    expect(client.getQueryState(key('B'))?.isInvalidated).toBe(false)
  }
  client.clear()
})
