import { partnerLabel } from '../../../shared/financial/partnerIdentity.ts'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { AppApiError } from '../../../shared/api/types.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { useDownloadReceipt, useTransactionAction, type TransactionAction } from '../hooks.ts'
import type { Transaction, TransactionReceipt } from '../types.ts'

type Action = TransactionAction['kind']

const labels = {
  pay: { open: 'Payer', confirm: 'Confirmer le paiement', pending: 'Paiement en cours…' },
  cancel: { open: 'Annuler', confirm: 'Confirmer l’annulation', pending: 'Annulation en cours…' },
  reverse: { open: 'Contrepasser', confirm: 'Confirmer la contrepassation', pending: 'Contrepassation en cours…' },
}

export function TransactionActions({ transaction }: { transaction: Transaction }) {
  const activeCompanyId = useCompaniesStore(state => state.activeCompanyId)
  const { data: me } = useMe()
  const membership = me?.memberships.find(item =>
    item.companyId === activeCompanyId && item.status === 'active',
  )

  if (!membership || transaction.company !== activeCompanyId) return null
  if (membership.role !== 'manager') {
    if (membership.role !== 'employee' &&
        !(membership.role === 'partner' && transaction.createdBy === me?.user.id)) return null
    return <StoredReceipt key={JSON.stringify([transaction.company, transaction.transactionCode])} transaction={transaction} />
  }

  // Reset the dialog, mutation observers and PDF when navigating between cached records.
  return (
    <ActionPanel
      key={JSON.stringify([transaction.company, transaction.transactionCode, transaction.id ?? transaction._id])}
      transaction={transaction}
      companyName={membership.companyName}
    />
  )
}

type PanelProps = {
  transaction: Transaction
  companyName: string
}

function ActionPanel({ transaction, companyName }: PanelProps) {
  const [dialog, setDialog] = useState<Action | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const { mutation, pending, submit, payment, retryable } = useTransactionAction(transaction)
  const { status } = transaction
  const success = mutation.data?.transaction.status === status && mutation.isSuccess
  const actions: Action[] = payment.uncertain ? [] : status === 'pending' ? ['pay', 'cancel'] : status === 'completed' ? ['reverse'] : []
  const confirming = dialog && (actions.includes(dialog) || (retryable && dialog === 'pay'))

  function close() {
    if (pending) return
    if (mutation.isError) mutation.reset()
    setDialog(null)
    trigger.current?.focus()
  }

  return (
    <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
      {payment.uncertain && !pending ? (
        <div role="alert" className="w-full space-y-2 rounded border border-amber-300 bg-amber-50 p-3 text-left text-sm text-amber-950 sm:max-w-sm">
          <strong>Résultat à vérifier</strong>
          <p>Le paiement a peut-être été enregistré. Ne remettez pas les espèces une seconde fois.</p>
          {!payment.valid ? <p>Référence locale illisible. Contactez un gestionnaire.</p> : null}
          {mutation.isError && mutation.variables?.kind === 'verify' ? (
            <p>Vérification indisponible. Vérifiez à nouveau avant toute décision.</p>
          ) : null}
          {mutation.error?.message.includes('ne correspond pas') && <p>{mutation.error.message}</p>}
          {retryable ? <p>Le serveur indique que le paiement est en attente. Vérifiez toute remise déjà effectuée.</p> : null}
          {!confirming && payment.valid ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="min-h-10 rounded bg-slate-950 px-3 font-medium text-white"
                onClick={() => submit({ kind: 'verify' })}>Vérifier le statut</button>
              {retryable && <button type="button" className="min-h-10 rounded border px-3"
                onClick={event => {
                  trigger.current = event.currentTarget
                  setDialog('pay')
                }}>Réessayer le paiement</button>}
            </div>
          ) : null}
        </div>
      ) : null}
      {!payment.uncertain && !confirming && mutation.isError && <ActionError error={mutation.error} />}
      {success && status === 'completed' && !confirming ? (
        <PaymentResult transaction={transaction} receipt={mutation.data?.receipt} />
      ) : null}
      {!payment.uncertain && !success && !confirming && <StoredReceipt transaction={transaction} />}
      {success && status === 'canceled' ? (
        <div role="status" className="rounded border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          Transaction annulée
          {transaction.cancelReason ? <p>Motif {transaction.cancelReason}</p> : null}
        </div>
      ) : null}
      {success && status === 'reversed' ? (
        <p role="status" className="rounded border border-slate-300 bg-white p-3 text-sm text-slate-950">
          Transaction contrepassée
        </p>
      ) : null}

      {actions.map(kind => confirming && dialog !== kind ? null : (
        <button
          key={kind}
          className={`inline-flex h-9 w-full items-center justify-center rounded px-3 text-sm font-medium transition disabled:opacity-60 sm:w-auto ${
            kind === 'pay'
              ? 'bg-emerald-700 text-white hover:bg-emerald-800'
              : kind === 'cancel'
                ? 'border border-rose-300 text-rose-700 hover:bg-rose-50'
                : 'ak-reverse-trigger border'
          }`}
          type="button"
          disabled={pending}
          aria-expanded={Boolean(confirming && dialog === kind)}
          onClick={event => {
            if (confirming || pending) return
            trigger.current = event.currentTarget
            setDialog(kind)
          }}
        >
          {labels[kind].open}
        </button>
      ))}

      {confirming ? (
        <Confirmation
          kind={dialog}
          transaction={transaction}
          companyName={companyName}
          pending={pending}
          error={mutation.error}
          onDismiss={close}
          onConfirm={action => {
            if (action.kind === 'pay') setDialog(null)
            submit(action)
          }}
        />
      ) : null}
      {pending && !confirming ? <p role="status">Opération en cours…</p> : null}
    </div>
  )
}

type ConfirmationProps = PanelProps & {
  kind: Action
  pending: boolean
  error: unknown
  onDismiss: () => void
  onConfirm: (action: TransactionAction) => void
}

function Confirmation({
  kind, transaction, companyName, pending, error, onDismiss, onConfirm,
}: ConfirmationProps) {
  const titleId = useId()
  const consequenceId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const [pin, setPin] = useState('')
  const [reason, setReason] = useState('')
  const disabled = pending || (kind === 'reverse' && !pin.trim())
  useLayoutEffect(() => { title.current?.focus() }, [])

  function confirm() {
    if (disabled) return
    const note = reason.trim() || undefined
    if (kind === 'reverse') {
      onConfirm({ kind, payload: { transactionPin: pin.trim(), reason: note } })
      setPin('')
    } else if (kind === 'cancel') {
      onConfirm({ kind, payload: note ? { reason: note } : undefined })
    } else {
      onConfirm({ kind })
    }
  }

  return (
    <div
      aria-labelledby={titleId}
      aria-describedby={kind === 'reverse' ? consequenceId : undefined}
      className={`w-full space-y-3 rounded border border-slate-300 bg-white p-3 text-left text-sm text-slate-700 shadow-sm ${
        kind === 'reverse' ? 'ak-reversal sm:w-[27rem]' : 'sm:w-96'
      }`}
      role="dialog"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          onDismiss()
        }
      }}
    >
      <h3 ref={title} id={titleId} tabIndex={-1} className="font-semibold text-slate-950">
        {labels[kind].confirm}
      </h3>
      {kind === 'reverse' ? (
        <p id={consequenceId}>
          La contrepassation recrédite la caisse et le compte du partenaire.
          Le reçu ne sera plus valide. Vérifiez la restitution des espèces avant de saisir votre PIN.
        </p>
      ) : null}
      <dl className="space-y-2">
        <Detail label="Entreprise" value={companyName} />
        <Detail label="Code" value={transaction.transactionCode} />
        <Detail label="Partenaire" value={partnerLabel(transaction)} />
        <Detail label="Bénéficiaire" value={transaction.beneficiaryName} />
        <Detail
          label="Montant"
          value={`${transaction.companyAmount.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} ${transaction.companyCurrency}`}
        />
      </dl>

      {kind === 'reverse' ? (
        <label className="flex flex-col gap-1 font-medium">
          PIN de transaction
          <input
            autoComplete="off"
            className="h-10 rounded border border-slate-300 bg-white px-3 text-slate-950"
            inputMode="numeric"
            onChange={event => setPin(event.target.value)}
            disabled={pending}
            type="password"
            value={pin}
          />
        </label>
      ) : null}
      {kind !== 'pay' ? (
        <label className="flex flex-col gap-1 font-medium">
          Motif
          <textarea
            className="min-h-24 rounded border border-slate-300 bg-white px-3 py-2 text-slate-950"
            maxLength={300}
            onChange={event => setReason(event.target.value)}
            placeholder="Facultatif"
            disabled={pending}
            value={reason}
          />
          <span className="text-xs">{300 - reason.length} caractères restants</span>
        </label>
      ) : null}

      {error ? <ActionError error={error} /> : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
        <button
          className="min-h-10 rounded border border-slate-300 bg-white px-3 py-2 font-medium text-slate-700 disabled:opacity-60"
          disabled={pending}
          onClick={onDismiss}
          type="button"
        >
          {kind === 'pay' ? 'Annuler' : 'Conserver la transaction'}
        </button>
        <button
          className={`min-h-10 rounded px-3 py-2 font-medium text-white disabled:opacity-60 ${
            kind === 'pay' ? 'bg-emerald-700' : kind === 'cancel' ? 'bg-rose-700' : 'ak-reverse-confirm'
          }`}
          disabled={disabled}
          onClick={confirm}
          type="button"
        >
          {pending ? labels[kind].pending : labels[kind].confirm}
        </button>
      </div>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="min-w-0 font-medium text-slate-950 [overflow-wrap:anywhere] sm:text-right">{value}</dd>
    </div>
  )
}

function ActionError({ error }: { error: unknown }) {
  const apiError = error instanceof AppApiError ? error : null
  const insufficient = apiError?.errorCode === 'INSUFFICIENT_COMPANY_BALANCE' ||
    apiError?.message.toLowerCase().includes('insufficient company balance')
  return (
    <p role="alert" className="rounded border border-rose-200 bg-white px-3 py-2 font-medium text-rose-700">
      {insufficient ? (
        <>Solde de caisse insuffisant. <Link className="underline" to="/app/company/cash">Approvisionner la caisse</Link></>
      ) : apiError?.errorCode === 'INVALID_TRANSACTION_PIN' ? (
          <>PIN de transaction incorrect. Vérifiez votre PIN et réessayez.</>
      ) : apiError?.errorCode === 'PIN_NOT_CONFIGURED' || apiError?.errorCode === 'TRANSACTION_PIN_NOT_CONFIGURED' ? (
        <>Le PIN de transaction n’est pas configuré. <Link className="underline" to="/app/security/transaction-pin">Configurer le PIN de transaction</Link></>
      ) : error instanceof Error ? error.message : 'Échec de l’opération. Vérifiez le statut de la transaction.'}
    </p>
  )
}

function StoredReceipt({ transaction }: { transaction: Transaction }) {
  if (transaction.status !== 'completed') return null
  if (transaction.receiptUnavailable) {
    return <p role="alert">Le reçu ne correspond pas à cette transaction. Contactez un gestionnaire.</p>
  }
  if (!transaction.receipt) return null
  return <PaymentResult transaction={transaction} receipt={transaction.receipt} historical />
}

function PaymentResult({ transaction, receipt, historical }: {
  historical?: boolean
  transaction: Transaction
  receipt?: TransactionReceipt | null
}) {
  const download = useDownloadReceipt()
  if (receipt && (
    !receipt.id || !receipt.receiptNumber ||
    (historical && (receipt.amount !== transaction.companyAmount ||
      receipt.currency !== transaction.companyCurrency)) ||
    receipt.company !== transaction.company ||
    receipt.transaction !== (transaction.id ?? transaction._id)
  )) {
    return <p role="alert">Le reçu ne correspond pas à cette transaction. Vérifiez le paiement.</p>
  }

  return (
    <div role="status" className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-left text-sm text-emerald-800">
      {historical ? (
        <p className="font-medium">Reçu du paiement initial</p>
      ) : (
        <>
          <p className="font-medium">Paiement effectué.</p>
          <p>Le statut confirme l’écriture comptable. Vérifiez séparément la remise des espèces.</p>
        </>
      )}
      {receipt ? (
        <div className="mt-2 space-y-2">
          <p>Reçu <strong>{receipt.receiptNumber}</strong>{historical
            ? ' · ' + receipt.amount.toLocaleString('fr-FR', { maximumFractionDigits: 8 }) + ' ' + receipt.currency
            : ' généré.'}</p>
          <button
            type="button"
            className="ak-receipt-download min-h-10 rounded border px-3 font-medium"
            disabled={download.isPending}
            onClick={event => {
              const button = event.currentTarget
              download.mutate(
                { receiptId: receipt.id, transactionCode: transaction.transactionCode },
                {
                  onSuccess: blob => {
                    if (!button.isConnected || useCompaniesStore.getState().activeCompanyId !== transaction.company) return
                    const number = receipt.receiptNumber.replace(/[^a-z0-9._-]/gi, '-')
                    saveBlob(blob, `receipt-${number}.pdf`)
                  },
                },
              )
            }}
          >
            {download.isPending ? 'Téléchargement…' : 'Télécharger le reçu'}
          </button>
          {download.isError ? <p role="alert">Impossible de télécharger le reçu. Vérifiez la transaction.</p> : null}
        </div>
      ) : null}
    </div>
  )
}

function saveBlob(blob: Blob, filename: string) {
  const objectUrl = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = objectUrl
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0)
}
