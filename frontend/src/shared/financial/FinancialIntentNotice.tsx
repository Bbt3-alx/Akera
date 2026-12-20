import { useState } from 'react'
import type { useFinancialIntent } from './useFinancialIntent.ts'

export function FinancialIntentNotice<T>({ intent, rejectionMessage }: {
  intent: ReturnType<typeof useFinancialIntent<T>>
  rejectionMessage?: string | null
}) {
  if (intent.status === 'confirmed') {
    return (
      <div role="status" className="space-y-2 rounded border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
        <p>Opération enregistrée · <strong>{intent.reference}</strong></p>
        <button type="button" className="min-h-10 rounded border border-emerald-600 bg-white px-3 font-medium"
          onClick={() => void intent.newOperation()}>Nouvelle opération</button>
      </div>
    )
  }
  if (intent.status === 'submitting') return null
  if (!intent.unresolved) {
    const message = intent.status === 'rejected' ? rejectionMessage || intent.message : intent.message
    return message ? <p role="alert" className="text-sm text-red-800">{message}</p> : null
  }
  return (
    <div role="alert" className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <strong>Résultat à vérifier</strong>
      <p>Cette opération a peut-être déjà été enregistrée. Vérifiez son statut avant de poursuivre.</p>
      {intent.createdAt && <p>Première tentative le {new Date(intent.createdAt).toLocaleString('fr-FR')}</p>}
      {intent.message && <p className="font-medium">{intent.message}</p>}
      {intent.canClose && (
        <Closure key={intent.createdAt} confirm={intent.closeAttempt} />
      )}
      {intent.createdAt && (
        <button type="button" className="min-h-10 rounded bg-slate-950 px-3 font-medium text-white"
          onClick={() => void intent.verify()} disabled={intent.busy}>
          {intent.busy ? 'Vérification…' : 'Vérifier le statut'}
        </button>
      )}
    </div>
  )
}

function Closure({ confirm }: { confirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false)
  const button = 'min-h-11 rounded border border-amber-800 bg-white px-3 font-medium text-amber-950'
  if (!open) return (
    <button type="button" className={button} onClick={() => setOpen(true)}>Clôturer la tentative</button>
  )
  return (
    <div role="group" aria-label="Clôturer cette tentative" className="space-y-2">
      <p>Si cette opération est déjà enregistrée, le serveur refusera la clôture.
        Sinon, la clôture empêchera définitivement son exécution, même si la demande arrive plus tard.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={() => setOpen(false)}>Conserver la tentative</button>
        <button type="button" className={button} onClick={() => void confirm()}>Confirmer la clôture</button>
      </div>
    </div>
  )
}
