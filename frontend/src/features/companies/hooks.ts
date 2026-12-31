import { useMutation, type QueryClient } from '@tanstack/react-query'

import { createCompany } from './api.ts'

export function clearCompanyQueries(client: QueryClient) {
  // Removing the old observers' cache also cancels paused reads. Invalidating
  // them after switching would fetch the new company's data under old keys.
  client.removeQueries({
    predicate: query => query.queryKey[0] !== 'auth' && query.queryKey[0] !== 'myInvitations',
  })
}

export function useCreateCompany() {
  return useMutation({
    mutationFn: createCompany,
  })
}
