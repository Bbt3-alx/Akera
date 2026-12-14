import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, CircleCheck, CircleX, Clock3, LockKeyhole, ReceiptText } from 'lucide-react'
import type { CorrespondentTransaction } from '../types.ts'
import {
  formatCorrespondentAmount,
  getPayoutAmountLabel,
  getTransactionStatusLabel,
  getTransactionStatusMessage,
} from '../viewModel.ts'
import { ReceiptActions } from './ReceiptActions.tsx'

export function OperationStatus({ status, children }: { status: CorrespondentTransaction['status'] | 'approved' | 'rejected'; children: ReactNode }) {
  const tone = status === 'pending' ? 'pending' : status === 'canceled' || status === 'rejected' ? 'canceled' : 'paid'
  const Icon = tone === 'pending' ? Clock3 : tone === 'paid' ? CircleCheck : CircleX
  return (
    <span className="co-status" data-status={tone}>
      <Icon size={14} />{children}
    </span>
  )
}

export function SecondaryAction({ label, danger = false, children }: {
  label: string
  danger?: boolean
  children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  return (
    <div className={danger ? 'co-secondary co-danger' : 'co-secondary'}>
      <button type="button" aria-expanded={expanded} aria-controls={id}
        onClick={() => setExpanded(!expanded)}>
        {label}<ChevronDown size={16} />
      </button>
      <div id={id} hidden={!expanded}>{expanded && children}</div>
    </div>
  )
}

export function OperationReview({ transaction, children, authorization }: {
  transaction: CorrespondentTransaction
  children: ReactNode
  authorization: ReactNode
}) {
  const pending = transaction.status === 'pending'
  const canceled = transaction.status === 'canceled'
  const Icon = pending ? LockKeyhole : canceled ? CircleX : ReceiptText
  return (
    <section className="co-review" aria-label="Détails de la transaction">
      <div className="co-panel">
        <div className="co-between">
          <strong>{transaction.transactionCode}</strong>
          <OperationStatus status={transaction.status}>
            {getTransactionStatusLabel(transaction.status)}
          </OperationStatus>
        </div>
        <div className="co-value">
          <span>{getPayoutAmountLabel(transaction.status)}</span>
          <strong>{formatCorrespondentAmount(transaction.payoutAmount, transaction.payoutCurrency)}</strong>
        </div>
        <dl className="co-facts">{children}</dl>
      </div>
      <div className="co-panel co-auth">
        <h2><Icon size={19} />{pending ? 'Confirmation du paiement' : canceled ? 'Transaction annulée' : 'Reçu de paiement'}</h2>
        <p>{getTransactionStatusMessage(transaction.status)}</p>
        {pending && authorization}
        {!pending && !canceled && <ReceiptActions transaction={transaction} />}
      </div>
    </section>
  )
}
