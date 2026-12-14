import { useId, useState } from 'react'
import { Link } from 'react-router-dom'

import { AppApiError } from '../../../shared/api/types.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { useDownloadReceipt, usePayTransaction } from '../hooks.ts'
import type {
  Transaction,
  TransactionCurrency,
  TransactionReceipt,
} from '../types.ts'

type PayTransactionButtonProps = {
  transaction: Transaction
}

export function PayTransactionButton({ transaction }: PayTransactionButtonProps) {
  const dialogTitleId = useId()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const { data: me, isLoading: isMeLoading } = useMe()
  const payTransaction = usePayTransaction()
  const downloadReceipt = useDownloadReceipt()
  const [isConfirming, setIsConfirming] = useState(false)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [successfulReceipt, setSuccessfulReceipt] =
    useState<TransactionReceipt | null>(null)

  const activeMembership = me?.memberships.find(
    (membership) => membership.companyId === activeCompanyId,
  )
  const isCheckingAccess = Boolean(activeCompanyId) && isMeLoading
  const isManager = activeMembership?.role === 'manager'
  const partnerName = transaction.partner?.name || 'Partenaire inconnu'
  const shouldHideForRole =
    activeMembership !== undefined && activeMembership.role !== 'manager'
  const shouldHideForMissingMembership =
    !isMeLoading && activeCompanyId !== null && activeMembership === undefined

  if (transaction.status !== 'pending' && !successMessage) {
    return null
  }

  if (!successMessage) {
    if (!activeCompanyId || shouldHideForRole || shouldHideForMissingMembership) {
      return null
    }
  }

  function handleOpenConfirmation() {
    payTransaction.reset()
    downloadReceipt.reset()
    setSuccessMessage(null)
    setSuccessfulReceipt(null)
    setIsConfirming(true)
  }

  function handleCancel() {
    payTransaction.reset()
    downloadReceipt.reset()
    setIsConfirming(false)
  }

  function handleConfirm() {
    setSuccessMessage(null)

    payTransaction.mutate(transaction.transactionCode, {
      onSuccess: (response) => {
        setIsConfirming(false)
        setSuccessfulReceipt(response.receipt ?? null)
        setSuccessMessage('Paiement effectué.')
      },
    })
  }

  function handleDownloadReceipt() {
    if (!successfulReceipt) {
      return
    }

    downloadReceipt.mutate(successfulReceipt.id, {
      onSuccess: (blob) => {
        const receiptNumber = sanitizeFilename(successfulReceipt.receiptNumber)

        saveBlob(blob, `receipt-${receiptNumber}.pdf`)
      },
    })
  }

  const isPaymentPending = payTransaction.isPending
  const isDownloadPending = downloadReceipt.isPending
  const canPay = isManager && !isCheckingAccess && !isPaymentPending
  const paymentErrorMessage = payTransaction.isError
    ? getErrorMessage(
        payTransaction.error,
        'Échec du paiement. Vérifiez le statut de la transaction avant de réessayer.',
      )
    : null
  const downloadErrorMessage = downloadReceipt.isError
    ? getErrorMessage(
        downloadReceipt.error,
        'Impossible de télécharger le reçu. Réessayez.',
      )
    : null

  return (
    <div className="w-full space-y-2 text-left sm:w-auto sm:text-right">
      {transaction.status === 'pending' && !successMessage ? (
        <button
          className="inline-flex h-9 w-full items-center justify-center rounded bg-emerald-700 px-3 text-sm font-medium text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
          disabled={!canPay}
          onClick={handleOpenConfirmation}
          type="button"
        >
          {isCheckingAccess
            ? 'Vérification des accès'
            : isPaymentPending
              ? 'Paiement en cours…'
              : 'Payer'}
        </button>
      ) : null}

      {isConfirming ? (
        <div
          aria-labelledby={dialogTitleId}
          className="w-full rounded border border-amber-200 bg-amber-50 p-3 text-sm text-slate-700 shadow-sm sm:w-80 sm:text-left"
          role="dialog"
        >
          <h3
            className="text-sm font-semibold text-slate-950"
            id={dialogTitleId}
          >
            Confirmer le paiement
          </h3>
          <dl className="mt-3 space-y-2">
            <ConfirmDetail label="Code" value={transaction.transactionCode} />
            <ConfirmDetail label="Partenaire" value={partnerName} />
            <ConfirmDetail
              label="Bénéficiaire"
              value={transaction.beneficiaryName}
            />
            <ConfirmDetail
              label="Montant"
              value={formatAmount(
                transaction.companyAmount,
                transaction.companyCurrency,
              )}
            />
          </dl>

          {paymentErrorMessage ? (
            <p className="mt-3 rounded border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-700">
              {paymentErrorMessage}
              {isInsufficientCompanyCashError(payTransaction.error) &&
              isManager ? (
                <>
                  {' '}
                  <Link
                    className="underline decoration-rose-400 underline-offset-2 hover:text-rose-900"
                    to="/app/company/cash"
                  >
                    Approvisionner la caisse
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}

          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button
              className="h-9 rounded border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={isPaymentPending}
              onClick={handleCancel}
              type="button"
            >
              Annuler
            </button>
            <button
              className="h-9 rounded bg-emerald-700 px-3 text-sm font-medium text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={!canPay}
              onClick={handleConfirm}
              type="button"
            >
              {isPaymentPending ? 'Paiement en cours…' : 'Confirmer le paiement'}
            </button>
          </div>
        </div>
      ) : null}

      {successMessage ? (
        <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 sm:text-left">
          <p className="font-medium">{successMessage}</p>

          {successfulReceipt ? (
            <div className="mt-2 space-y-2">
              <p>
                Reçu{' '}
                <span className="font-semibold">
                  {successfulReceipt.receiptNumber}
                </span>{' '}
                généré.
              </p>
              <button
                className="inline-flex h-9 w-full items-center justify-center rounded border border-emerald-300 bg-white px-3 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                disabled={isDownloadPending}
                onClick={handleDownloadReceipt}
                type="button"
              >
                {isDownloadPending ? 'Téléchargement…' : 'Télécharger le reçu'}
              </button>
              {downloadErrorMessage ? (
                <p className="rounded border border-rose-200 bg-white px-3 py-2 text-sm font-medium text-rose-700">
                  {downloadErrorMessage}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

type ConfirmDetailProps = {
  label: string
  value: string
}

function ConfirmDetail({ label, value }: ConfirmDetailProps) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:justify-between sm:gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="break-words font-medium text-slate-950 sm:text-right">
        {value}
      </dd>
    </div>
  )
}

function formatAmount(amount: number, currency: TransactionCurrency) {
  return `${new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(amount)} ${currency}`
}

function getErrorMessage(error: unknown, fallbackMessage: string) {
  if (isInsufficientCompanyCashError(error)) {
    return 'Solde de caisse insuffisant. Approvisionnez la caisse avant de confirmer le paiement.'
  }

  return error instanceof Error ? error.message : fallbackMessage
}

function isInsufficientCompanyCashError(error: unknown): boolean {
  if (!(error instanceof AppApiError)) {
    return false
  }

  return (
    error.errorCode === 'INSUFFICIENT_COMPANY_BALANCE' ||
    error.message.toLowerCase().includes('insufficient company balance')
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

function sanitizeFilename(value: string) {
  return value.replace(/[^a-z0-9._-]/gi, '-')
}
