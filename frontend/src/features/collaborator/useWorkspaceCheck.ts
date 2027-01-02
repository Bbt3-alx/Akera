import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { focusManager } from '@tanstack/react-query'
import { pinRefreshKey } from './localProfile'

// A cycle covers one return to the workspace. A prior request, including a
// request completed while hidden, must never uncover a more recent cycle.
type Gate = 'ready' | 'away' | number

export function useWorkspaceCheck(
  enabled: boolean,
  pending: boolean,
  readWorkspace: () => Promise<unknown>,
  readPin: () => Promise<unknown>,
) {
  const epoch = useRef(0)
  const [gate, setGate] = useState<Gate>(() => (focusManager.isFocused() ? 'ready' : 'away'))

  useEffect(() => {
    function check(visible: boolean) {
      const cycle = ++epoch.current
      // Cover the old snapshot before a restored tab can paint or receive input.
      flushSync(() => setGate(visible ? cycle : 'away'))
    }
    const unsubscribe = focusManager.subscribe(check)
    const focus = () => check(focusManager.isFocused())
    function pinChanged(event: StorageEvent) {
      if (event.key === pinRefreshKey && event.newValue && focusManager.isFocused()) void readPin()
    }
    window.addEventListener('focus', focus)
    window.addEventListener('storage', pinChanged)
    return () => {
      unsubscribe()
      window.removeEventListener('focus', focus)
      window.removeEventListener('storage', pinChanged)
    }
  }, [readPin])

  useEffect(() => {
    // Never race an outstanding financial command or replay it on focus.
    if (!enabled || pending || typeof gate !== 'number') return
    let live = true
    // React Query refetch resolves to an error result on failure. Workspace
    // renders the unavailable screen in that case, never the previous data.
    void Promise.all([readWorkspace(), readPin()]).then(() => {
      if (live && gate === epoch.current) setGate('ready')
    })
    return () => {
      live = false
    }
  }, [enabled, pending, gate, readWorkspace, readPin])

  return { checking: gate !== 'ready', epoch }
}
