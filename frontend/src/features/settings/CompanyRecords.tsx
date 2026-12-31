import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useReadQuery } from '../../shared/api/useReadQuery.ts'
import { AppApiError } from '../../shared/api/types.ts'
import { listAuditTimelineEvents } from '../auditTimeline/api.ts'
import { auditTimelineKeys } from '../auditTimeline/hooks.ts'
import { eventTitle, formatTimelineDate, getActorDisplayName } from '../auditTimeline/viewModel.ts'
import { AUTH_ME_QUERY_KEY } from '../auth/hooks.ts'
import type { Membership } from '../auth/types.ts'
import { getGoldAvailability } from '../companies/companyModules.ts'
import { CommandFeedback, InfoRow, Pages, Reading, Refresh } from './CompanyControls.tsx'
import { SettingsSurface } from './SettingsSurface.tsx'
import { getProfile, needsVerification, saveProfile, type CompanyProfile, type CompanyScope } from './companySettingsApi.ts'
import { settingsKey, useCommand } from './companySettingsHooks.ts'

const fields = [
  { id: 'name', label: 'Nom', max: 120 },
  { id: 'address', label: 'Adresse', max: 240 },
  { id: 'contact', label: 'Contact', max: 80 },
] as const
const activities = { mixed: 'Mixte', gold_trading: 'Or', transfer: 'Transferts' }

export function CompanyIdentity({ scope, manager }: { scope: CompanyScope; manager: Membership }) {
  const client = useQueryClient()
  const [editor, setEditor] = useState<CompanyProfile>()
  const [saved, setSaved] = useState(false)
  const key = settingsKey(scope, 'profile')
  const query = useReadQuery({
    queryKey: key, queryFn: () => getProfile(scope.companyId), refetchOnMount: 'always',
  })
  const profile = query.data
  const notice = getGoldAvailability(manager)
  if (query.error || query.isPaused || !profile || !query.isFetchedAfterMount) return <Reading query={query} label="Profil" />
  return <>
    <div className="ak-title">
      <h1 tabIndex={-1}>Profil de l’entreprise</h1>
      <button type="button" className="ak-btn" onClick={() => { setEditor(profile); setSaved(false) }}>Modifier</button>
    </div>
    {saved && <p role="status" className="ak-team-note">Modifications enregistrées.</p>}
    <dl>
      <InfoRow title="Nom">{profile.name}</InfoRow>
      <InfoRow title="Code de l’entreprise">{profile.code}</InfoRow>
      <InfoRow title="Activité">
        {activities[profile.businessType]}
        {notice && <p className="ak-team-muted">{notice}</p>}
      </InfoRow>
      <InfoRow title="Devise de référence">{profile.baseCurrency}</InfoRow>
      <InfoRow title="Contact">{profile.contact || 'Non renseigné'}</InfoRow>
      <InfoRow title="Adresse">{profile.address || 'Non renseignée'}</InfoRow>
    </dl>
    {editor && <EditCompany scope={scope} initial={editor}
      changed={profile.version !== editor.version}
      close={verify => {
        setEditor(undefined)
        if (verify) void query.refetch()
      }} done={updated => {
        setEditor(undefined)
        setSaved(true)
        client.setQueryData(key, updated)
        void client.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY })
      }} />}
  </>
}

function EditCompany({ scope, initial, changed, close, done }: {
  scope: CompanyScope; initial: CompanyProfile; changed: boolean
  close: (verify: boolean) => void; done: (updated: CompanyProfile) => void
}) {
  const [values, setValues] = useState({ name: initial.name ?? '', address: initial.address ?? '', contact: initial.contact ?? '' })
  const command = useCommand(scope, () => saveProfile({
    name: values.name.trim(), address: values.address.trim(), contact: values.contact.trim(),
    commandId: crypto.randomUUID(), version: initial.version,
  }, scope.companyId))
  const error = command.error instanceof AppApiError ? command.error : null
  const details = error?.details
  const conflicts = error?.errorCode === 'COMPANY_ALREADY_EXISTS' && details && typeof details === 'object' &&
    'fields' in details && Array.isArray(details.fields) ? details.fields : []
  const verify = changed || needsVerification(command.error) || (error?.statusCode === 409 && !conflicts.length)
  const blocked = verify || command.pending || command.wait > 0 || Boolean(conflicts.length) ||
    !fields.some(({ id }) => values[id].trim() !== initial[id]) || fields.some(({ id }) => !values[id].trim())
  return <SettingsSurface title="Modifier le profil" onClose={() => close(verify)} busy={command.pending}>
    <form className="ak-stack ak-team-form" onSubmit={event => {
      event.preventDefault()
      if (!blocked) command.run(done)
    }}>
      <p>{initial.name} · {initial.code}</p>
      {fields.map(({ id, label, max }) => <div key={id}>
        <label>{label}
          <input name={id} maxLength={max} value={values[id]} required data-autofocus={id === 'name' || undefined}
            disabled={command.pending} aria-invalid={conflicts.includes(id)}
            aria-describedby={conflicts.includes(id) ? 'conflict-' + id : undefined}
            onChange={event => {
              setValues({ ...values, [id]: event.target.value })
              if (conflicts.length) command.reset()
            }} />
        </label>
        {conflicts.includes(id) && <p className="ak-team-error" role="alert" id={'conflict-' + id}>
          {id === 'contact' ? 'Ce contact est déjà utilisé. Indiquez un autre contact.' : 'Ce nom est déjà utilisé. Choisissez un autre nom.'}
        </p>}
      </div>)}
      {changed && <p role="alert" className="ak-alert">Le profil a changé. Consultez la dernière version avant de continuer.</p>}
      {!conflicts.length && <CommandFeedback error={command.error} wait={command.wait} />}
      <div className="ak-actions">
        <button type="button" className="ak-btn" disabled={command.pending} onClick={() => close(verify)}>
          {verify ? 'Vérifier le profil' : 'Annuler'}
        </button>
        <button type="submit" className="ak-btn primary" disabled={blocked}>
          {command.pending ? 'Enregistrement…' : 'Enregistrer les modifications'}
        </button>
      </div>
    </form>
  </SettingsSurface>
}

const actions = [
  ['MEMBERSHIP_SUSPEND', 'Suspension'],
  ['MEMBERSHIP_REACTIVATE', 'Réactivation'],
  ['MEMBERSHIP_LEAVE', 'Départ volontaire'],
  ['MEMBERSHIP_REQUEST_RETURN', 'Demande de retour'],
  ['MEMBERSHIP_CANCEL_RETURN', 'Annulation du retour'],
  ['MEMBERSHIP_APPROVE_RETURN', 'Retour accepté'],
  ['MEMBERSHIP_REFUSE_RETURN', 'Retour refusé'],
  ['COMPANY_PROFILE_UPDATE', 'Modification du profil'],
]

export function CompanyActivity({ scope }: { scope: CompanyScope }) {
  const [page, setPage] = useState(1)
  const [action, setAction] = useState('')
  const filters = { page, limit: 15, action }
  const query = useReadQuery({
    queryKey: [...auditTimelineKeys.list(scope.companyId, filters), scope.userId, scope.membershipId],
    queryFn: () => listAuditTimelineEvents(filters), refetchOnMount: 'always',
  })
  const data = query.data
  return <>
    <div className="ak-title"><h1 tabIndex={-1}>Journal d’activité</h1><Refresh query={query} /></div>
    <div className="ak-team-bar">
      <select aria-label="Filtrer par action" value={action} onChange={event => { setAction(event.target.value); setPage(1) }}>
        <option value="">Toutes les actions</option>
        {actions.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
      </select>
      <Link className="ak-link" to="/app/audit-timeline">Consulter le journal d’audit</Link>
    </div>
    <p className="ak-team-muted">Seules les écritures comptables confirment un mouvement de fonds.</p>
    {query.error || query.isPaused || !data || !query.isFetchedAfterMount ? <Reading query={query} label="Journal" /> :
      data.logs.length === 0 ? <p className="ak-team-empty">Aucun événement dans cette sélection.</p> :
        <>
          {data.logs.map(log => <article key={log.id} className="ak-team-item">
            <div><strong>{eventTitle(log)}</strong>
              <small>{getActorDisplayName(log)}{log.targetCode && ' · ' + log.targetCode}</small>
              {actions.some(([name]) => name === log.action) && log.details !== null && typeof log.details === 'object' &&
                'reason' in log.details && typeof log.details.reason === 'string' && <small>{log.details.reason}</small>}
            </div>
            <time dateTime={log.occurredAt}>{formatTimelineDate(log.occurredAt)}</time>
          </article>)}
          <Pages page={data.pagination.page} pages={data.pagination.pages} change={value => {
            setPage(value)
            window.scrollTo(0, 0)
          }}>{data.pagination.total} événement{data.pagination.total > 1 ? 's' : ''}</Pages>
        </>}
  </>
}
