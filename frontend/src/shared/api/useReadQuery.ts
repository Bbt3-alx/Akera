import { useQuery, useQueryClient, type QueryKey, type UseQueryOptions } from '@tanstack/react-query'
import { isRateLimited, isReadBlocked } from './rateLimit.ts'

// Keep the 429 on the affected query. Mount, focus, invalidation, and
// reconnect must not turn the end of a cooldown into a network request.
export function useReadQuery<T, Key extends QueryKey>(options: UseQueryOptions<T, Error, T, Key>) {
  const client = useQueryClient()
  const { enabled } = options
  const result = useQuery({
    ...options,
    // Keep the refusal across navigation for the whole server window.
    // Session teardown clears this in-memory cache earlier.
    gcTime: options.gcTime ?? 15 * 60_000,
    enabled: query => !isRateLimited(query.state.error) &&
      (typeof enabled === 'function' ? enabled(query) : enabled !== false),
  })
  if (!isRateLimited(result.error)) return result
  return {
    ...result,
    refetch: (settings?: Parameters<typeof result.refetch>[0]) => {
      const state = client.getQueryState(options.queryKey)
      if (isReadBlocked(state?.error)) return Promise.resolve(result)
      return result.refetch({ ...settings, cancelRefetch: false })
    },
  }
}
