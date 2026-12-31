import { useState, type ReactNode } from 'react'

import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { JournalEvidence, OutcomeFilter } from '../evidence.tsx'
import { useAuditTimeline } from '../hooks.ts'
import type { AuditTimelineEvent, AuditTimelineFilters } from '../types.ts'
import {
  AUDIT_ACTION_OPTIONS,
  AUDIT_COLLECTION_OPTIONS,
  eventOutcome,
  eventTitle,
  formatTimelineDate,
  getActorDisplayName,
  getAuditActionLabel,
  getCategoryLabel,
  getDetailEntries,
  getMetadataChips,
  getTimelineReference,
} from '../viewModel.ts'

export function AuditTimelinePage() {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const meQuery = useMe()
  const activeMembership = meQuery.data?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const isManager = activeMembership?.role === 'manager'
  const [filters, setFilters] = useState<AuditTimelineFilters>({
    limit: 25,
    page: 1,
  })
  const [selectedLogId, setSelectedLogId] = useState<string | null>(null)
  const timelineQuery = useAuditTimeline(filters)
  const logs = timelineQuery.data?.logs ?? []
  const selectedLog = logs.find(log => log.id === selectedLogId) ?? logs[0] ?? null
  const pagination = timelineQuery.data?.pagination
  const summary = timelineQuery.data?.summary ?? {
    security: 0,
    today: 0,
    total: 0,
  }

  function updateFilter(key: keyof AuditTimelineFilters, value: string) {
    setSelectedLogId(null)
    setFilters((current) => ({
      ...current,
      [key]: value,
      page: 1,
    }))
  }

  if (meQuery.isLoading) {
    return <InlineState title="Vérification des droits d’audit" />
  }

  if (!activeCompanyId) {
    return <InlineState title="Sélectionnez une entreprise pour consulter le journal." />
  }

  if (!isManager) {
    return (
      <InlineState title="Votre rôle ne donne pas accès au journal d’audit." />
    )
  }

  return (
    <section className="space-y-6">
      <header className="flex flex-col gap-4 rounded-lg border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-950">
            Journal d’audit
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Ce journal compte les demandes et les événements. Seules les écritures
            comptables confirment les mouvements de fonds.
          </p>
        </div>
        <button
          className="rounded bg-slate-950 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
          disabled={timelineQuery.isFetching}
          onClick={() => void timelineQuery.refetch()}
          type="button"
        >
          {timelineQuery.isFetching ? 'Actualisation…' : 'Actualiser'}
        </button>
      </header>

      <section className="grid gap-4 md:grid-cols-3">
        <MetricCard label="Événements affichés" value={summary.total} />
        <MetricCard label="Aujourd’hui" value={summary.today} />
        <MetricCard label="Événements de sécurité" value={summary.security} />
      </section>

      <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
          <SelectFilter
            label="Action"
            onChange={(value) => updateFilter('action', value)}
            value={filters.action ?? ''}
          >
            <option value="">Toutes les actions</option>
            {AUDIT_ACTION_OPTIONS.map((action) => (
              <option key={action} value={action}>
                {getAuditActionLabel(action)}
              </option>
            ))}
          </SelectFilter>
          <SelectFilter
            label="Activité"
            onChange={(value) => updateFilter('collectionName', value)}
            value={filters.collectionName ?? ''}
          >
            <option value="">Toutes les activités</option>
            {AUDIT_COLLECTION_OPTIONS.map((collectionName) => (
              <option key={collectionName} value={collectionName}>
                {getCategoryLabel(collectionName)}
              </option>
            ))}
          </SelectFilter>
          <OutcomeFilter
            value={filters.outcome ?? ''}
            onChange={value => updateFilter('outcome', value)}
          />
          <TextFilter
            label="Du"
            onChange={(value) => updateFilter('from', value)}
            type="date"
            value={filters.from ?? ''}
          />
          <TextFilter
            label="Au"
            onChange={(value) => updateFilter('to', value)}
            type="date"
            value={filters.to ?? ''}
          />
          <TextFilter
            label="Rechercher"
            onChange={(value) => updateFilter('search', value)}
            placeholder="Code de référence"
            value={filters.search ?? ''}
          />
        </div>
      </section>

      {timelineQuery.isLoading ? (
        <InlineState title="Chargement du journal" />
      ) : timelineQuery.error ? (
        <InlineState title="Impossible de charger le journal" />
      ) : logs.length === 0 ? (
        <InlineState title="Aucun événement ne correspond aux filtres." />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
          <section aria-label="Événements" className="min-w-0 space-y-3">
            {logs.map((log) => (
              <TimelineEventCard
                isSelected={selectedLog?.id === log.id}
                key={log.id}
                log={log}
                onSelect={() => {
                  setSelectedLogId(log.id)
                  document.getElementById('audit-details')?.focus()
                }}
              />
            ))}
            {pagination && pagination.pages > 1 && (
              <nav aria-label="Pages du journal" className="flex flex-wrap items-center justify-between gap-3">
                {[-1, 1].map(step => (
                  <button
                    key={step}
                    type="button"
                    className="min-h-11 rounded border border-slate-300 px-3 text-sm disabled:opacity-50"
                    disabled={step < 0 ? pagination.page <= 1 : pagination.page >= pagination.pages}
                    onClick={() => {
                      setSelectedLogId(null)
                      setFilters(current => ({ ...current, page: pagination.page + step }))
                    }}
                  >
                    {step < 0 ? 'Page précédente' : 'Page suivante'}
                  </button>
                ))}
                <span className="text-sm">Page {pagination.page} sur {pagination.pages}</span>
              </nav>
            )}
          </section>
          <AuditDetailPanel log={selectedLog} />
        </div>
      )}
    </section>
  )
}

function MetricCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      <div className="text-sm font-medium text-slate-500">{label}</div>
      <div className="mt-2 text-3xl font-semibold text-slate-950">{value}</div>
    </div>
  )
}

function TimelineEventCard({
  isSelected,
  log,
  onSelect,
}: {
  isSelected: boolean
  log: AuditTimelineEvent
  onSelect: () => void
}) {
  const outcome = eventOutcome(log)
  const chips = !outcome || outcome === 'recorded' ? getMetadataChips(log) : []

  return (
    <article
      data-outcome={outcome}
      className={`rounded-lg border bg-white p-4 shadow-sm transition ${
        isSelected ? 'border-slate-950 ring-1 ring-slate-950' : 'border-slate-200'
      }`}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {formatTimelineDate(log.occurredAt)}
          </div>
          <h2 className="mt-2 text-base font-semibold text-slate-950">
            {eventTitle(log)}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {getActorDisplayName(log)}
            {log.actor.email && log.actor.name ? ` - ${log.actor.email}` : ''}
          </p>
        </div>
        <button
          className="rounded border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
          aria-controls="audit-details"
          aria-pressed={isSelected}
          onClick={onSelect}
          type="button"
        >
          Voir les détails
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-xs">
        <span className="rounded bg-slate-100 px-2 py-1 font-medium text-slate-700">
          {getTimelineReference(log)}
        </span>
        <span className="rounded bg-slate-100 px-2 py-1 font-medium text-slate-700">
          {getCategoryLabel(log.category)}
        </span>
        {chips.map((chip) => (
          <span
            className="rounded border border-slate-200 px-2 py-1 text-slate-600"
            key={chip}
          >
            {chip}
          </span>
        ))}
      </div>
    </article>
  )
}

function AuditDetailPanel({ log }: { log: AuditTimelineEvent | null }) {
  if (!log) {
    return <InlineState title="Sélectionnez un événement pour consulter ses détails." />
  }

  return (
    <aside id="audit-details" tabIndex={-1} aria-live="polite" className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 shadow-sm xl:sticky xl:top-6 xl:self-start">
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
        Détails de l’événement
      </div>
      <h2 className="mt-2 text-lg font-semibold text-slate-950">
        {eventTitle(log)}
      </h2>
      <dl className="mt-4 space-y-3 text-sm">
        <DetailRow label="Référence" value={getTimelineReference(log)} />
        <DetailRow label="Activité" value={getCategoryLabel(log.collectionName)} />
        <DetailRow label="Catégorie" value={getCategoryLabel(log.category)} />
        <DetailRow label="Auteur" value={getActorDisplayName(log)} />
        <DetailRow label="Date et heure" value={formatTimelineDate(log.occurredAt)} />
      </dl>
      <JournalEvidence log={log} />
      {log.collectionName === 'FinancialIntentClosure' ? (
        <p className="mt-4 rounded bg-slate-100 p-3 text-sm text-slate-800">
          Le serveur a bloqué toute exécution tardive de cette tentative.
        </p>
      ) : (
        <>
          <DetailSection title={eventOutcome(log) === 'legacy' ? 'Données de la demande' : 'Métadonnées'} value={log.details} />
          <DetailSection title="Modifications" value={log.changes} />
        </>
      )}
    </aside>
  )
}

function DetailSection({ title, value }: { title: string; value: unknown }) {
  const entries = getDetailEntries(value)

  return (
    <div className="mt-5 border-t border-slate-200 pt-4">
      <h3 className="text-sm font-semibold text-slate-950">{title}</h3>
      {entries.length > 0 ? (
        <dl className="mt-3 space-y-2 text-sm">
          {entries.map(([label, entryValue]) => (
            <DetailRow key={label} label={label} value={entryValue} />
          ))}
        </dl>
      ) : (
        <p className="mt-2 text-sm text-slate-500">Aucune donnée à afficher.</p>
      )}
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[120px_minmax(0,1fr)]">
      <dt className="font-medium text-slate-500">{label}</dt>
      <dd className="break-words text-slate-900">{value}</dd>
    </div>
  )
}

function SelectFilter({
  children,
  label,
  onChange,
  value,
}: {
  children: ReactNode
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
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600 shadow-sm">
      {title}
    </div>
  )
}
