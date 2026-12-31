import { useEffect } from 'react'
import { create } from 'zustand'
import { slotFor, snapshot, useSnapshot } from '../../shared/financial/intentStore.ts'
import type { Membership } from '../auth/types.ts'
import type { TransactionCurrency } from './types.ts'

type UnsentDraft = {
  user: string
  company: string
  membershipId: string
  inputAmount: number
  inputCurrency: TransactionCurrency
}

// Never persisted, never broadcast. This is deliberately separate from R08.
// Only explicitly listed values survive a timeout in this same tab.
const useDraft = create<{ value?: UnsentDraft }>(() => ({}))
const draftSlot = (user: string, company: string) => slotFor({ user, company, kind: 'transaction' })

export function discardDraft() {
  useDraft.setState({ value: undefined })
}

export function rememberDraft(user: string, membership: Membership, inputAmount: number, inputCurrency: TransactionCurrency) {
  const company = membership.companyId
  if (!user || !company || !membership.membershipId || membership.role !== 'partner' || membership.status !== 'active' ||
      !Number.isFinite(inputAmount) || inputAmount <= 0 || !['GNF', 'FCFA'].includes(inputCurrency) ||
      snapshot(draftSlot(user, company)) !== null) return
  useDraft.setState({ value: { user, company, membershipId: membership.membershipId, inputAmount, inputCurrency } })
}

function matches(value: UnsentDraft, user?: string, membership?: Membership) {
  return user === value.user && membership?.status === 'active' && membership.role === 'partner' &&
    membership.companyId === value.company && membership.membershipId === value.membershipId
}

export function validateDraft(user: string, memberships: Membership[]) {
  const value = useDraft.getState().value
  if (value && !memberships.some(membership => matches(value, user, membership))) discardDraft()
}

export function useSessionDraft(user?: string, membership?: Membership) {
  const value = useDraft(state => state.value)
  const intent = useSnapshot(draftSlot(user ?? '', membership?.companyId ?? ''))
  const allowed = value && matches(value, user, membership) && intent === null
  useEffect(() => {
    if (value && user && !allowed && useDraft.getState().value === value) discardDraft()
  }, [value, user, allowed])
  return allowed ? value : undefined
}
