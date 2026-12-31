import { Download, Printer, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { RemoteAgentOperation } from '../types.ts'
import { operationDetails, type AgentReceipt } from '../operationDetails.ts'

type Props = {
  operation: RemoteAgentOperation
  company: string
  onDismiss: () => void
}

export function OperationDialog({ operation, company, onDismiss }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [downloading, setDownloading] = useState(false)
  const [failed, setFailed] = useState(false)
  const { row, receipt, balances, posted, timestamp } = operationDetails(operation, company)
  const deposit = operation.type === 'remote_agent_deposit'
  const creation = operation.type === 'remote_payout_created'

  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])

  async function download(data: AgentReceipt) {
    setDownloading(true)
    setFailed(false)
    try {
      const { downloadAgentReceipt } = await import('../receiptPdf.ts')
      await downloadAgentReceipt(data)
    } catch {
      setFailed(true)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <dialog ref={dialog} className="ra-detail" aria-labelledby="ra-operation-title" onCancel={onDismiss}>
      <header className="ra-split">
        <div>
          <h2 id="ra-operation-title">{row.typeLabel}</h2>
          <p>{company}</p>
        </div>
        <button type="button" onClick={onDismiss} aria-label="Fermer la fiche"><X size={19} /></button>
      </header>

      <div className="ra-detail-amount">
        <p>{posted ? (deposit ? 'Montant déposé' : 'Montant payé') : 'Montant de l’ordre'}</p>
        <strong>{row.amountLabel}</strong>
        <p>{row.referenceLabel}</p>
      </div>
      <dl>
        <div><dt>Date et heure (Bamako)</dt><dd>{timestamp ?? 'Indisponible'}</dd></div>
        <div><dt>Groupe</dt><dd>{row.groupLabel}</dd></div>
        <div><dt>Réalisé par</dt><dd>{row.actorLabel}</dd></div>
        {!deposit && <div><dt>Bénéficiaire</dt><dd>{operation.beneficiaryName?.trim() || 'Non renseigné'}</dd></div>}
        <div><dt>{deposit ? 'Statut du dépôt' : 'Statut actuel de l’ordre'}</dt><dd>{row.statusLabel}</dd></div>
      </dl>
      {posted ? (
        <div className="ra-cash-pair">
          <div>Solde avant<strong>{balances?.before ?? 'Indisponible'}</strong></div>
          <div>Solde après<strong>{balances?.after ?? 'Indisponible'}</strong></div>
        </div>
      ) : (
        <p className="ra-note">
          {creation ? 'La création d’un ordre ne débite pas la caisse.' :
            operation.type === 'remote_payout_canceled' ? 'L’annulation ne modifie pas le solde.' : 'Aucun reçu disponible.'}
          {creation && operation.status === 'paid' && ' Le reçu se trouve sur la ligne « Paiement effectué ».'}
        </p>
      )}
      {receipt && <>
        <footer>
          <button type="button" onClick={() => window.print()}><Printer size={16} />Imprimer</button>
          <button type="button" className="ra-primary" disabled={downloading} onClick={() => void download(receipt)}>
            <Download size={16} />{downloading ? 'Préparation…' : 'Télécharger le reçu'}
          </button>
        </footer>
        {failed && <p role="alert">Téléchargement impossible. Utilisez « Imprimer » pour enregistrer le reçu en PDF.</p>}
        {createPortal(<PrintReceipt receipt={receipt} />, document.body)}
      </>}
      {posted && !receipt && <p className="ra-note">Données incomplètes pour éditer un reçu.</p>}
    </dialog>
  )
}

function PrintReceipt({ receipt }: { receipt: AgentReceipt }) {
  return (
    <article className="ra-print">
      <header><strong>Akera</strong><span>{receipt.company}</span></header>
      <h1>{receipt.title}</h1>
      <p>Montant <strong>{receipt.amount}</strong></p>
      <dl>{receipt.fields.map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>,
      )}</dl>
      <small>Conservez cette référence pour toute demande concernant cette opération.</small>
    </article>
  )
}
