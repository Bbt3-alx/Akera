import { useQueryClient } from '@tanstack/react-query'
import { useReadQuery } from '../../shared/api/useReadQuery.ts'
import { useFinancialIntent } from '../../shared/financial/useFinancialIntent.ts'
import { useCompanyMutation } from '../../shared/api/useCompanyMutation.ts'

import { getWithdrawalReference, isConnectivityError } from './viewModel.ts'
import { invalidateCompanyDashboard } from '../dashboard/hooks.ts'
import { loadOverview } from '../../shared/api/overview.ts'
import { companyCashKeys } from '../companyCash/hooks.ts'
import { transactionKeys } from '../transactions/hooks.ts'
import { useCompaniesStore } from '../companies/store.ts'
import {
  cancelCorrespondentTransaction,
  cancelCorrespondentTransactionById,
  cancelCorrespondentWithdrawal,
  cancelCorrespondentWithdrawalById,
  confirmCorrespondentWithdrawal,
  confirmCorrespondentWithdrawalById,
  createCorrespondentTransaction,
  createCorrespondentWithdrawal,
  getCorrespondentTransaction,
  getCorrespondentWithdrawal,
  approveCorrespondentModificationRequest,
  listCorrespondentTransactions,
  listCorrespondentModificationRequests,
  listCorrespondentWithdrawals,
  listCorrespondents,
  payCorrespondentTransactionByCode,
  payCorrespondentTransactionById,
  rejectCorrespondentModificationRequest,
  requestCorrespondentTransactionModification,
  requestCorrespondentWithdrawalModification,
} from './api.ts'
import type {
  CancelCorrespondentTransactionPayload,
  CancelCorrespondentWithdrawalPayload,
  ConfirmCorrespondentWithdrawalPayload,
  CorrespondentModificationDecisionPayload,
  CorrespondentModificationRequestPayload,
  CorrespondentListParams,
  CorrespondentSelectorParams,
  PayCorrespondentTransactionPayload,
} from './types.ts'

type ActiveCompanyId = string | null | undefined

type CodeMutationVariables<TPayload> = {
  code: string
  payload: TPayload
}

type IdMutationVariables<TPayload> = {
  id: string
  payload: TPayload
}

export const correspondentCollectionKeys = {
  all: (activeCompanyId: ActiveCompanyId) =>
    ['correspondentCollection', activeCompanyId] as const,
  correspondents: (
    activeCompanyId: ActiveCompanyId,
    params?: CorrespondentSelectorParams,
  ) =>
    [
      ...correspondentCollectionKeys.all(activeCompanyId),
      'correspondents',
      params ?? {},
    ] as const,
  transactions: (activeCompanyId: ActiveCompanyId) =>
    [...correspondentCollectionKeys.all(activeCompanyId), 'transactions'] as const,
  transactionList: (
    activeCompanyId: ActiveCompanyId,
    params?: CorrespondentListParams,
  ) =>
    [
      ...correspondentCollectionKeys.transactions(activeCompanyId),
      params ?? {},
    ] as const,
  transactionDetail: (activeCompanyId: ActiveCompanyId, code: string) =>
    [
      ...correspondentCollectionKeys.transactions(activeCompanyId),
      'detail',
      code,
    ] as const,
  withdrawals: (activeCompanyId: ActiveCompanyId) =>
    [...correspondentCollectionKeys.all(activeCompanyId), 'withdrawals'] as const,
  withdrawalList: (
    activeCompanyId: ActiveCompanyId,
    params?: CorrespondentListParams,
  ) =>
    [
      ...correspondentCollectionKeys.withdrawals(activeCompanyId),
      params ?? {},
    ] as const,
  withdrawalDetail: (activeCompanyId: ActiveCompanyId, code: string) =>
    [
      ...correspondentCollectionKeys.withdrawals(activeCompanyId),
      'detail',
      code,
    ] as const,
  modificationRequests: (
    activeCompanyId: ActiveCompanyId,
    params?: CorrespondentListParams,
  ) =>
    [
      ...correspondentCollectionKeys.all(activeCompanyId),
      'modificationRequests',
      params ?? {},
    ] as const,
}

export function useCorrespondents(
  params?: CorrespondentSelectorParams,
  enabled = true,
  scope?: string,
) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useReadQuery({
    queryKey: [...correspondentCollectionKeys.correspondents(activeCompanyId, params), scope],
    queryFn: () => listCorrespondents(params),
    enabled: Boolean(activeCompanyId && enabled),
  })
}

export function useCorrespondentTransactions(
  params?: CorrespondentListParams,
  enabled = true,
  overview = false,
  scope?: string,
) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const key = correspondentCollectionKeys.transactionList(activeCompanyId, params)

  return useReadQuery({
    queryKey: overview ? [...key, 'overview', scope] : [...key, scope],
    queryFn: ({ signal }) => overview
      ? loadOverview((page) => listCorrespondentTransactions({ ...params, page, limit: 100 }), signal)
      : listCorrespondentTransactions(params),
    enabled: Boolean(activeCompanyId && enabled),
  })
}

export function useCorrespondentTransaction(code?: string, enabled = true, scope?: string) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useReadQuery({
    queryKey: [...correspondentCollectionKeys.transactionDetail(activeCompanyId, code ?? ''), scope],
    queryFn: ({ signal }) => getCorrespondentTransaction(code ?? '', signal),
    staleTime: 0,
    networkMode: 'always',
    refetchOnReconnect: false,
    retry: (failures, error) => failures === 0 && isConnectivityError(error),
    enabled: Boolean(activeCompanyId && code && enabled),
  })
}

export function useCorrespondentWithdrawals(
  params?: CorrespondentListParams,
  enabled = true,
  overview = false,
  scope?: string,
) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const key = correspondentCollectionKeys.withdrawalList(activeCompanyId, params)

  return useReadQuery({
    queryKey: overview ? [...key, 'overview', scope] : [...key, scope],
    queryFn: ({ signal }) => overview
      ? loadOverview((page) => listCorrespondentWithdrawals({ ...params, page, limit: 100 }), signal)
      : listCorrespondentWithdrawals(params),
    enabled: Boolean(activeCompanyId && enabled),
  })
}

export function useCorrespondentWithdrawal(code?: string, enabled = true, scope?: string) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useReadQuery({
    queryKey: [...correspondentCollectionKeys.withdrawalDetail(activeCompanyId, code ?? ''), scope],
    queryFn: () => getCorrespondentWithdrawal(code ?? ''),
    enabled: Boolean(activeCompanyId && code && enabled),
  })
}

export function useCorrespondentModificationRequests(
  params?: CorrespondentListParams,
  enabled = true,
  scope?: string,
) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useReadQuery({
    queryKey: [...correspondentCollectionKeys.modificationRequests(activeCompanyId, params), scope],
    queryFn: () => listCorrespondentModificationRequests(params),
    enabled: Boolean(activeCompanyId && enabled),
  })
}

function useCorrespondentCreation<Payload, Result>(
  kind: 'collection' | 'withdrawal',
  create: (payload: Payload) => Promise<Result>,
  reference: (value: Result) => string,
  resetForm: () => void,
) {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const refresh = () => invalidateCorrespondentState(queryClient, activeCompanyId)
  const mutation = useCompanyMutation({ mutationFn: create, onSuccess: refresh })
  const intent = useFinancialIntent<Result>(kind, {
    reference,
    onConfirmed: (_, source) => {
      // A successful lookup follows a lost response, so the POST never refreshed the lists.
      if (source === 'verify') void refresh()
      resetForm()
    },
  })
  return { mutation, intent }
}

export function useCreateCorrespondentTransaction(resetForm: () => void) {
  return useCorrespondentCreation(
    'collection', createCorrespondentTransaction, value => value.transactionCode, resetForm,
  )
}

export async function invalidatePayment(
  queryClient: ReturnType<typeof useQueryClient>,
  activeCompanyId: ActiveCompanyId,
) {
  if (!activeCompanyId) return
  await Promise.all([
    invalidateCorrespondentState(queryClient, activeCompanyId),
    queryClient.invalidateQueries({ queryKey: companyCashKeys.current(activeCompanyId) }),
    queryClient.invalidateQueries({ queryKey: transactionKeys.trialBalance(activeCompanyId) }),
  ])
}

export function usePayCorrespondentTransactionByCode() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      code,
      payload,
    }: CodeMutationVariables<PayCorrespondentTransactionPayload>) =>
      payCorrespondentTransactionByCode(code, payload),
    onError: refreshStaleConfirmation(queryClient, activeCompanyId),
    onSuccess: () => invalidatePayment(queryClient, activeCompanyId),
  })
}

export function usePayCorrespondentTransactionById() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      id,
      payload,
    }: IdMutationVariables<PayCorrespondentTransactionPayload>) =>
      payCorrespondentTransactionById(id, payload),
    onError: refreshStaleConfirmation(queryClient, activeCompanyId),
    onSuccess: () => invalidatePayment(queryClient, activeCompanyId),
  })
}

export function useCancelCorrespondentTransaction() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      code,
      payload,
    }: CodeMutationVariables<CancelCorrespondentTransactionPayload>) =>
      cancelCorrespondentTransaction(code, payload),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useCancelCorrespondentTransactionById() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      id,
      payload,
    }: IdMutationVariables<CancelCorrespondentTransactionPayload>) =>
      cancelCorrespondentTransactionById(id, payload),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useCreateCorrespondentWithdrawal(resetForm: () => void) {
  return useCorrespondentCreation(
    'withdrawal', createCorrespondentWithdrawal, getWithdrawalReference, resetForm,
  )
}

export function useConfirmCorrespondentWithdrawal() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      code,
      payload,
    }: CodeMutationVariables<ConfirmCorrespondentWithdrawalPayload>) =>
      confirmCorrespondentWithdrawal(code, payload),
    onError: refreshStaleConfirmation(queryClient, activeCompanyId),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useConfirmCorrespondentWithdrawalById() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      id,
      payload,
    }: IdMutationVariables<ConfirmCorrespondentWithdrawalPayload>) =>
      confirmCorrespondentWithdrawalById(id, payload),
    onError: refreshStaleConfirmation(queryClient, activeCompanyId),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useCancelCorrespondentWithdrawal() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      code,
      payload,
    }: CodeMutationVariables<CancelCorrespondentWithdrawalPayload>) =>
      cancelCorrespondentWithdrawal(code, payload),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useCancelCorrespondentWithdrawalById() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      id,
      payload,
    }: IdMutationVariables<CancelCorrespondentWithdrawalPayload>) =>
      cancelCorrespondentWithdrawalById(id, payload),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useRequestCorrespondentTransactionModification() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      id,
      payload,
    }: IdMutationVariables<CorrespondentModificationRequestPayload>) =>
      requestCorrespondentTransactionModification(id, payload),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useRequestCorrespondentWithdrawalModification() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      id,
      payload,
    }: IdMutationVariables<CorrespondentModificationRequestPayload>) =>
      requestCorrespondentWithdrawalModification(id, payload),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useApproveCorrespondentModificationRequest() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      id,
      payload,
    }: IdMutationVariables<CorrespondentModificationDecisionPayload>) =>
      approveCorrespondentModificationRequest(id, payload),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

export function useRejectCorrespondentModificationRequest() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: ({
      id,
      payload,
    }: IdMutationVariables<CorrespondentModificationDecisionPayload>) =>
      rejectCorrespondentModificationRequest(id, payload),
    onSuccess: async () => invalidateCorrespondentState(queryClient, activeCompanyId),
  })
}

function refreshStaleConfirmation(
  queryClient: ReturnType<typeof useQueryClient>,
  activeCompanyId: ActiveCompanyId,
) {
  return async (error: Error) => {
    if ('errorCode' in error && error.errorCode === 'CONFIRMATION_STALE') {
      await invalidateCorrespondentState(queryClient, activeCompanyId)
    }
  }
}

async function invalidateCorrespondentState(
  queryClient: ReturnType<typeof useQueryClient>,
  activeCompanyId: ActiveCompanyId,
) {
  if (!activeCompanyId) {
    return
  }

  await Promise.all([
    queryClient.invalidateQueries({
      queryKey: correspondentCollectionKeys.all(activeCompanyId),
    }),
    invalidateCompanyDashboard(queryClient, activeCompanyId),
  ])
}
