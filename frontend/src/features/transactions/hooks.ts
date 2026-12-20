import {
  useIsMutating,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'

import { useCompanyMutation } from '../../shared/api/useCompanyMutation.ts'
import { useMe } from '../auth/hooks.ts'
import type { AuthRole } from '../auth/types.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { invalidateCompanyDashboard } from '../dashboard/hooks.ts'
import {
  cancelTransaction,
  createTransaction,
  downloadReceipt,
  getPaymentStatus,
  getTransactionByCode,
  listTransactions,
  payTransaction,
  reverseTransaction,
  type ListTransactionsScope,
} from './api.ts'
import { usePaymentIntent } from './paymentIntent.ts'
import type {
  CancelTransactionPayload,
  CreateTransactionPayload,
  ListTransactionsParams,
  PayTransactionResponse,
  ReverseTransactionPayload,
  Transaction,
} from './types.ts'

type ActiveCompanyId = string | null | undefined
type CompanyTransactionReadRole = Extract<AuthRole, 'manager' | 'employee'>

export type TransactionAction =
  | { kind: 'pay' }
  | { kind: 'cancel'; payload?: CancelTransactionPayload }
  | { kind: 'reverse'; payload: ReverseTransactionPayload }

export const transactionKeys = {
  all: (activeCompanyId: ActiveCompanyId) =>
    ['transactions', activeCompanyId] as const,
  lists: (activeCompanyId: ActiveCompanyId) =>
    [...transactionKeys.all(activeCompanyId), 'list'] as const,
  list: (
    activeCompanyId: ActiveCompanyId,
    scope: ListTransactionsScope | undefined,
    params?: ListTransactionsParams,
  ) => [...transactionKeys.lists(activeCompanyId), scope, params ?? {}] as const,
  detail: (activeCompanyId: ActiveCompanyId, transactionCode: string) =>
    [...transactionKeys.all(activeCompanyId), 'detail', transactionCode] as const,
  trialBalance: (activeCompanyId: ActiveCompanyId) =>
    [...transactionKeys.all(activeCompanyId), 'trialBalance'] as const,
}

export function useTransactions(params?: ListTransactionsParams, view?: readonly unknown[]) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const { data: me, isLoading: isMeLoading } = useMe()
  const activeRole = me?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )?.role
  const listScope = getTransactionListScope(activeRole)

  return useQuery({
    queryKey: [...transactionKeys.list(activeCompanyId, listScope, params), ...(view ?? [])],
    ...(params?.history && { retry: (count: number, error: Error) =>
      count < 1 && !('statusCode' in error && error.statusCode === 409) }),
    queryFn: () => listTransactions(params, listScope ?? 'company'),
    enabled: Boolean(activeCompanyId && listScope && !isMeLoading),
  })
}

export function useTransactionByCode(transactionCode?: string) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const enabled = Boolean(activeCompanyId && transactionCode)

  return useQuery({
    queryKey: transactionKeys.detail(activeCompanyId, transactionCode ?? ''),
    queryFn: () => getTransactionByCode(transactionCode ?? ''),
    // Validate both fresh responses and cached entries before exposing them to either page.
    select: record => {
      if (record.company !== activeCompanyId || record.transactionCode !== transactionCode) {
        throw new Error('La transaction ne correspond pas au code ou à l’entreprise sélectionnée.')
      }
      return record
    },
    enabled,
  })
}

export function useCreateTransaction() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: (payload: CreateTransactionPayload) => createTransaction(payload),
    onSuccess: async () => {
      await Promise.all([
        invalidateTransactionLists(queryClient, activeCompanyId),
        invalidateCompanyDashboard(queryClient, activeCompanyId),
      ])
    },
  })
}

type Request = TransactionAction | { kind: 'verify' }

export function useTransactionAction(transaction: Transaction) {
  const payment = usePaymentIntent(transaction)
  const queryClient = useQueryClient()
  const { company, transactionCode } = transaction
  const mutationKey = transactionKeys.detail(company, transactionCode)
  const pending = useIsMutating({ mutationKey }) > 0
  const mutation = useCompanyMutation({
    mutationKey,
    mutationFn: (action: Request) => {
      const send = () => performAction(transaction, action)
      return action.kind === 'pay' || action.kind === 'verify'
        ? payment.execute(action.kind === 'verify', send)
        : send()
    },
    onSuccess: async result => {
      // Discard a pending detail read before installing the confirmed status.
      await queryClient.cancelQueries({ queryKey: mutationKey })
      queryClient.setQueryData(mutationKey, result.receipt
        ? { ...result.transaction, receipt: result.receipt }
        : result.transaction)
      await Promise.all([
        invalidateTransactionLists(queryClient, company),
        invalidateCompanyDashboard(queryClient, company),
      ])
    },
  })

  const retryable = payment.uncertain && mutation.variables?.kind === 'verify' &&
    mutation.isSuccess && mutation.data.transaction.status === 'pending'

  function submit(action: Request) {
    // Read synchronously, including after remount or before the next React render.
    if (queryClient.isMutating({ mutationKey })) return
    if (useCompaniesStore.getState().activeCompanyId !== company) return
    if (payment.uncertain && action.kind !== 'verify' && !(action.kind === 'pay' && retryable)) return
    mutation.mutate(action)
  }

  return { mutation, pending, submit, payment, retryable }
}

async function performAction(
  target: Transaction,
  action: Request,
): Promise<PayTransactionResponse> {
  const { transactionCode } = target
  let response: PayTransactionResponse
  switch (action.kind) {
    case 'verify':
      response = await getPaymentStatus(transactionCode)
      break
    case 'pay':
      response = await payTransaction(transactionCode)
      break
    case 'cancel':
      response = { transaction: await cancelTransaction(transactionCode, action.payload) }
      break
    case 'reverse':
      response = { transaction: await reverseTransaction(transactionCode, action.payload) }
      break
  }

  const { transaction } = response
  const expectedStatus = action.kind === 'verify' ? transaction.status :
    { pay: 'completed', cancel: 'canceled', reverse: 'reversed' }[action.kind]
  if (
    transaction.company !== target.company ||
    transaction.transactionCode !== transactionCode ||
    (transaction.id ?? transaction._id) !== (target.id ?? target._id) ||
    transaction.status !== expectedStatus
  ) {
    throw new Error('Réponse incohérente. Vérifiez la transaction avant de poursuivre.')
  }
  return response
}

export function useDownloadReceipt() {
  return useCompanyMutation({
    mutationFn: downloadReceipt,
  })
}

async function invalidateTransactionLists(
  queryClient: QueryClient,
  activeCompanyId: ActiveCompanyId,
) {
  if (!activeCompanyId) {
    return
  }

  await queryClient.invalidateQueries({
    queryKey: transactionKeys.lists(activeCompanyId),
  })
}

function getTransactionListScope(
  role: AuthRole | undefined,
): ListTransactionsScope | undefined {
  if (role === 'partner') {
    return 'mine'
  }

  if (isCompanyTransactionReadRole(role)) {
    return 'company'
  }

  return undefined
}

function isCompanyTransactionReadRole(
  role: AuthRole | undefined,
): role is CompanyTransactionReadRole {
  return role === 'manager' || role === 'employee'
}
