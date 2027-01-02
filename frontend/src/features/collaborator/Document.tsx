import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Download, FileText, Rows3 } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import type { ClientReceipt } from './types'
import './documents.css'

const titles = {
  cash: 'Reçu de transfert',
  advance: 'Attestation d’avance',
  repayment: 'Reçu de remboursement',
  refund: 'Reçu de restitution',
}
const labels = {
  cash: 'Somme encaissée',
  advance: 'Somme avancée',
  repayment: 'Somme remboursée',
  refund: 'Somme restituée',
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

// Use the immutable receipt, including its original name and balances, never the current transfer.
function Receipt({ row }: { row: ClientReceipt }) {
  return (
    <article className="local-paper" aria-label="Aperçu du justificatif">
      <header>
        <strong>Akera</strong>
        <time dateTime={row.at}>{row.at.slice(0, 16).replace('T', ' ')} UTC</time>
      </header>
      <h3>{titles[row.kind]}</h3>
      <p className="local-paper-ref">{row.ref}</p>
      <dl>
        <Detail label="Client">{row.client}</Detail>
        {row.kind !== 'repayment' && (
          <>
            <Detail label="Transfert">{row.transferRef}</Detail>
            <Detail label="Bénéficiaire">{row.beneficiary}</Detail>
            <Detail label="Montant du transfert">{money(row.total)}</Detail>
          </>
        )}
        <Detail label={labels[row.kind]}>
          <strong>{money(row.kind === 'advance' ? row.gross : row.amount, 'GNF')}</strong>
        </Detail>
        {row.kind === 'advance' && <Detail label="Encaissé à l’octroi">{money(0, 'GNF')}</Detail>}
        {row.kind === 'repayment' &&
          row.allocations.map((part) => (
            <Fragment key={part.transferId}>
              <Detail label={'Imputé sur ' + part.ref}>{money(part.amount, 'GNF')}</Detail>
              <Detail label="Reste sur ce transfert">{money(part.balance, 'GNF')}</Detail>
            </Fragment>
          ))}
        {(row.kind === 'repayment' || row.kind === 'advance') && (
          <Detail label="Solde dû à cette date">{money(row.balance, 'GNF')}</Detail>
        )}
      </dl>
      <footer>Conservez ce document. Il ne permet pas de retirer des fonds.</footer>
    </article>
  )
}

type Props = {
  file: File
  title?: string
  close: () => void
  receipt?: ClientReceipt
  children?: ReactNode
}

export default function Document({ file, close, receipt, children, title }: Props) {
  const [original, setOriginal] = useState(false)
  const [failed, setFailed] = useState(false)
  const link = useRef<HTMLAnchorElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const viewer = navigator.pdfViewerEnabled === true && !failed
  // The inline reading view works even in browsers that download embedded PDFs.
  useEffect(() => {
    const url = URL.createObjectURL(file)
    const anchor = link.current
    if (anchor) anchor.href = url
    if (frame.current && original) frame.current.src = url + '#view=FitH'
    return () => URL.revokeObjectURL(url)
  }, [file, original])
  return (
    <Dialog
      title={title ?? (receipt ? 'Justificatif client' : 'Rapport d’activité')}
      wide
      onClose={close}
    >
      <div className={'local-document' + (!receipt || original ? ' local-wide-document' : '')}>
        <div className="local-document-actions">
          {viewer && (
            <button type="button" className="btn" onClick={() => setOriginal(!original)}>
              {original ? (
                <>
                  <Rows3 size={16} />
                  Lecture
                </>
              ) : (
                <>
                  <FileText size={16} />
                  Afficher le PDF
                </>
              )}
            </button>
          )}
          <a className="btn primary" ref={link} download={file.name}>
            <Download size={16} />
            Télécharger le PDF
          </a>
        </div>
        {failed && (
          <p role="status" className="note">
            Le lecteur PDF est indisponible. Le contenu du document reste visible ci-dessous.
          </p>
        )}
        {original && viewer ? (
          <iframe
            className="local-pdf"
            ref={frame}
            title={receipt || title ? 'PDF du justificatif' : 'PDF du rapport'}
            onError={() => {
              setFailed(true)
              setOriginal(false)
            }}
          />
        ) : receipt ? (
          <>
            <Receipt row={receipt} />
            <p className="note">
              Le justificatif conserve les informations enregistrées à son émission, même après une
              correction.
            </p>
          </>
        ) : (
          children
        )}
      </div>
    </Dialog>
  )
}
