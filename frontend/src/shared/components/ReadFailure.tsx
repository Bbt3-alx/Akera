import { useEffect, useState } from 'react'
import { isRateLimited, isReadBlocked } from '../api/rateLimit.ts'

type Props = {
  label: string
  error: unknown
  retry: () => unknown
  busy?: boolean
  fallback?: string
}

export function ReadFailure(props: Props) {
  const deadline = isRateLimited(props.error) ? props.error.retryAt : undefined
  return <FailureNotice key={deadline} {...props} />
}

function FailureNotice({ label, error, retry, busy, fallback }: Props) {
  const deadline = isRateLimited(error) ? error.retryAt : undefined
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (deadline === undefined) return
    const end = deadline
    let timer: number
    function tick() {
      const next = Date.now()
      setNow(next)
      if (next < end) timer = window.setTimeout(tick, Math.min(1000, end - next))
    }
    timer = window.setTimeout(tick, Math.min(1000, Math.max(0, end - Date.now())))
    return () => window.clearTimeout(timer)
  }, [deadline])

  if (!isRateLimited(error) && !fallback) return null
  const seconds = Math.max(0, Math.ceil(((deadline ?? 0) - now) / 1000))
  const waiting = seconds > 0
  return (
    <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <p role="alert">{isRateLimited(error) ? label + '. Trop de demandes.' : fallback}</p>
      {waiting && (
        <p role="timer" aria-live="off">
          {isRateLimited(error) && error.retryFromServer
            ? `Réessayez dans ${seconds} s.`
            : `Délai du serveur inconnu. Nouvelle tentative possible dans ${seconds} s.`}
        </p>
      )}
      <button type="button" disabled={waiting || busy} aria-label={`Réessayer · ${label}`}
        className="min-h-10 rounded border border-amber-800 px-3 font-medium focus-visible:outline-2 disabled:opacity-60"
        onClick={() => { if (!isReadBlocked(error) && !busy) void retry() }}>
        {busy ? 'Chargement…' : 'Réessayer'}
      </button>
    </div>
  )
}
