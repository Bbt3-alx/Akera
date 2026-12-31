// @vitest-environment jsdom
import { QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ReadFailure } from '../components/ReadFailure.tsx'
import { definiteRefusal } from '../financial/intentStore.ts'
import { queryClient } from './queryClient.ts'
import { AppApiError } from './types.ts'
import { useReadQuery } from './useReadQuery.ts'

afterEach(() => {
  queryClient.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('keeps financial results uncertain even if a 429 carries a misleading reason', () => {
  expect(definiteRefusal(new AppApiError({
    statusCode: 429, message: 'Limite', errorCode: 'INVALID_PIN',
  }))).toBe(false)
})

it.each([true, false])('keeps a denied read manual, with cached data = %s', async cached => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  const key = ['rate']
  if (cached) queryClient.setQueryData(key, 10)
  const error = new AppApiError({ statusCode: 429, message: 'Limite', retryAfter: '2' })
  const queryFn = vi.fn().mockRejectedValueOnce(error).mockResolvedValue(20)
  const host = document.createElement('div')
  const root = createRoot(host)
  function Probe() {
    const result = useReadQuery<number, string[]>({
      queryKey: key, queryFn, refetchOnMount: 'always', refetchOnReconnect: 'always',
      refetchOnWindowFocus: 'always',
    })
    return result.error ? <ReadFailure label="Taux indisponible" error={result.error}
      retry={() => result.refetch()} /> : <span>{result.data}</span>
  }
  const show = async (on: boolean) => {
    await act(async () => root.render(<QueryClientProvider client={queryClient}>
      {on && <Probe />}
    </QueryClientProvider>))
    await act(async () => vi.advanceTimersByTimeAsync(10))
  }
  try {
    await show(true)
    expect(host.querySelector('[role=alert]')?.textContent).toContain('Taux indisponible')
    expect(host.querySelector('button')?.disabled).toBe(true)
    await show(false)
    await show(true)
    await act(async () => vi.advanceTimersByTimeAsync(3000))
    await act(async () => {
      onlineManager.setOnline(false)
      onlineManager.setOnline(true)
      await queryClient.invalidateQueries({ queryKey: key })
    })
    expect(queryFn).toHaveBeenCalledTimes(1)
    expect(host.querySelector('button')?.disabled).toBe(false)
    await act(async () => {
      host.querySelector('button')?.click()
      host.querySelector('button')?.click()
    })
    await act(async () => vi.advanceTimersByTimeAsync(10))
    expect(queryFn).toHaveBeenCalledTimes(2)
    expect(host.textContent).toBe('20')
  } finally {
    await act(async () => root.unmount())
  }
})
