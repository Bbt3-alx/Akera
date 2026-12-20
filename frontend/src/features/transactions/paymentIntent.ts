import { useEffect, useState } from 'react'
import { useMe } from '../auth/hooks.ts'
import { useCompaniesStore } from '../companies/store.ts'
import {
  definiteRefusal, parse, save, slotFor, snapshot, useSnapshot, type Intent, type Scope,
} from '../../shared/financial/intentStore.ts'
import type { PayTransactionResponse, Transaction } from './types.ts'

// Payment has its own durable business identity. The only request input
// is the code. The immutable transaction id binds it to the selected record.
export function usePaymentIntent(target?: Transaction) {
  const user = useMe().data?.user.id ?? ''
  const company = useCompaniesStore(state => state.activeCompanyId) ?? ''
  const scope: Scope = { user, company, kind: 'payment' }
  const slot = slotFor(scope, target?.transactionCode)
  const raw = useSnapshot(slot)
  // Clearing a marker in another tab does not update this tab's cached
  // transaction. Keep a stale pending view locked until its own GET succeeds.
  const [remote, setRemote] = useState<{ slot: string; previous: string }>()
  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === slot && event.oldValue && event.newValue === null) {
        setRemote({ slot, previous: event.oldValue })
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [slot])
  const stale = remote?.slot === slot && target?.status === 'pending' ? remote.previous : null
  const record = parse(raw ?? stale, scope)
  const id = target?.id ?? target?._id
  const uncertain = !!target && (raw !== null || stale !== null)
  const valid = !!target && !!user && company === target.company &&
    (!uncertain || (record?.key === target.transactionCode && record.fingerprint === id))

  async function execute(verify: boolean, send: () => Promise<PayTransactionResponse>) {
    if (!target || !id || !valid || snapshot(slot) !== raw || (verify && !record)) {
      throw Error('Contexte de paiement modifié. Vérifiez la transaction.')
    }
    const attempt: Intent = {
      ...scope, id: record?.id ?? crypto.randomUUID(), fingerprint: id, key: target.transactionCode,
      reference: target.transactionCode, state: 'submitting', createdAt: record?.createdAt ?? Date.now(),
      attempt: verify ? record?.attempt : crypto.randomUUID(),
    }
    try {
      // Persist before starting the POST. A crash here requires a status
      // lookup even if the server never received the payment.
      if (!verify) save(slot, { ...attempt, state: 'submitting' })
    } catch {
      throw Error('Stockage indisponible. Aucun paiement envoyé.')
    }

    function finish(state: 'unknown' | 'resolved') {
      const latest = parse(snapshot(slot), scope)
      if (latest?.id !== attempt.id || (state === 'unknown' && latest.attempt !== attempt.attempt)) return
      save(slot, state === 'resolved' ? null : { ...attempt, state: 'unknown' })
    }

    try {
      const response = await send()
      const { receipt, transaction } = response
      if (transaction.status === 'completed' && receipt && (
        receipt.company !== company || receipt.transaction !== id || !receipt.id || !receipt.receiptNumber
      )) {
        throw Error('Le reçu ne correspond pas à la transaction.')
      }
      finish(['pending', 'processing'].includes(transaction.status) ? 'unknown' : 'resolved')
      return response
    } catch (error) {
      if (!record && definiteRefusal(error)) {
        if (parse(snapshot(slot), scope)?.attempt === attempt.attempt) finish('resolved')
      } else {
        finish('unknown')
      }
      throw error
    }
  }

  return { uncertain, valid, execute }
}

export function unresolvedPayments(company: string, user: string) {
  const scope: Scope = { company, user, kind: 'payment' }
  try {
    const items: string[] = []
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith('akera.intent.v1.')) continue
      const value = parse(snapshot(key), scope)
      if (value && key === slotFor(scope, value.key) && /^[A-Za-z0-9_-]{1,100}$/.test(value.key)) {
        items.push(value.key)
      }
    }
    return items
  } catch {
    return []
  }
}
