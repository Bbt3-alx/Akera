import { create } from 'zustand'

import { getStorageItem, removeStorageItem, setStorageItem } from '../../shared/lib/storage.ts'

export const ACCESS_TOKEN_STORAGE_KEY = 'akera.accessToken'
const locked = 'akera.sessionLocked'
export const closedPrefix = 'akera.closedSession.'

export type SessionNotice = 'expired' | 'changed' | 'pending' | 'unconfirmed' | 'signedOut' | 'passwordChanged' | 'emailChanged'

type AuthState = {
  accessToken: string | null
  // null while identifying a pre-R10 tab, undefined for a persistent session.
  tabCloseKey?: string | null
  notice?: SessionNotice
  setAccessToken: (token: string, persistent?: boolean) => void
  clearAccessToken: (notice?: SessionNotice) => void
}

export function tabToken() {
  return typeof window !== 'undefined' ? window.sessionStorage.getItem(ACCESS_TOKEN_STORAGE_KEY) : null
}

// A non-persistent login must neither follow nor sign out a different persistent
// session in another tab. Also never adopt its credentials after a local lock.
export function storedAccessToken() {
  if (typeof window === 'undefined' || window.sessionStorage.getItem(locked)) return null
  return tabToken() ?? getStorageItem(ACCESS_TOKEN_STORAGE_KEY)
}

// Only used to lock early and identify copies of a tab. The API always
// validates the session and authorizes the action independently.
export function sessionMetadata(token: string) {
  try {
    const claims = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    if (!Number.isSafeInteger(claims.exp)) return
    const id = typeof claims.jti === 'string' && /^[a-f0-9-]{16,64}$/i.test(claims.jti) ? claims.jti : undefined
    return { expiresAt: claims.exp * 1000, closedKey: id && closedPrefix + id }
  } catch {
    return
  }
}

function sessionState(accessToken: string | null) {
  const meta = accessToken && tabToken() === accessToken ? sessionMetadata(accessToken) : undefined
  return { accessToken, tabCloseKey: meta ? meta.closedKey ?? null : undefined }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  ...sessionState(storedAccessToken()),
  setAccessToken: (token, persistent = true) => {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(locked)
      if (persistent) {
        setStorageItem(ACCESS_TOKEN_STORAGE_KEY, token)
        window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY)
      } else {
        window.sessionStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, token)
      }
    }
    set({ ...sessionState(token), notice: undefined })
  },
  clearAccessToken: notice => {
    const { accessToken: token, tabCloseKey } = get()
    if (token && typeof window !== 'undefined') {
      if (tabToken() === token) {
        // Duplicated sessionStorage tabs cannot observe each other's storage.
        // Publish only the identifier (or legacy digest) and original deadline.
        const meta = sessionMetadata(token)
        if (tabCloseKey && meta && meta.expiresAt > Date.now()) {
          setStorageItem(tabCloseKey, String(meta.expiresAt))
        }
        window.sessionStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY)
      } else if (getStorageItem(ACCESS_TOKEN_STORAGE_KEY) === token) {
        removeStorageItem(ACCESS_TOKEN_STORAGE_KEY)
      }
      window.sessionStorage.setItem(locked, '1')
    }
    set({ accessToken: null, tabCloseKey: undefined, notice })
  },
}))
