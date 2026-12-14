import { getTransactionStatusLabel } from '../viewModel.ts'
import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'

import { formatExchangeRate } from '../../exchangeRates/formatExchangeRate.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { CancelTransactionButton } from '../components/CancelTransactionButton.tsx'
import { PayTransactionButton } from '../components/PayTransactionButton.tsx'
import { ReverseTransactionButton } from '../components/ReverseTransactionButton.tsx'
import { TransactionCodeDisplay } from '../components/TransactionCodeDisplay.tsx'
import { useTransactionByCode } from '../hooks.ts'
import type {
  TransactionCurrency,
  TransactionStatus,
} from '../types.ts'

const STATUS_STYLES: Record<TransactionStatus, string> = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  processing: 'bg-blue-50 text-blue-700 ring-blue-200',
  completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  canceling: 'bg-orange-50 text-orange-700 ring-orange-200',
  canceled: 'bg-rose-50 text-rose-700 ring-rose-200',
  reversing: 'bg-purple-50 text-purple-700 ring-purple-200',
  reversed: 'bg-slate-100 text-slate-700 ring-slate-200',
  archived: 'bg-zinc-100 text-zinc-700 ring-zinc-200',
}

export function TransactionDetailsPage() {
  const { transactionCode } = useParams<{ transactionCode: string }>()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const { data: me } = useMe()
  const decodedTransactionCode = transactionCode
    ? decodeURIComponent(transactionCode)
    : undefined
  const { data, error, isError, isLoading } = useTransactionByCode(
    decodedTransactionCode,
  )
  const activeMembership = me?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const isPartnerView = activeMembership?.role === 'partner'
  const activeCompanyName = activeMembership?.companyName ?? 'Entreprise active'

  return (
    <section className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-slate-950">
            Détails de la transaction
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Consultez le détail des montants et l’historique de cette transaction.
          </p>
        </div>

        <Link
          className="inline-flex h-10 w-full items-center justify-center rounded border border-slate-300 px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-100 sm:w-auto"
          to="/app/transactions"
        >
          Retour à la liste
        </Link>
      </div>

      {!decodedTransactionCode ? (
        <StateMessage title="Code de transaction manquant">
          Le lien ne contient aucun code de transaction.
        </StateMessage>
      ) : null}

      {decodedTransactionCode && isLoading ? (
        <StateMessage title="Chargement de la transaction">
          Recherche de la transaction {decodedTransactionCode}.
        </StateMessage>
      ) : null}

      {decodedTransactionCode && isError ? (
        <StateMessage title="Impossible de charger la transaction">
          {getErrorMessage(error)}
        </StateMessage>
      ) : null}

      {decodedTransactionCode && !isLoading && !isError && !data ? (
        <StateMessage title="Transaction introuvable">
          Aucune transaction pour le code {decodedTransactionCode}.
        </StateMessage>
      ) : null}

      {data && !isError ? (
        <div className="overflow-hidden rounded border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-4 py-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase text-slate-500">
                  Transaction
                </p>
                <h2 className="mt-1 break-words text-xl font-semibold text-slate-950">
                  <TransactionCodeDisplay code={data.transactionCode} />
                </h2>
              </div>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:items-end">
                <StatusBadge status={data.status} />
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
                  <PayTransactionButton transaction={data} />
                  <CancelTransactionButton transaction={data} />
                  <ReverseTransactionButton transaction={data} />
                </div>
              </div>
            </div>
          </div>

          <dl className="grid gap-px bg-slate-100 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <DetailItem
              label={isPartnerView ? 'Entreprise' : 'Partenaire'}
              value={
                isPartnerView ? activeCompanyName : getPartnerName(data.partner)
              }
            />
            {!isPartnerView ? (
              <DetailItem
                label="Adresse e-mail du partenaire"
                value={data.partner?.email || 'Indisponible'}
              />
            ) : null}
            <DetailItem label="Bénéficiaire" value={data.beneficiaryName} />
            <DetailItem
              label="Code de transaction"
              value={data.transactionCode}
            />
            <DetailItem
              label="Montant saisi"
              value={formatAmount(data.inputAmount, data.inputCurrency)}
            />
            <DetailItem
              label="Montant du partenaire"
              value={formatAmount(data.partnerAmount, data.partnerCurrency)}
            />
            <DetailItem
              label="Montant de l’entreprise"
              value={formatAmount(data.companyAmount, data.companyCurrency)}
            />
            {typeof data.exchangeRate === 'number' ? (
              <DetailItem
                label="Taux de change"
                value={formatExchangeRate(data.exchangeRate)}
              />
            ) : null}
            <DetailItem label="Créée le" value={formatDate(data.createdAt)} />
            {data.processedAt ? (
              <DetailItem
                label="Traitée le"
                value={formatDate(data.processedAt)}
              />
            ) : null}
            {data.canceledAt ? (
              <DetailItem
                label="Annulée le"
                value={formatDate(data.canceledAt)}
              />
            ) : null}
            {data.cancelReason ? (
              <DetailItem label="Motif d’annulation" value={data.cancelReason} />
            ) : null}
            {data.reversedAt ? (
              <DetailItem
                label="Contrepassée le"
                value={formatDate(data.reversedAt)}
              />
            ) : null}
            {data.reversedReason ? (
              <DetailItem label="Motif de contrepassation" value={data.reversedReason} />
            ) : null}
            {data.description ? (
              <DetailItem
                className="sm:col-span-2 lg:col-span-3"
                label="Description"
                value={data.description}
              />
            ) : null}
            <DetailItem
              className="sm:col-span-2 lg:col-span-3"
              label="Identifiant de transaction"
              value={data.id || data._id}
            />
          </dl>
        </div>
      ) : null}
    </section>
  )
}

type DetailItemProps = {
  className?: string
  label: string
  value: string
}

function DetailItem({ className, label, value }: DetailItemProps) {
  return (
    <div className={['bg-white p-4', className].filter(Boolean).join(' ')}>
      <dt className="text-xs font-medium uppercase text-slate-500">{label}</dt>
      <dd className="mt-1 break-words font-medium text-slate-950">{value}</dd>
    </div>
  )
}

type StateMessageProps = {
  children: ReactNode
  title: string
}

function StateMessage({ children, title }: StateMessageProps) {
  return (
    <div className="rounded border border-slate-200 bg-white px-4 py-12 text-center shadow-sm">
      <h2 className="text-sm font-semibold text-slate-950">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

function StatusBadge({ status }: { status: TransactionStatus }) {
  return (
    <span
      className={[
        'inline-flex w-fit rounded px-2 py-1 text-xs font-medium capitalize ring-1 ring-inset',
        STATUS_STYLES[status],
      ].join(' ')}
    >
      {getTransactionStatusLabel(status)}
    </span>
  )
}

function getPartnerName(partner?: { name: string } | null) {
  return partner?.name || 'Partenaire inconnu'
}

function formatAmount(amount: number, currency: TransactionCurrency) {
  return `${new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(amount)} ${currency}`
}

function formatDate(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function getErrorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : 'Vérifiez votre connexion et réessayez.'
}
