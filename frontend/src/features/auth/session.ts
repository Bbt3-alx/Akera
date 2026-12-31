import { discardDraft } from '../transactions/sessionDraft.ts'
import { queryClient } from '../../shared/api/queryClient.ts'
import { getStorageItem, removeStorageItem } from '../../shared/lib/storage.ts'
import { ACTIVE_COMPANY_STORAGE_KEY, useCompaniesStore } from '../companies/store.ts'
import {
  ACCESS_TOKEN_STORAGE_KEY, closedPrefix, sessionMetadata, storedAccessToken, tabToken, useAuthStore, type SessionNotice,
} from './store.ts'

export function lockSession(token: string, notice: SessionNotice) {
  const auth = useAuthStore.getState()
  if (auth.accessToken !== token) return
  if (notice !== 'expired') discardDraft()
  const ownsSelection = storedAccessToken() === token
  const tabOnly = !!tabToken()
  auth.clearAccessToken(notice)
  if (ownsSelection) {
    if (tabOnly) window.sessionStorage.removeItem(ACTIVE_COMPANY_STORAGE_KEY)
    else if (!getStorageItem(ACCESS_TOKEN_STORAGE_KEY)) removeStorageItem(ACTIVE_COMPANY_STORAGE_KEY)
  }
  useCompaniesStore.setState({ activeCompanyId: null })
  queryClient.clear()
}

export function checkSession() {
  const { accessToken, tabCloseKey } = useAuthStore.getState()
  if (tabCloseKey === null) return null
  if (!accessToken || typeof window === 'undefined') return accessToken
  const meta = sessionMetadata(accessToken)
  if (meta && meta.expiresAt <= Date.now()) {
    lockSession(accessToken, 'expired')
  } else if (storedAccessToken() !== accessToken || (tabCloseKey && getStorageItem(tabCloseKey))) {
    lockSession(accessToken, 'changed')
  } else {
    return accessToken
  }
  return null
}

// Legacy JWTs have no jti. Do not mount private views until this tab has
// checked the same opaque marker as its copies. A later login always wins.
async function checkLegacyTab(state: ReturnType<typeof useAuthStore.getState>) {
  const token = state.accessToken
  if (!token) return
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    if (useAuthStore.getState() !== state) return
    const key = closedPrefix + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
    if (getStorageItem(key)) lockSession(token, 'changed')
    else useAuthStore.setState({ tabCloseKey: key })
  } catch {
    if (useAuthStore.getState() === state) lockSession(token, 'changed')
  }
}

export function observeSession() {
  let timer: number | undefined
  function schedule() {
    window.clearTimeout(timer)
    const state = useAuthStore.getState()
    if (state.tabCloseKey === null) return void checkLegacyTab(state)
    const token = checkSession()
    const end = token && sessionMetadata(token)?.expiresAt
    if (end) timer = window.setTimeout(schedule, Math.min(2_147_483_647, Math.max(1, end - Date.now())))
  }
  const unsubscribe = useAuthStore.subscribe((state, previous) => {
    if (state.accessToken !== previous.accessToken || state.tabCloseKey !== previous.tabCloseKey) schedule()
  })
  function storage(event: StorageEvent) {
    if (!event.key || event.key === ACCESS_TOKEN_STORAGE_KEY || event.key.startsWith(closedPrefix)) schedule()
  }
  function hide() {
    const root = document.getElementById('root')
    if (root) root.hidden = true
  }
  function restore(event: PageTransitionEvent) {
    schedule()
    if (event.persisted) {
      // A frozen document may have missed every logout event. Keep the old
      // workspace hidden and require a new authenticated /me before display.
      window.location.reload()
      return
    }
    const root = document.getElementById('root')
    if (root) root.hidden = false
  }
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(closedPrefix) && Number(getStorageItem(key)) <= Date.now()) removeStorageItem(key)
    }
  } catch {
    // Cleanup is optional in a restricted browser.
  }
  window.addEventListener('storage', storage)
  window.addEventListener('focus', schedule)
  window.addEventListener('pagehide', hide)
  window.addEventListener('pageshow', restore)
  document.addEventListener('visibilitychange', schedule)
  schedule()
  return () => {
    window.clearTimeout(timer)
    unsubscribe()
    window.removeEventListener('storage', storage)
    window.removeEventListener('focus', schedule)
    window.removeEventListener('pagehide', hide)
    window.removeEventListener('pageshow', restore)
    document.removeEventListener('visibilitychange', schedule)
  }
}
