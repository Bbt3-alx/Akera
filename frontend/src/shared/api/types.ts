export type ApiErrorResponse = {
  success: false
  code?: number
  message: string
  errorCode?: string
  details?: unknown
}

export type ApiResponse<T> =
  | {
      success: true
      data: T
      message?: string
    }
  | ApiErrorResponse

type AppApiErrorOptions = {
  retryAfter?: string
  message: string
  statusCode: number
  errorCode?: string
  details?: unknown
}

export class AppApiError extends Error {
  readonly statusCode: number
  readonly errorCode?: string
  readonly details?: unknown

  readonly retryAt?: number
  readonly retryFromServer?: boolean

  constructor({ message, statusCode, errorCode, details, retryAfter }: AppApiErrorOptions) {
    super(message)
    this.name = 'AppApiError'
    this.statusCode = statusCode
    this.errorCode = errorCode
    this.details = details
    if (statusCode === 429) {
      const deadline = retryDeadline(retryAfter)
      this.retryAt = deadline ?? Date.now() + 30_000
      this.retryFromServer = deadline !== undefined
    }
  }
}

// Strict HTTP dates only. Date.parse alone also accepts strings like "-1".
function retryDeadline(value?: string) {
  const now = Date.now()
  const raw = value?.trim() ?? ''
  if (/^\d+$/.test(raw)) {
    const time = now + Number(raw) * 1000
    if (Number.isSafeInteger(time)) return time
  } else if (raw.endsWith(' GMT')) {
    const time = Date.parse(raw)
    if (Number.isFinite(time) && new Date(time).toUTCString() === raw) return Math.max(now, time)
  }
  return undefined
}
