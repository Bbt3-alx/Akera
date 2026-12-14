import { useMemo, useState } from 'react'

import {
  useReconciliationIssues,
  useResolveReconciliationIssue,
  useScanReconciliation,
} from '../hooks.ts'
import type {
  ReconciliationFilters,
  ReconciliationIssue,
  ReconciliationSeverity,
  ReconciliationStatus,
  ReconciliationWorkflowType,
} from '../types.ts'
import {
  formatReconciliationAmount,
  getIssueTypeLabel,
  getSeverityLabel,
  getStatusLabel,
  getWorkflowTypeLabel,
  validateResolutionNote,
} from '../viewModel.ts'

const workflowOptions: ReconciliationWorkflowType[] = [
  'transaction',
  'payment',
  'receipt',
  'company_cash',
  'account_operation',
  'correspondent_collection',
  'correspondent_delivery',
  'remote_agent_payout',
]

const severityOptions: ReconciliationSeverity[] = [
  'critical',
  'warning',
  'info',
]

const statusOptions: ReconciliationStatus[] = ['open', 'resolved']

export function ReconciliationPage() {
  const [filters, setFilters] = useState<ReconciliationFilters>({
    limit: 25,
    page: 1,
    status: 'open',
  })
  const [resolvingIssue, setResolvingIssue] =
    useState<ReconciliationIssue | null>(null)
  const issuesQuery = useReconciliationIssues(filters)
  const scanMutation = useScanReconciliation()
  const resolveMutation = useResolveReconciliationIssue()
  const issues = issuesQuery.data?.issues ?? []
  const summary = issuesQuery.data?.summary ?? {
    critical: 0,
    open: 0,
    resolved: 0,
  }
  const lastDetectedAt = useMemo(
    () =>
      issues
        .map((issue) => issue.detectedAt)
        .filter(Boolean)
        .sort()
        .at(-1),
    [issues],
  )

  function updateFilter(key: keyof ReconciliationFilters, value: string) {
    setFilters((current) => ({
      ...current,
      [key]: value,
      page: 1,
    }))
  }

  function runScan() {
    scanMutation.mutate({
      from: filters.from || undefined,
      to: filters.to || undefined,
    })
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">
            Rapprochement
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Identifiez les écarts entre opérations et écritures, puis suivez leur résolution.
          </p>
          <p className="mt-2 text-xs text-slate-500">
            Dernier contrôle{' '}
            {scanMutation.data?.detectedAt
              ? formatDate(scanMutation.data.detectedAt)
              : lastDetectedAt
                ? formatDate(lastDetectedAt)
                : 'Aucun contrôle effectué'}
          </p>
        </div>
        <button
          className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
          disabled={scanMutation.isPending}
          onClick={runScan}
          type="button"
        >
          {scanMutation.isPending ? 'Contrôle en cours…' : 'Lancer le contrôle'}
        </button>
      </header>

      <section className="grid gap-4 md:grid-cols-3">
        <MetricCard label="Écarts à traiter" value={summary.open} />
        <MetricCard label="Critique" value={summary.critical} tone="critical" />
        <MetricCard label="Résolu" value={summary.resolved} tone="resolved" />
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-5">
          <SelectFilter
            label="Statut"
            onChange={(value) => updateFilter('status', value)}
            value={filters.status ?? ''}
          >
            <option value="">Tous les statuts</option>
            {statusOptions.map((status) => (
              <option key={status} value={status}>
                {getStatusLabel(status)}
              </option>
            ))}
          </SelectFilter>
          <SelectFilter
            label="Gravité"
            onChange={(value) => updateFilter('severity', value)}
            value={filters.severity ?? ''}
          >
            <option value="">Tous les niveaux</option>
            {severityOptions.map((severity) => (
              <option key={severity} value={severity}>
                {getSeverityLabel(severity)}
              </option>
            ))}
          </SelectFilter>
          <SelectFilter
            label="Activité"
            onChange={(value) => updateFilter('workflowType', value)}
            value={filters.workflowType ?? ''}
          >
            <option value="">Toutes les activités</option>
            {workflowOptions.map((workflow) => (
              <option key={workflow} value={workflow}>
                {getWorkflowTypeLabel(workflow)}
              </option>
            ))}
          </SelectFilter>
          <TextFilter
            label="Du"
            onChange={(value) => updateFilter('from', value)}
            type="date"
            value={filters.from ?? ''}
          />
          <TextFilter
            label="Rechercher"
            onChange={(value) => updateFilter('search', value)}
            placeholder="Code de référence"
            value={filters.search ?? ''}
          />
        </div>
      </section>

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        {issuesQuery.isLoading ? (
          <InlineState title="Chargement des écarts" />
        ) : issuesQuery.error ? (
          <InlineState title="Impossible de charger les écarts" />
        ) : issues.length === 0 ? (
          <InlineState title="Aucun écart ne correspond aux filtres." />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Gravité</th>
                  <th className="px-4 py-3">Activité</th>
                  <th className="px-4 py-3">Anomalie</th>
                  <th className="px-4 py-3">Référence</th>
                  <th className="px-4 py-3">Valeur attendue</th>
                  <th className="px-4 py-3">Valeur constatée</th>
                  <th className="px-4 py-3">Écart</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Détection</th>
                  <th className="px-4 py-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {issues.map((issue) => (
                  <IssueRow
                    issue={issue}
                    key={issue.id}
                    onResolve={setResolvingIssue}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {resolvingIssue ? (
        <ResolvePanel
          issue={resolvingIssue}
          isSaving={resolveMutation.isPending}
          onCancel={() => setResolvingIssue(null)}
          onResolve={(note) =>
            resolveMutation.mutate(
              { issueId: resolvingIssue.id, note },
              { onSuccess: () => setResolvingIssue(null) },
            )
          }
        />
      ) : null}
    </div>
  )
}

function MetricCard({
  label,
  tone,
  value,
}: {
  label: string
  tone?: 'critical' | 'resolved'
  value: number
}) {
  const color =
    tone === 'critical'
      ? 'text-red-700'
      : tone === 'resolved'
        ? 'text-emerald-700'
        : 'text-slate-950'

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-sm font-medium text-slate-500">{label}</div>
      <div className={`mt-2 text-3xl font-semibold ${color}`}>{value}</div>
    </div>
  )
}

function IssueRow({
  issue,
  onResolve,
}: {
  issue: ReconciliationIssue
  onResolve: (issue: ReconciliationIssue) => void
}) {
  return (
    <tr className="align-top">
      <td className="px-4 py-3 font-medium">
        {getSeverityLabel(issue.severity)}
      </td>
      <td className="px-4 py-3">{getWorkflowTypeLabel(issue.workflowType)}</td>
      <td className="px-4 py-3">{getIssueTypeLabel(issue.issueType)}</td>
      <td className="px-4 py-3">{issue.referenceCode ?? '-'}</td>
      <td className="px-4 py-3">
        {formatReconciliationAmount(issue.expectedAmount, issue.currency)}
      </td>
      <td className="px-4 py-3">
        {formatReconciliationAmount(issue.actualAmount, issue.currency)}
      </td>
      <td className="px-4 py-3">
        {formatReconciliationAmount(issue.difference, issue.currency)}
      </td>
      <td className="px-4 py-3">{getStatusLabel(issue.status)}</td>
      <td className="px-4 py-3">{formatDate(issue.detectedAt)}</td>
      <td className="px-4 py-3">
        {issue.status === 'open' ? (
          <button
            className="rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
            onClick={() => onResolve(issue)}
            type="button"
          >
            Résoudre
          </button>
        ) : (
          <span className="text-xs text-slate-500">Résolu</span>
        )}
      </td>
    </tr>
  )
}

function ResolvePanel({
  isSaving,
  issue,
  onCancel,
  onResolve,
}: {
  isSaving: boolean
  issue: ReconciliationIssue
  onCancel: () => void
  onResolve: (note: string) => void
}) {
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const validationError = validateResolutionNote(note)

    if (validationError) {
      setError(validationError)
      return
    }

    setError(null)
    onResolve(note.trim())
  }

  return (
    <form
      className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm"
      onSubmit={handleSubmit}
    >
      <h2 className="text-lg font-semibold text-slate-950">
        Résoudre {issue.referenceCode ?? issue.id}
      </h2>
      <label className="mt-4 block text-sm font-medium text-slate-700">
        Note de résolution
        <textarea
          className="mt-1 min-h-24 w-full rounded border border-slate-300 px-3 py-2 text-sm"
          onChange={(event) => setNote(event.target.value)}
          value={note}
        />
      </label>
      {error ? <p className="mt-2 text-sm text-red-700">{error}</p> : null}
      <div className="mt-4 flex gap-2">
        <button
          className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white disabled:bg-slate-400"
          disabled={isSaving}
          type="submit"
        >
          Enregistrer la résolution
        </button>
        <button
          className="rounded border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
          onClick={onCancel}
          type="button"
        >
          Annuler
        </button>
      </div>
    </form>
  )
}

function SelectFilter({
  children,
  label,
  onChange,
  value,
}: {
  children: React.ReactNode
  label: string
  onChange: (value: string) => void
  value: string
}) {
  return (
    <label className="text-sm font-medium text-slate-700">
      {label}
      <select
        className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        {children}
      </select>
    </label>
  )
}

function TextFilter({
  label,
  onChange,
  placeholder,
  type = 'text',
  value,
}: {
  label: string
  onChange: (value: string) => void
  placeholder?: string
  type?: string
  value: string
}) {
  return (
    <label className="text-sm font-medium text-slate-700">
      {label}
      <input
        className="mt-1 w-full rounded border border-slate-300 px-3 py-2 text-sm"
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type={type}
        value={value}
      />
    </label>
  )
}

function InlineState({ title }: { title: string }) {
  return <div className="p-6 text-sm text-slate-600">{title}</div>
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}
