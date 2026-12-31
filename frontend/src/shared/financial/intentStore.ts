import { useSyncExternalStore } from 'react'
import { AppApiError } from '../api/types.ts'

export type CreationKind = 'transaction' | 'collection' | 'withdrawal'
export type Scope = {
  company: string
  user: string
  kind: CreationKind | 'payment'
}

export type Intent = Scope & {
  id: string
  key: string
  attempt?: string
  fingerprint: string
  createdAt: number
  state: 'submitting' | 'unknown' | 'confirmed'
  reference?: string
}

const retryWindow = 30 * 24 * 60 * 60 * 1000

export function isExpired(createdAt?: number) {
  if (createdAt === undefined) return false
  const age = Date.now() - createdAt
  return age >= retryWindow || age < 0
}

function subscribeClock(notify: () => void) {
  const timer = window.setInterval(notify, 60_000)
  window.addEventListener('focus', notify)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener('focus', notify)
  }
}

// Keep long-lived tabs in sync with the clock. Submission also checks the
// exact deadline inside the reservation, including when timers were throttled.
export function useExpired(createdAt?: number) {
  return useSyncExternalStore(subscribeClock, () => isExpired(createdAt), () => false)
}
const changeEvent = 'akera:intent-change'
const inaccessible = 'storage-unavailable'

export function slotFor(scope: Scope, target?: string) {
  return 'akera.intent.v1.' + JSON.stringify([scope.company, scope.user, scope.kind, target])
}

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify)
  window.addEventListener(changeEvent, notify)
  return () => {
    window.removeEventListener('storage', notify)
    window.removeEventListener(changeEvent, notify)
  }
}

export function snapshot(slot: string) {
  try {
    return window.localStorage.getItem(slot)
  } catch {
    return inaccessible
  }
}

export function useSnapshot(slot: string) {
  return useSyncExternalStore(subscribe, () => snapshot(slot), () => null)
}

export function save(slot: string, value: Intent | null) {
  const serialized = value && JSON.stringify(value)
  if (serialized) window.localStorage.setItem(slot, serialized)
  else window.localStorage.removeItem(slot)
  if (snapshot(slot) !== serialized) throw Error('Storage unavailable')
  window.dispatchEvent(new Event(changeEvent))
}

export function parse(raw: string | null, scope: Scope): Intent | undefined {
  if (!raw) return
  try {
    const v = JSON.parse(raw)
    if (v.company !== scope.company || v.user !== scope.user || v.kind !== scope.kind ||
      typeof v.id !== 'string' || !/^[a-f0-9-]{36}$/.test(v.id) ||
      typeof v.key !== 'string' || typeof v.fingerprint !== 'string' ||
      !Number.isSafeInteger(v.createdAt) || v.createdAt <= 0 ||
      !['submitting', 'unknown', 'confirmed'].includes(v.state) ||
      (v.reference !== undefined && typeof v.reference !== 'string')) return
    if (scope.kind !== 'payment' && (
      !/^r08\.[0-9a-f-]{36}\.[a-f0-9]{64}$/.test(v.key) ||
      !/^[a-f0-9]{64}$/.test(v.fingerprint)
    )) return
    return {
      ...scope, id: v.id, key: v.key, fingerprint: v.fingerprint,
      state: v.state, createdAt: v.createdAt, reference: v.reference,
      attempt: typeof v.attempt === 'string' ? v.attempt : undefined,
    }
  } catch {
    return
  }
}

async function sha256(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function scopedKey(scope: Scope, id: string) {
  return sha256([scope.company, scope.user, scope.kind, id]).then(hash => 'r08.' + id + '.' + hash)
}

// Hash only input fields. Never include the PIN, a credential or the server's live rate.
const fields = {
  transaction: ['inputAmount', 'inputCurrency', 'beneficiaryName', 'description'],
  collection: ['correspondentMembershipId', 'inputAmount', 'inputCurrency', 'inputSide',
    'amount', 'currency', 'beneficiaryName', 'beneficiaryPhone', 'note'],
  withdrawal: ['correspondentMembershipId', 'amount', 'currency', 'beneficiaryName', 'beneficiaryPhone', 'note'],
}

export function fingerprint(kind: CreationKind, id: string, payload: object) {
  return sha256([id, ...fields[kind].map(field => {
    const value: unknown = Reflect.get(payload, field)
    return typeof value === 'string' ? value.trim() || null : value ?? null
  })])
}

// Only a definitive first refusal may release an identity. A later 4xx cannot
// disprove a previous commit that lost its response.
export function definiteRefusal(error: unknown) {
  return error instanceof AppApiError && error.statusCode !== 429 && (
    ['COMPANY_OPERATION_OFFLINE', 'COMPANY_CONTEXT_CHANGED'].includes(error.errorCode ?? '') ||
    [400, 403, 422].includes(error.statusCode) ||
    ['INVALID_PIN', 'PIN_NOT_CONFIGURED', 'INSUFFICIENT_COMPANY_BALANCE',
      'INSUFFICIENT_BALANCE', 'EXCHANGE_RATE_NOT_CONFIGURED', 'FINANCIAL_TERMS_CHANGED'].includes(error.errorCode ?? '')
  )
}
