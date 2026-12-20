// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { http } from './http.ts'
import { queryClient } from './queryClient.ts'
import { AppApiError } from './types.ts'

const adapter = http.defaults.adapter
afterEach(() => {
  http.defaults.adapter = adapter
  queryClient.clear()
  vi.useRealTimers()
})

it.each([401, 403, 404, 409, 429])('does not repeat a refused read (%i)', async statusCode => {
  const error = new AppApiError({ statusCode, message: 'Refus' })
  const queryFn = vi.fn().mockRejectedValue(error)
  await expect(queryClient.fetchQuery({ queryKey: ['refused'], queryFn, retryDelay: 1 })).rejects.toBe(error)
  expect(queryFn).toHaveBeenCalledTimes(1)
})

it.each([0, 502])('limits a transient failure (%i) to one more read', async statusCode => {
  const queryFn = vi.fn().mockRejectedValue(new AppApiError({ statusCode, message: 'Lecture' }))
  await expect(queryClient.fetchQuery({ queryKey: ['temporary'], queryFn, retryDelay: 1 })).rejects.toBeInstanceOf(AppApiError)
  expect(queryFn).toHaveBeenCalledTimes(2)
})

it.each([
  ['32', 32, true],
  ['0', 0, true],
  ['Sun, 20 Dec 2026 16:21:40 GMT', 7, true],
  ['Sun, 20 Dec 2026 16:21:10 GMT', 0, true],
  [undefined, 30, false],
  ['-1', 30, false],
  ['1.5', 30, false],
  ['invalid', 30, false],
  ['9'.repeat(30), 30, false],
] as const)('honours Retry-After %s without surfacing raw errors', async (value, seconds, fromServer) => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-20T16:21:33Z'))
  http.defaults.adapter = async config => {
    throw { config, message: 'Request failed with status code 429',
      response: { status: 429, data: 'Too many requests', headers: { 'retry-after': value } } }
  }
  await expect(http.get('/test-read')).rejects.toMatchObject({
    statusCode: 429, message: expect.stringMatching(/Trop de demandes/),
    retryAt: Date.now() + seconds * 1000, retryFromServer: fromServer,
  })
})
