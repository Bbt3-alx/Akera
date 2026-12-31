import { AppApiError } from '../../shared/api/types.ts'
import { createIdempotencyKey } from '../../shared/utils/idempotency.ts'
import type { RemoteAgentDepositPayload, RemoteAgentPayoutCreatePayload } from './types.ts'

export type SubmissionDetails =
  | Omit<RemoteAgentPayoutCreatePayload, 'transactionPin' | 'idempotencyKey'>
  | (Omit<RemoteAgentDepositPayload, 'transactionPin' | 'idempotencyKey'> & { groupId: string })

type Attempt = { key: string; fingerprint: string }
export type Submission = 'agent-deposit' | 'remote-payout'

export function readAttempt(slot: string): Attempt | null {
  const raw = localStorage.getItem(slot)
  if (raw === null) return null
  const value = JSON.parse(raw)
  if (typeof value?.key !== 'string' || !value.key ||
      typeof value.fingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(value.fingerprint)) {
    throw new Error('Reprise illisible')
  }
  return value
}

// Only the random key and a salted digest survive a reload. Never persist form values.
async function fingerprint(key: string, details: SubmissionDetails) {
  const bytes = new TextEncoder().encode(JSON.stringify([key, details]))
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function isDefiniteRejection(error: unknown) {
  return error instanceof AppApiError && error.statusCode >= 400 && error.statusCode < 500 &&
    ![408, 409, 425, 429].includes(error.statusCode)
}

function clearAttempt(slot: string, key: string) {
  if (readAttempt(slot)?.key === key) localStorage.removeItem(slot)
}

async function withSlotLock<T>(slot: string, action: () => Promise<T>) {
  if (!navigator.locks) return action()
  return navigator.locks.request(slot, { ifAvailable: true }, async lock =>
    lock ? action() : { state: 'busy' } as const,
  )
}

export function forgetAttempt(slot: string, key: string) {
  return withSlotLock(slot, async () => {
    clearAttempt(slot, key)
    return { state: 'cleared' } as const
  })
}

export async function submitOnce<T>(
  slot: string,
  kind: Submission,
  previous: Attempt | null,
  details: SubmissionDetails,
  send: (key: string) => Promise<T>,
) {
  const key = previous?.key ?? createIdempotencyKey(kind)
  const hash = await fingerprint(key, details)
  if (previous && hash !== previous.fingerprint) return { state: 'changed' } as const

  return withSlotLock(slot, async () => {
    // A second tab may have finished or started the same operation since rendering.
    if (readAttempt(slot)?.key !== previous?.key) return { state: 'stale' } as const
    if (!previous) localStorage.setItem(slot, JSON.stringify({ key, fingerprint: hash }))
    let result: T
    try {
      result = await send(key)
    } catch (error) {
      // A rejected PIN on a retry says nothing about the original transaction.
      if (!previous && isDefiniteRejection(error)) clearAttempt(slot, key)
      return { state: 'failed', error } as const
    }
    try {
      clearAttempt(slot, key)
    } catch {
      // A storage failure must not hide a successful response or its one-time code.
      return { state: 'success', result, retained: true } as const
    }
    return { state: 'success', result, retained: false } as const
  })
}
