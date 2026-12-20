import { AppApiError } from './types.ts'

export function isRateLimited(error: unknown): error is AppApiError {
  return error instanceof AppApiError && error.statusCode === 429
}

export function isReadBlocked(error: unknown) {
  return isRateLimited(error) && error.retryAt !== undefined && Date.now() < error.retryAt
}

// Reading again is safe for transient failures only. A changed session is
// deliberately reported with status 0 but must not cross a session boundary.
export function retryRead(failures: number, error: unknown) {
  if (failures !== 0 || !(error instanceof AppApiError)) return false
  return (error.statusCode === 0 && !error.errorCode) ||
    error.statusCode === 408 || (error.statusCode >= 500 && error.statusCode < 600)
}
