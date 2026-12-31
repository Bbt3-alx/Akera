import { isRateLimited } from '../../../shared/api/rateLimit.ts'
import { ReadFailure } from '../../../shared/components/ReadFailure.tsx'
import { partnerLabel } from '../../../shared/financial/partnerIdentity.ts'
import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AppApiError } from '../../../shared/api/types.ts'
import { useHistoryScope } from '../components/useHistoryScope.ts'
import { Link, useLocation } from 'react-router-dom'

import { useMe } from '../../auth/hooks.ts'
import { getEnabledModulesForMembership } from '../../companies/companyModules.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { TransactionCodeDisplay } from '../components/TransactionCodeDisplay.tsx'
import { useTransactions } from '../hooks.ts'
import type {
  TransactionCurrency,
  TransactionStatus,
} from '../types.ts'
import { getTransactionsEmptyStateContent, getTransactionStatusLabel } from '../viewModel.ts'

const STATUS_FILTERS = [
  { label: 'Tous', value: 'all' },
  { label: 'En attente', value: 'pending' },
  { label: 'En cours', value: 'processing' },
  { label: 'Effectuée', value: 'completed' },
  { label: 'Annulée', value: 'canceled' },
  { label: 'Contrepassée', value: 'reversed' },
] as const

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

type StatusFilter = (typeof STATUS_FILTERS)[number]['value']

type Filters = { beneficiary: string; partner: string; day: string }
type View = {
  status: StatusFilter
  filters: Filters
  page: number
  history: string
  generation: number
}
type SavedView = View & { top: number; left: number }
const empty = { beneficiary: '', partner: '', day: '' }
const initial: View = { status: 'all', filters: empty, page: 1, history: 'start', generation: 0 }
const fieldClass = 'h-10 w-full min-w-0 rounded border border-slate-300 bg-white px-3 text-sm text-slate-900'
const buttonClass = 'min-h-10 rounded border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60'

function dateBounds(day: string) {
  if (!day) return {}
  const from = new Date(day + 'T00:00:00')
  if (!Number.isFinite(from.getTime())) return { from: day }
  const until = new Date(from)
  until.setDate(until.getDate() + 1)
  return { from: from.toISOString(), until: until.toISOString() }
}

export function TransactionsPage() {
  const scope = useHistoryScope()
  const { key } = useLocation()
  return <HistoryList key={scope + key} scope={scope} entry={key} />
}

function HistoryList({ scope, entry }: { scope: string; entry: string }) {
  const client = useQueryClient()
  const viewKey = ['history-view', scope, entry]
  // Only a navigation key goes into browser history. Names remain in the
  // current authenticated query cache, cleared by the R10-A session lock.
  const [saved] = useState(() => client.getQueryData<SavedView>(viewKey))
  const [view, setView] = useState<View>(saved ?? initial)
  const [fields, setFields] = useState(view.filters)
  const table = useRef<HTMLDivElement>(null)
  const restoring = useRef(saved)
  const { status: statusFilter, page, filters, history, generation } = view
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const { data: me, isLoading: isMeLoading } = useMe()
  const { data, error, isError, isFetching, isLoading, refetch } = useTransactions({
    page, history, limit: 10,
    status: statusFilter === 'all' ? undefined : statusFilter,
    beneficiary: filters.beneficiary || undefined,
    partner: filters.partner || undefined,
    ...dateBounds(filters.day),
  }, [scope, entry, generation])
  const transactions = data?.data ?? []
  const pagination = data?.pagination
  const total = pagination?.total ?? 0
  const pages = pagination?.pages ?? 0
  const newer = pagination?.newer ?? 0
  const first = (page - 1) * (pagination?.limit ?? 10) + 1
  const hasFilter = statusFilter !== 'all' || Boolean(filters.day || filters.beneficiary || filters.partner)

  useLayoutEffect(() => {
    if (!data || !restoring.current) return
    const position = restoring.current
    if (table.current) table.current.scrollLeft = position.left
    window.scrollTo(0, position.top)
    restoring.current = undefined
  }, [data])

  function restart(status: StatusFilter, applied = filters) {
    if (isRateLimited(error)) return
    restoring.current = undefined
    setView({ ...initial, status, filters: applied, generation: generation + 1 })
  }

  function applyFilters() {
    restart(statusFilter, {
      beneficiary: fields.beneficiary.trim(), partner: isPartnerView ? '' : fields.partner.trim(), day: fields.day,
    })
  }

  function changePage(target: number) {
    if (!pagination?.history || target < 1 || target > pages || target === page) return
    setView({ ...view, page: target, history: pagination.history })
  }

  function remember(event: MouseEvent<HTMLElement>) {
    if (!(event.target instanceof Element) || !event.target.closest('a') || !pagination) return
    client.setQueryDefaults(['history-view'], { gcTime: 15 * 60 * 1000 })
    client.setQueryData<SavedView>(viewKey, {
      ...view, history: pagination.history ?? history, top: window.scrollY, left: table.current?.scrollLeft ?? 0,
    })
  }

  const activeMembership = me?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const isCheckingAccess = Boolean(activeCompanyId) && isMeLoading
  const isPartnerView = activeMembership?.role === 'partner'
  const activeCompanyName = activeMembership?.companyName ?? 'Entreprise active'
  const canCreateTransaction = activeMembership?.role === 'partner'
  const canSearchTransactions =
    activeMembership?.role === 'manager' ||
    activeMembership?.role === 'employee' ||
    activeMembership?.role === 'partner'
  const canListTransactions = canSearchTransactions
  const enabledModules = getEnabledModulesForMembership(activeMembership)
  const transferWorkflows =
    activeMembership?.company?.transferWorkflows ??
    activeMembership?.companyTransferWorkflows ??
    []
  const isCorrespondentOnlyCompany =
    transferWorkflows.length === 1 &&
    transferWorkflows[0] === 'correspondent_collection' &&
    enabledModules.includes('correspondent_collections')
  const emptyState = getTransactionsEmptyStateContent({
    enabledModules,
    transferWorkflows,
  })
  const showCreateTransaction = canCreateTransaction && !isCorrespondentOnlyCompany

  return (
    <section className="space-y-5" onClickCapture={remember}>
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold text-slate-950">
            Transactions
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            Consultez les transactions de l’entreprise et filtrez-les par statut.
          </p>
        </div>

        <div className="flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end xl:w-auto">
          {showCreateTransaction ? (
            <Link state={{ historyEntry: entry }}
              className="inline-flex h-10 items-center justify-center rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800"
              to="/app/transactions/new"
            >
              Nouvelle transaction
            </Link>
          ) : null}

          {canSearchTransactions ? (
            <Link state={{ historyEntry: entry }}
              className="inline-flex h-10 items-center justify-center rounded border border-slate-300 px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
              to="/app/transactions/search"
            >
              Rechercher par code
            </Link>
          ) : null}

          <label className="flex w-full flex-col gap-1 text-sm font-medium text-slate-700 sm:w-auto">
            Statut
            <select
              className="h-10 w-full rounded border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-500 focus:ring-2 focus:ring-slate-200 sm:min-w-40"
              onChange={(event) =>
                restart(event.target.value as StatusFilter)
              }
              disabled={isRateLimited(error)}
              value={statusFilter}
            >
              {STATUS_FILTERS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <button
            className="h-10 rounded border border-slate-300 px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
            disabled={isCheckingAccess || !canListTransactions || isFetching || isRateLimited(error)}
            onClick={() => restart(statusFilter)}
            type="button"
          >
            {isFetching ? 'Actualisation…' : 'Actualiser'}
          </button>
        </div>
      </div>

      {canListTransactions ? (
        <fieldset disabled={isRateLimited(error)} role="search" aria-label="Filtrer les transactions" className="flex flex-wrap items-end gap-3"
          onKeyDown={event => {
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
              event.preventDefault()
              applyFilters()
            }
          }}>
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium text-slate-700" style={{ flexBasis: '10rem' }}>
            Date de création
            <input className={fieldClass} name="day" type="date" value={fields.day}
              onChange={event => setFields({ ...fields, day: event.target.value })} />
          </label>
          <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium text-slate-700" style={{ flexBasis: '11rem' }}>
            Bénéficiaire
            <input className={fieldClass} name="beneficiary" autoComplete="off" maxLength={100} value={fields.beneficiary}
              onChange={event => setFields({ ...fields, beneficiary: event.target.value })} />
          </label>
          {!isPartnerView ? (
            <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium text-slate-700" style={{ flexBasis: '11rem' }}>
              Partenaire
              <input className={fieldClass} name="partner" autoComplete="off" maxLength={100} value={fields.partner}
                onChange={event => setFields({ ...fields, partner: event.target.value })} />
            </label>
          ) : null}
          <button type="button" className="h-10 rounded bg-slate-950 px-4 text-sm font-medium text-white hover:bg-slate-800"
            onClick={applyFilters}>Filtrer</button>
          <button type="button" className={buttonClass}
            onClick={() => { setFields(empty); restart('all', empty) }}>Réinitialiser</button>
        </fieldset>
      ) : null}

      <div className="overflow-hidden rounded border border-slate-200 bg-white shadow-sm">
        {pagination && !isError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 text-sm text-slate-700">
            <p role="status" aria-live="polite">
              {total ? `${first} à ${first + transactions.length - 1} sur ${total}` : '0'} transaction{total > 1 ? 's' : ''}
              {pages > 0 ? ` · Page ${page} sur ${pages}` : ''}
            </p>
            {pages > 1 ? (
              <nav aria-label="Pages de transactions" className="flex flex-wrap gap-2">
                <button type="button" className={buttonClass} disabled={isFetching || page === 1} onClick={() => changePage(1)}>Première</button>
                <button type="button" className={buttonClass} disabled={isFetching || page === 1} onClick={() => changePage(page - 1)}>Précédente</button>
                <button type="button" className={buttonClass} disabled={isFetching || page === pages} onClick={() => changePage(page + 1)}>Suivante</button>
                <button type="button" className={buttonClass} disabled={isFetching || page === pages} onClick={() => changePage(pages)}>Dernière</button>
              </nav>
            ) : null}
            {newer > 0 ? (
              <p role="status" className="w-full font-medium">
                {newer === 1 ? 'Une nouvelle transaction est disponible.' : `${newer} nouvelles transactions sont disponibles.`}
                {' '}Cliquez sur « Actualiser » pour les afficher en première page.
              </p>
            ) : null}
          </div>
        ) : null}
        {isCheckingAccess || isLoading ? (
          <StateMessage title="Chargement des transactions">
            Recherche des dernières transactions.
          </StateMessage>
        ) : null}

        {!isCheckingAccess && !canListTransactions ? (
          <StateMessage title="Transactions indisponibles">
            Sélectionnez une entreprise pour consulter ses transactions.
          </StateMessage>
        ) : null}

        {!isCheckingAccess && canListTransactions && isRateLimited(error) ? (
            <ReadFailure label="Historique indisponible" error={error}
              busy={isFetching} retry={() => refetch()} />
          ) : !isCheckingAccess && canListTransactions && isError ? (
          <StateMessage title="Impossible de charger les transactions">
            {getErrorMessage(error)}
          </StateMessage>
        ) : null}

        {!isCheckingAccess &&
        canListTransactions &&
        !isLoading &&
        !isError &&
        transactions.length === 0 ? (
          <StateMessage title={hasFilter ? 'Aucune transaction pour ces filtres' : emptyState.title}>
            <>
              {hasFilter ? 'Modifiez les filtres ou réinitialisez la recherche.' : emptyState.description}
              {!hasFilter && emptyState.actionTo ? (
                <Link state={{ historyEntry: entry }}
                  className="mt-4 inline-flex h-9 items-center justify-center rounded border border-slate-300 px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
                  to={emptyState.actionTo}
                >
                  {emptyState.actionLabel}
                </Link>
              ) : null}
            </>
          </StateMessage>
        ) : null}

        {!isCheckingAccess &&
        canListTransactions &&
        !isLoading &&
        !isError &&
        transactions.length > 0 ? (
          <div ref={table} className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">
                    {isPartnerView ? 'Entreprise' : 'Partenaire'}
                  </th>
                  <th className="px-4 py-3">Bénéficiaire</th>
                  <th className="px-4 py-3">Montant</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Créée le</th>
                  <th className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {transactions.map((transaction) => (
                  <tr key={transaction._id} className="hover:bg-slate-50">
                    <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-950">
                      <TransactionCodeDisplay
                        className="font-medium"
                        code={transaction.transactionCode}
                      />
                    </td>
                    <td className="min-w-56 max-w-72 px-4 py-3 text-slate-700 [overflow-wrap:anywhere]">
                      {isPartnerView ? activeCompanyName : partnerLabel(transaction)}
                    </td>
                    <td className="max-w-64 break-words px-4 py-3 text-slate-700">
                      {transaction.beneficiaryName}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-700">
                      {formatAmount(
                        transaction.companyAmount,
                        transaction.companyCurrency,
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={[
                          'inline-flex rounded px-2 py-1 text-xs font-medium capitalize ring-1 ring-inset',
                          STATUS_STYLES[transaction.status],
                        ].join(' ')}
                      >
                        {getTransactionStatusLabel(transaction.status)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      {formatDate(transaction.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <Link state={{ historyEntry: entry }}
                        className="inline-flex h-8 items-center rounded border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                        to={`/app/transactions/${encodeURIComponent(
                          transaction.transactionCode,
                        )}`}
                      >
                        Consulter
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  )
}

type StateMessageProps = {
  children: ReactNode
  title: string
}

function StateMessage({ children, title }: StateMessageProps) {
  return (
    <div className="px-4 py-12 text-center">
      <h2 className="text-sm font-semibold text-slate-950">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

function formatAmount(amount: number, currency: TransactionCurrency) {
  return `${new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 2,
  }).format(amount)} ${currency}`
}

function formatDate(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function getErrorMessage(error: unknown) {
  if (error instanceof AppApiError && error.errorCode === 'HISTORY_CHANGED') {
    return 'La liste a changé pendant la consultation. Cliquez sur « Actualiser » pour repartir de la première page.'
  }
  return 'Vérifiez votre connexion et cliquez sur « Actualiser ».'
}
