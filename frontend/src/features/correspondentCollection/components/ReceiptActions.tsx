import { Download, Printer } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { getCorrespondentReceipt } from '../api.ts'
import type { CorrespondentTransaction } from '../types.ts'

export function ReceiptActions({ transaction }: { transaction: CorrespondentTransaction }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [transaction.id])

  if (transaction.status !== 'paid' && transaction.status !== 'confirmed') return null

  async function openReceipt(print: boolean) {
    if (busy) return
    const controller = new AbortController()
    request.current = controller
    setBusy(true)
    setError('')
    try {
      const pdf = await getCorrespondentReceipt(transaction.id, controller.signal)
      if (controller.signal.aborted) return
      const url = URL.createObjectURL(pdf)
      if (print) {
        const frame = document.createElement('iframe')
        frame.title = 'Impression du reçu'
        frame.className = 'fixed bottom-0 left-0 h-px w-px opacity-0 pointer-events-none'
        frame.onload = () => {
          try {
            frame.contentWindow?.print()
          } catch {
            setError('Impression indisponible. Téléchargez le PDF pour l’imprimer.')
          }
        }
        frame.src = url
        document.body.append(frame)
        window.setTimeout(() => frame.remove(), 60_000)
      } else {
        const link = document.createElement('a')
        link.href = url
        link.download = `recu-${transaction.transactionCode}.pdf`
        link.click()
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch {
      if (!controller.signal.aborted) setError('Reçu indisponible. Vérifiez la transaction ou réessayez.')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className="co-receipt mt-4 flex flex-wrap gap-2" aria-busy={busy}>
      <button type="button" disabled={busy} onClick={() => openReceipt(false)}
        className="rounded bg-slate-950 px-4 py-2 text-sm text-white disabled:opacity-50">
        <Download size={16} /> Télécharger le reçu (PDF)
      </button>
      <button type="button" disabled={busy} onClick={() => openReceipt(true)}
        className="rounded border border-slate-300 px-4 py-2 text-sm disabled:opacity-50">
        <Printer size={16} /> Imprimer
      </button>
      {busy ? <span role="status" className="text-sm">Chargement du reçu…</span> : null}
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
    </div>
  )
}
