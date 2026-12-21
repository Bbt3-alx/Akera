import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'

import { revokeCachedAccess } from '../../features/auth/companyAccess.ts'
import { checkSession, lockSession } from '../../features/auth/session.ts'
import { useAuthStore } from '../../features/auth/store.ts'
import { useCompaniesStore } from '../../features/companies/store.ts'
import { AppApiError, type ApiErrorResponse } from './types.ts'

const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'http://localhost:5000/api/v1'

export const http = axios.create({
  baseURL: API_BASE_URL,
})

const dispatched = new WeakMap<InternalAxiosRequestConfig, string | null>()

function staleSession() {
  // This is not proof of refusal. Mutations already sent must remain uncertain.
  return new AppApiError({ statusCode: 0, errorCode: 'SESSION_CHANGED', message: 'Session modifiée.' })
}

// Bind headers before yielding to a company or session change in the same tick.
http.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken
  if (token && checkSession() !== token) throw staleSession()
  const { activeCompanyId } = useCompaniesStore.getState()
  dispatched.set(config, token)
  if (token) config.headers.Authorization = 'Bearer ' + token
  if (activeCompanyId) config.headers['x-company-id'] = activeCompanyId
  return config
}, error => { throw error }, { synchronous: true })

function accept(config: InternalAxiosRequestConfig | undefined, error?: AppApiError) {
  if (!config || !dispatched.has(config) || config.url === '/auth/logout') return
  const token = dispatched.get(config)
  if (token !== checkSession()) throw staleSession()
  if (!token || !error) return

  const code = error.errorCode
  if (error.statusCode === 403 && (code === 'COMPANY_ACCESS_DENIED' || code === 'COMPANY_FROZEN')) {
    const company = config.headers.get('x-company-id')
    if (typeof company === 'string') revokeCachedAccess(company)
  } else if (error.statusCode === 401 && code === 'TOKEN_EXPIRED') {
    lockSession(token, 'expired')
  } else if ((error.statusCode === 401 && (
    ['TOKEN_REVOKED', 'TOKEN_INVALID', 'TOKEN_MISSING', 'AUTH_HEADER_INVALID'].includes(code ?? '') ||
    config.url === '/auth/me' || config.responseType === 'blob'
  )) || (error.statusCode === 403 && (code === 'USER_INACTIVE' || code === 'TOKEN_UNAUTHORIZED'))) {
    lockSession(token, 'changed')
  }
}

http.interceptors.response.use(
  response => {
    if (isApiErrorResponse(response.data)) {
      const error = new AppApiError({
        message: response.data.message,
        statusCode: response.data.code ?? response.status,
        errorCode: response.data.errorCode,
        details: response.data.details,
      })
      accept(response.config, error)
      throw error
    }
    accept(response.config)
    return response.data
  },
  (failure: AxiosError<unknown>) => {
    const error = toAppApiError(failure)
    accept(failure.config, error)
    throw error
  },
)

function toAppApiError(error: AxiosError<unknown>): AppApiError {
  const statusCode = error.response?.status ?? 0
  const data = error.response?.data
  if (statusCode === 429) {
    const delay = error.response?.headers?.['retry-after']
    return new AppApiError({
      statusCode,
      errorCode: 'RATE_LIMITED',
      message: 'Trop de demandes. Veuillez patienter avant de réessayer.',
      retryAfter: typeof delay === 'string' ? delay : undefined,
    })
  }

  if (isApiErrorResponse(data)) {
    return new AppApiError({
      message: data.message,
      statusCode: data.code ?? statusCode,
      errorCode: data.errorCode,
      details: data.details,
    })
  }

  if (hasMessage(data)) {
    return new AppApiError({
      message: data.message,
      statusCode,
    })
  }

  return new AppApiError({
    message: error.message || 'API request failed',
    statusCode,
  })
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'success' in value &&
    value.success === false &&
    'message' in value &&
    typeof value.message === 'string'
  )
}

function hasMessage(value: unknown): value is { message: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'message' in value &&
    typeof value.message === 'string'
  )
}
