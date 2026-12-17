import {
  onlineManager,
  useMutation,
  type MutationFunction,
  type UseMutationOptions,
} from '@tanstack/react-query'

import { storedAccessToken, useAuthStore } from '../../features/auth/store.ts'
import { ACTIVE_COMPANY_STORAGE_KEY, useCompaniesStore } from '../../features/companies/store.ts'
import { getStorageItem } from '../lib/storage.ts'
import { AppApiError } from './types.ts'

type CompanyMutationOptions<TData, TVariables> =
  Omit<UseMutationOptions<TData, Error, TVariables>, 'mutationFn'> & {
    mutationFn: MutationFunction<TData, TVariables>
  }

export function useCompanyMutation<TData, TVariables = void>(
  options: CompanyMutationOptions<TData, TVariables>,
) {
  // Each selection replaces the immutable Zustand snapshot, even A → B → A.
  const selection = useCompaniesStore()
  const companyId = selection.activeCompanyId
  const token = useAuthStore(state => state.accessToken)

  return useMutation({
    ...options,
    mutationKey: options.mutationKey ?? ['companyOperation', companyId],
    // Run the guard even offline. A financial confirmation must never be
    // queued by React Query and replayed automatically on reconnect.
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: (variables, context) => {
      // Another tab can update storage before the browser delivers its event.
      if (!companyId || !token ||
        selection !== useCompaniesStore.getState() ||
        token !== useAuthStore.getState().accessToken ||
        (typeof window !== 'undefined' &&
          (companyId !== getStorageItem(ACTIVE_COMPANY_STORAGE_KEY) || token !== storedAccessToken()))
      ) {
        throw new AppApiError({
          statusCode: 0,
          errorCode: 'COMPANY_CONTEXT_CHANGED',
          message: 'Entreprise ou session modifiée. Vérifiez votre sélection et validez à nouveau.',
        })
      }
      if (!onlineManager.isOnline() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        throw new AppApiError({
          statusCode: 0,
          errorCode: 'COMPANY_OPERATION_OFFLINE',
          message: 'Hors connexion. Aucun envoi effectué. Vérifiez l’entreprise et validez à nouveau après reconnexion.',
        })
      }
      return options.mutationFn(variables, context)
    },
  })
}
