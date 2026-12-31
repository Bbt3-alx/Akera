import { useReadQuery } from '../../shared/api/useReadQuery.ts'
import { useQueryClient } from '@tanstack/react-query'
import { AppApiError } from '../../shared/api/types.ts'
import { useCompanyMutation } from '../../shared/api/useCompanyMutation.ts'

import { transactionKeys } from '../transactions/hooks.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { invalidateCompanyDashboard } from '../dashboard/hooks.ts'
import {
  createCompanyCashDeposit,
  getCompanyCash,
} from './api.ts'
import type { CreateCompanyCashDepositPayload } from './types.ts'

type ActiveCompanyId = string | null | undefined

export const companyCashKeys = {
  all: (activeCompanyId: ActiveCompanyId) =>
    ['companyCash', activeCompanyId] as const,
  current: (activeCompanyId: ActiveCompanyId) =>
    [...companyCashKeys.all(activeCompanyId), 'current'] as const,
}

export function useCompanyCash(enabled = true) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useReadQuery({
    queryKey: companyCashKeys.current(activeCompanyId),
    queryFn: getCompanyCash,
    enabled: Boolean(activeCompanyId && enabled),
  })
}

export function useCreateCompanyCashDeposit() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: async (payload: CreateCompanyCashDepositPayload) => {
      const result = await createCompanyCashDeposit(payload)
      if (result.deposit.company !== activeCompanyId) {
        throw new AppApiError({
          statusCode: 409,
          errorCode: 'DEPOSIT_COMPANY_MISMATCH',
          message: 'Entreprise incohérente dans la réponse. Vérifiez la caisse avant tout nouvel envoi.',
        })
      }
      return result
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: companyCashKeys.current(activeCompanyId),
        }),
        queryClient.invalidateQueries({
          queryKey: transactionKeys.trialBalance(activeCompanyId),
        }),
        invalidateCompanyDashboard(queryClient, activeCompanyId),
      ])
    },
  })
}
