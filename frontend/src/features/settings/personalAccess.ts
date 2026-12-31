import { useEffect, useRef, useState } from 'react'
import { http } from '../../shared/api/http.ts'
import { AppApiError, type ApiResponse } from '../../shared/api/types.ts'
import { useReadQuery } from '../../shared/api/useReadQuery.ts'
import { isRateLimited } from '../../shared/api/rateLimit.ts'

export function bamako(iso: string) {
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'long', timeStyle: 'medium', timeZone: 'Africa/Bamako',
  }).format(new Date(iso)) + ' (Bamako, UTC)'
}

export function usePersonalRead<T>(userId: string, path: string) {
  return useReadQuery({
    queryKey: ['personalSettings', userId, path],
    // Share an in-flight request across remounts. Results stay under the original user key.
    queryFn: async () => {
      const response = await http.get<unknown, ApiResponse<T>>(path)
      if (!response.success) throw new Error('Lecture impossible.')
      return response.data
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
}

// Each dialog owns a single explicit decision. A transport failure requires
// a fresh read before another decision, never a queued or automatic POST.
export function useDecision<T>(apply: (result: T) => void) {
  const sending = useRef(false)
  const mounted = useRef(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [verify, setVerify] = useState(false)
  const [remaining, setRemaining] = useState(0)
  const [deadline, setDeadline] = useState(0)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => {
    if (!deadline) return
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(left)
      if (!left) window.clearInterval(timer)
    }, 250)
    return () => window.clearInterval(timer)
  }, [deadline])
  async function submit(path: string, body: object) {
    if (sending.current || verify || Date.now() < deadline) return
    if (!navigator.onLine) {
      setError('Hors connexion. Aucune demande envoyée.')
      return
    }
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const result = await http.post<unknown, ApiResponse<T>>(path, {
        ...body, commandId: crypto.randomUUID(),
      })
      if (!result.success) throw new Error()
      if (mounted.current) apply(result.data)
    } catch (e) {
      if (!mounted.current) return
      if (isRateLimited(e)) {
        const end = e.retryAt ?? Date.now() + 60_000
        setDeadline(end)
        setRemaining(Math.max(0, Math.ceil((end - Date.now()) / 1000)))
        setError('Trop de demandes. Réessayez après le délai indiqué.')
      } else if (!(e instanceof AppApiError) || !e.statusCode || e.statusCode === 408 || e.statusCode >= 500) {
        setError('Résultat à vérifier. Actualisez le dossier avant toute nouvelle tentative.')
        setVerify(true)
      } else {
        setError(e.message || 'Action refusée.')
        setVerify(e.statusCode === 409 || e.statusCode === 403 || e.statusCode === 404)
      }
    } finally {
      sending.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return { submit, busy, verify, error, remaining }
}
