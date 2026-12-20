import { QueryClient } from '@tanstack/react-query'

import { retryRead } from './rateLimit.ts'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: retryRead,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
})
