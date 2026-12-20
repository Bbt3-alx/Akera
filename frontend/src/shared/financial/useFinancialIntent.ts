import { useRef, useState } from 'react'
import { useMe } from '../../features/auth/hooks.ts'
import { useCompaniesStore } from '../../features/companies/store.ts'
import { http } from '../api/http.ts'
import { AppApiError, type ApiResponse } from '../api/types.ts'
import { useCompanyMutation } from '../api/useCompanyMutation.ts'
import {
  definiteRefusal, fingerprint, isExpired, parse, save, scopedKey, slotFor, snapshot, useExpired,
  useSnapshot, type CreationKind, type Intent,
} from './intentStore.ts'

const endpoints = {
  transaction: '/transactions/intent',
  collection: '/correspondent-collections/intent',
  withdrawal: '/correspondent-deliveries/intent',
}

type Status = 'draft' | 'submitting' | 'unknown' | 'reconciling' | 'confirmed' | 'rejected'
type Source = 'submit' | 'verify'
type Options<T> = {
  reference: (result: T) => string | null | undefined
  onConfirmed?: (result: T, source: Source) => void
}

const unavailable = 'Le stockage sécurisé de la référence est indisponible. Aucun nouvel envoi autorisé.'
const mismatch = 'Les données diffèrent. Ressaisissez les données initiales ou vérifiez le statut.'
const changed = 'Une autre fenêtre a modifié cette opération. Vérifiez son statut.'

// One outstanding creation per actor, company and operation type. A lock is
// held only across the local compare-and-write, never across an HTTP request.
function exclusive<T>(slot: string, task: () => T) {
  return navigator.locks.request(slot, task)
}

export function useFinancialIntent<T>(kind: CreationKind, options: Options<T>) {
  const company = useCompaniesStore(state => state.activeCompanyId) ?? ''
  const user = useMe().data?.user.id ?? ''
  const scope = { kind, company, user }
  const slot = slotFor(scope)
  const raw = useSnapshot(slot)
  const record = parse(raw, scope)
  const invalid = raw !== null && !record
  const expired = useExpired(record?.createdAt)
  const [local, setLocal] = useState<{
    slot: string
    id?: string
    phase?: Status
    message?: string
    result?: T
    missing?: boolean
  }>()
  const current = local?.slot === slot ? local : undefined
  const result = record && current?.id === record.id ? current.result : undefined
  const busy = current?.phase === 'submitting' || current?.phase === 'reconciling'
  const status: Status = busy ? current.phase! : result ? 'confirmed' : raw !== null ? 'unknown' :
    current?.phase === 'rejected' ? 'rejected' : 'draft'
  const running = useRef(false)
  const lookup = useCompanyMutation({
    mutationFn: async (key: string) => {
      const response = await http.get<unknown, ApiResponse<T | { transaction: T }>>(endpoints[kind], {
        headers: { 'Idempotency-Key': key },
      })
      if (!response.success) throw Error('Lookup failed')
      return kind === 'transaction' ? (response.data as { transaction: T }).transaction : response.data as T
    },
  })

  const close = useCompanyMutation({
    mutationFn: async (key: string) => http.post<unknown, ApiResponse<{ closed: boolean; intentId: string }>>(
      endpoints[kind] + '/close', { confirm: true }, { headers: { 'Idempotency-Key': key } },
    ),
  })

  async function confirm(intent: Intent, value: T, source: Source) {
    const reference = options.reference(value)
    const target = value as { company?: string; createdBy?: string }
    if (!reference || (target.company && target.company !== company) ||
        (target.createdBy && target.createdBy !== user)) throw Error('Unexpected financial result')
    const accepted = await exclusive(slot, () => {
      const latest = parse(snapshot(slot), scope)
      if (!latest || latest.id !== intent.id || latest.key !== intent.key ||
          latest.fingerprint !== intent.fingerprint) return false
      save(slot, { ...intent, state: 'confirmed', reference })
      return true
    })
    if (!accepted) {
      setLocal({ slot, message: changed })
      return
    }
    setLocal({ slot, id: intent.id, result: value })
    options.onConfirmed?.(value, source)
  }

  async function submit(payload: object, send: (key: string) => Promise<T>) {
    if (running.current || busy || result || invalid || expired || record?.state === 'confirmed') return
    running.current = true
    setLocal({ slot, phase: 'submitting' })
    try {
      if (!company || !user) throw Error('Missing scope')
      const id = record?.id ?? crypto.randomUUID()
      const [hash, key] = await Promise.all([fingerprint(kind, id, payload), scopedKey(scope, id)])
      if (record && (key !== record.key || hash !== record.fingerprint)) {
        setLocal({ slot, message: mismatch })
        return
      }
      const intent: Intent = {
        ...scope, id, key, fingerprint: hash, attempt: crypto.randomUUID(),
        createdAt: record?.createdAt ?? Date.now(), state: 'submitting',
      }
      const acquired = await exclusive(slot, () => {
        if (snapshot(slot) !== raw || isExpired(intent.createdAt)) return false
        save(slot, intent)
        return true
      })
      if (!acquired) {
        setLocal({ slot, message: changed })
        return
      }

      try {
        const value = await send(key)
        await confirm(intent, value, 'submit')
      } catch (error) {
        const rejected = !record && definiteRefusal(error)
        await exclusive(slot, () => {
          const latest = parse(snapshot(slot), scope)
          // A refusal only settles this dispatch. A different tab may already
          // have used the same intent and be waiting for its own response.
          if (latest?.id !== id || latest.attempt !== intent.attempt || latest.state !== 'submitting') return
          save(slot, rejected ? null : { ...intent, state: 'unknown' })
        })
        setLocal({
          slot, phase: rejected ? 'rejected' : 'unknown',
          message: rejected && error instanceof Error ? error.message : undefined,
        })
      }
    } catch {
      setLocal({ slot, message: unavailable })
    } finally {
      running.current = false
    }
  }

  // An explicit retry may be the first request to reach the server.
  // Only a positively identified existing result may reuse its original terms.
  async function hasRecordedResult() {
    if (!record || running.current || busy || snapshot(slot) !== raw ||
        await scopedKey(scope, record.id) !== record.key) throw Error('Intent changed')
    try {
      const value = await lookup.mutateAsync(record.key)
      const target = value as { company?: string; createdBy?: string }
      if (snapshot(slot) !== raw || !options.reference(value) ||
          (target.company && target.company !== company) ||
          (target.createdBy && target.createdBy !== user)) throw Error('Unexpected financial result')
      return true
    } catch (error) {
      if (error instanceof AppApiError && error.statusCode === 404 && snapshot(slot) === raw) return false
      throw error
    }
  }

  async function verify() {
    if (!record || running.current || busy) return
    running.current = true
    setLocal({ slot, phase: 'reconciling' })
    try {
      if (await scopedKey(scope, record.id) !== record.key) {
        setLocal({ slot, message: 'Référence locale incohérente. Contactez un gestionnaire.' })
        return
      }
      const value = await lookup.mutateAsync(record.key)
      await confirm(record, value, 'verify')
    } catch (error) {
      const missing = error instanceof AppApiError && error.statusCode === 404
      setLocal({ slot, id: record.id, missing, message: missing
        ? 'Opération introuvable pour le moment. Elle peut encore être en cours.'
        : 'Vérification indisponible. Conservez cette référence et vérifiez à nouveau.' })
    } finally {
      running.current = false
    }
  }

  const canClose = !!record && record.state !== 'confirmed' && expired &&
    !!current?.missing && current.id === record.id && !busy

  async function closeAttempt() {
    if (running.current || !canClose || !record || snapshot(slot) !== raw) return
    running.current = true
    setLocal({ slot, phase: 'reconciling' })
    try {
      if (await scopedKey(scope, record.id) !== record.key) throw Error('Invalid scope')
      const response = await close.mutateAsync(record.key)
      if (!response.success || response.data.closed !== true || response.data.intentId !== record.id) {
        throw Error('Unconfirmed closure')
      }
      await exclusive(slot, () => {
        if (snapshot(slot) !== raw) throw Error('Context changed')
        save(slot, null)
      })
      setLocal({ slot, phase: 'rejected', message: 'Tentative clôturée sans mouvement. Vous pouvez créer une nouvelle opération.' })
    } catch {
      setLocal({ slot, message: 'Clôture non confirmée. Vérifiez de nouveau le statut avant de poursuivre.' })
    } finally {
      running.current = false
    }
  }

  async function newOperation() {
    if (!result || running.current || !record) return
    running.current = true
    try {
      await exclusive(slot, () => {
        if (snapshot(slot) === raw) save(slot, null)
      })
      setLocal(undefined)
    } catch {
      setLocal({ slot, message: unavailable })
    } finally {
      running.current = false
    }
  }

  return {
    status, result, busy, submit, verify, hasRecordedResult, newOperation, canClose, closeAttempt,
    unresolved: status === 'unknown' || status === 'reconciling' || (status === 'submitting' && !!record),
    blocked: invalid || expired || record?.state === 'confirmed',
    reference: result ? options.reference(result) : undefined,
    createdAt: record?.createdAt,
    message: invalid ? 'Référence locale illisible ou stockage inaccessible. Contactez un gestionnaire.' :
      expired && !result ? ['Délai de réessai expiré. Vérifiez le statut ou contactez un gestionnaire.', current?.message].join(' ') : current?.message,
  }
}
