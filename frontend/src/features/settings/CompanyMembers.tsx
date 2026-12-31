import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight, Search } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { AppApiError } from '../../shared/api/types.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { formatRole } from '../auth/formatRole.ts'
import { SettingsSurface } from './SettingsSurface.tsx'
import { CommandFeedback, InfoRow, Pages, Reading, Refresh, type TeamProps } from './CompanyControls.tsx'
import { changeMember, needsVerification, type CompanyScope, type Member, type MemberAction } from './companySettingsApi.ts'
import { settingsKey, useCommand, useDirectory, useRefreshInvitations } from './companySettingsHooks.ts'

const statuses = { active: 'En activité', suspended: 'Suspendus', left: 'Départs' }
const labels = { active: 'En activité', suspended: 'Adhésion suspendue', left: 'Départ enregistré' }
const actionLabels = {
  suspend: ['Suspendre', 'Confirmer la suspension'],
  reactivate: ['Réactiver', 'Confirmer la réactivation'],
  'approve-return': ['Accepter le retour', 'Confirmer le retour'],
  'refuse-return': ['Refuser le retour', 'Confirmer le refus'],
}
const permissionNames = new Map([
  ['remote_payout:view', 'Consultation'], ['remote_payout:deposit', 'Dépôt'],
  ['remote_payout:pay', 'Paiement'], ['remote_payout:manage_group', 'Gestion du groupe'],
])
const tints = ['#c4bdff', '#91dbce', '#ffd39a', '#a9ceff', '#ffbac9']
const pageSize = 15
const norm = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const pending = (member: Member) => member.status === 'left' && member.returnRequest?.status === 'pending'
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()

function Identity({ member }: { member: Member }) {
  return <span className="ak-member-id">
    <span className="ak-avatar" aria-hidden="true" style={{ background: tints[member.id.charCodeAt(member.id.length - 1) % tints.length] }}>
      {initials(member.name)}
    </span>
    <span><strong>{member.name || 'Nom non renseigné'}</strong><small>{member.reference}</small></span>
  </span>
}

type DirectoryView = {
  status: Member['status']; role: string; search: string; index: number; scroll: number
}

export function CompanyMembers({ scope, notify, onDenied }: TeamProps) {
  const query = useDirectory(scope)
  const denied = query.error instanceof AppApiError && [401, 403].includes(query.error.statusCode)
  useEffect(() => onDenied(denied), [denied, onDenied])
  const client = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const [viewKey] = useState(() => [...settingsKey(scope, 'directoryView'), location.key])
  const [initial] = useState(() => client.getQueryData<DirectoryView>(viewKey))
  const [status, setStatus] = useState<Member['status']>(initial?.status ?? 'active')
  const [role, setRole] = useState(initial?.role ?? '')
  const [search, setSearch] = useState(initial?.search ?? '')
  const [index, setIndex] = useState(initial?.index ?? 1)
  const ready = query.isFetchedAfterMount && !query.error && !query.isPaused && Boolean(query.data)
  // Save only within the live company cache. Search terms never go to a URL,
  // browser history or persistent storage. Navigation back restores this entry.
  useLayoutEffect(() => {
    if (ready && initial?.scroll) window.scrollTo(0, initial.scroll)
  }, [initial, ready])
  const [directoryKey] = useState(() => settingsKey(scope, 'members'))
  const companyId = scope.companyId
  useLayoutEffect(() => {
    if (!ready) return
    return () => {
      if (useCompaniesStore.getState().activeCompanyId === companyId &&
          client.getQueryData(directoryKey)) {
        client.setQueryData(viewKey, { status, role, search, index, scroll: window.scrollY })
      }
    }
  }, [client, companyId, directoryKey, index, ready, role, search, status, viewKey])
  const [selection, setSelection] = useState<{ token: string; id: string }>()
  const list = useRef<HTMLDivElement>(null)
  const selectedId = selection && selection.token === location.state?.memberPanel ? selection.id : null
  const directory = query.data
  if (query.isPaused || query.error || !directory || !query.isFetchedAfterMount) {
    return <Reading query={query} label="Annuaire" />
  }
  const { members, groupsWithoutPayer } = directory
  const filter = norm(search)
  const visible = (status === 'left' ? members.toSorted((a, b) => Number(pending(b)) - Number(pending(a))) : members).filter(member => member.status === status && (!role || role === member.role) &&
    norm(member.name + ' ' + member.reference).includes(filter))
  const pages = Math.ceil(visible.length / pageSize)
  const page = Math.max(1, Math.min(index, pages))
  const selected = members.find(member => member.id === selectedId)
  const returns = members.filter(pending)
  function showReturns() {
    setStatus('left')
    setRole('')
    setSearch('')
    setIndex(1)
  }
  function open(id: string) {
    // No member identifier, search or role in the URL or browser history.
    const token = crypto.randomUUID()
    setSelection({ id, token })
    navigate(location.pathname + location.search, { state: { memberPanel: token }, preventScrollReset: true })
  }

  return <>
    {groupsWithoutPayer.length > 0 && <p role="alert" className="ak-alert ak-team-banner">
      <strong>Groupe sans payeur</strong> · {groupsWithoutPayer.join(', ')}.
      {' '}Les paiements en attente sont conservés. Régularisez les droits dans la gestion des groupes.
    </p>}
    {returns.length > 0 && <div className="ak-team-note ak-team-banner">
      {returns.length === 1 ? 'Une demande de retour à examiner.' : returns.length + ' demandes de retour à examiner.'}
      {' '}<button type="button" className="ak-link" onClick={showReturns}>Voir les demandes</button>
    </div>}

    <div className="ak-member-states" role="group" aria-label="État de l’adhésion">
      {Object.entries(statuses).map(([value, label]) =>
        <button key={value} type="button" aria-label={label} aria-pressed={status === value}
          onClick={() => { setStatus(value as Member['status']); setIndex(1) }}>
          {label}<span>{members.filter(m => m.status === value).length}</span>
        </button>)}
    </div>
    <div className="ak-member-filters">
      <label><Search aria-hidden="true" size={19} />
        <input aria-label="Rechercher un membre" type="search" placeholder="Nom ou repère" name="search"
          value={search} onChange={event => { setSearch(event.target.value); setIndex(1) }} />
      </label>
      <select aria-label="Filtrer par rôle" name="filterRole" value={role} onChange={event => { setRole(event.target.value); setIndex(1) }}>
        <option value="">Tous les rôles</option>
        {['manager', 'employee', 'partner'].map(value => <option key={value} value={value}>{formatRole(value)}</option>)}
      </select>
      <Refresh query={query} />
      {Boolean(role || search) && <button type="button" className="ak-link" onClick={() => {
        setRole(''); setSearch(''); setIndex(1)
      }}>Réinitialiser</button>}
    </div>

    <div ref={list} className="ak-member-list">
      <div className="ak-member-grid ak-member-head" aria-hidden="true">
        <span>Membre</span><span>Rôle</span><span>État de l’adhésion</span>
      </div>
      {visible.length === 0 && <p role="status" className="ak-team-empty">Aucun membre dans cette sélection.</p>}
      {visible.slice((page - 1) * pageSize, page * pageSize).map(member =>
        <button key={member.id} type="button" onClick={() => open(member.id)}
          className="ak-member-grid ak-member-row" aria-haspopup="dialog"
          aria-label={`Voir le membre · ${member.name} · ${member.reference}`}
          aria-describedby={'state-' + member.id}>
          <Identity member={member} />
          <span className="ak-member-role">{formatRole(member.role)}</span>
          <span id={'state-' + member.id} className="ak-member-state" data-state={member.status}>
            <span>{formatRole(member.role)} · </span>{pending(member) ? 'Retour demandé' : labels[member.status]}
          </span>
          <ChevronRight aria-hidden="true" size={18} />
        </button>)}
    </div>
    {visible.length > 0 && <Pages page={page} pages={pages} change={value => {
      setIndex(value)
      window.requestAnimationFrame(() => {
        list.current?.scrollIntoView({ block: 'start' })
        list.current?.querySelector('button')?.focus({ preventScroll: true })
      })
    }}>{visible.length} membre{visible.length > 1 ? 's' : ''}</Pages>}

    {selectedId && (selected
      ? <MemberPanel key={selectedId} member={selected} scope={scope} close={() => navigate(-1)} notify={notify} />
      : <SettingsSurface panel title="Fiche du membre" onClose={() => navigate(-1)}>
          <p role="status">Cette adhésion n’est plus disponible.</p>
        </SettingsSurface>)}
  </>
}

function permissions(values: string[]) {
  return values.map(text => permissionNames.get(text) ?? 'Droit spécifique').join(', ')
}

export function MemberSummary({ member, scope }: { member: Member; scope: CompanyScope }) {
  return <>
    <Identity member={member} />
    <dl>
      <InfoRow title="Entreprise">{scope.companyName}</InfoRow>
      <InfoRow title={member.status === 'left' ? 'Ancien rôle' : 'Rôle actuel'}>{formatRole(member.role)}</InfoRow>
      <InfoRow title="État actuel">{labels[member.status]}</InfoRow>
      <InfoRow title="Droits du rôle">
        {member.status !== 'active' ? 'Aucun accès à cette entreprise.'
          : member.role === 'manager' ? 'Gestion de l’entreprise et de ses membres.'
          : member.role === 'employee' ? 'Consultation des transactions dans les modules activés.'
          : 'Consultation de ses propres transactions dans les modules activés.'}
      </InfoRow>
      {member.status === 'active' && member.permissions.length > 0 &&
        <InfoRow title="Droits spécifiques">{permissions(member.permissions)}</InfoRow>}
      {member.status === 'active' && member.groups.map(group => <InfoRow key={group.name} title={group.name}>
        {group.role === 'supervisor' ? 'Superviseur' : 'Agent'}
        {group.permissions.length > 0 && <small className="ak-team-muted">{permissions(group.permissions)}</small>}
      </InfoRow>)}
    </dl>
    {pending(member) && <div className="ak-team-note">
      <strong>Retour demandé</strong> · {formatRole(member.returnRequest!.role)}
      <p>Cette demande n’accorde aucun accès.</p>
    </div>}
  </>
}

function MemberPanel({ member, scope, close, notify }: {
  member: Member; scope: CompanyScope; close: () => void; notify: (message: string) => void
}) {
  const [decision, setDecision] = useState<{ action: MemberAction; snapshot: Member }>()
  const [reason, setReason] = useState('')
  const [accepted, setAccepted] = useState(false)
  const client = useQueryClient()
  const refresh = useRefreshInvitations(scope.companyId)
  const action = decision?.action
  const command = useCommand(scope, () => changeMember(decision!.snapshot, decision!.action, reason.trim()))
  const allowed: MemberAction[] = member.id === scope.membershipId ? []
    : pending(member) ? ['approve-return', 'refuse-return']
    : member.role === 'manager' ? []
    : member.status === 'active' ? ['suspend']
    : member.status === 'suspended' ? ['reactivate'] : []
  const returning = action === 'approve-return'
  const requireConsent = returning || action === 'reactivate'
  const stale = decision && (!allowed.includes(decision.action) || member.version !== decision.snapshot.version ||
    member.reference !== decision.snapshot.reference || member.role !== decision.snapshot.role ||
    member.returnRequest?.id !== decision.snapshot.returnRequest?.id ||
    member.returnRequest?.role !== decision.snapshot.returnRequest?.role ||
    member.lastPayerGroups.join('\n') !== decision.snapshot.lastPayerGroups.join('\n'))
  const refreshRequired = needsVerification(command.error) ||
    command.error instanceof AppApiError && [401, 403, 404, 409].includes(command.error.statusCode)
  function refetch() {
    void client.invalidateQueries({ queryKey: settingsKey(scope, 'members') }).then(() => {
      // If refetch removed the focused origin row, give the list a stable target.
      window.requestAnimationFrame(() => {
        if (document.activeElement === document.body) {
          document.querySelector<HTMLElement>('.ak-settings .ak-title h1')?.focus({ preventScroll: true })
        }
      })
    })
    refresh()
  }
  const blocked = stale || refreshRequired || command.pending || command.wait > 0 ||
    (requireConsent && !accepted) || (!returning && !reason.trim())

  return <SettingsSurface panel title={action ? actionLabels[action][0] : 'Fiche du membre'}
    onClose={() => { if (refreshRequired) refetch(); close() }} busy={command.pending}>
    {!action ? <div className="ak-stack">
      <MemberSummary member={member} scope={scope} />
      <div className="ak-actions">
        {allowed.map(value => <button type="button" key={value}
          className={'ak-btn ' + (value === 'suspend' ? 'danger' : value === 'refuse-return' ? '' : 'primary')}
          onClick={() => setDecision({ action: value, snapshot: member })}>
          {actionLabels[value][0]}
        </button>)}
      </div>
    </div> : <form className="ak-stack ak-team-form" onSubmit={event => {
      event.preventDefault()
      if (blocked) return
      command.run(() => {
        notify(({ suspend: 'Adhésion suspendue.', reactivate: 'Adhésion réactivée.',
          'approve-return': 'Retour accepté.', 'refuse-return': 'Retour refusé.' })[action])
        close()
        refetch()
      })
    }}>
      <div className="ak-team-note">
        <strong>{member.name} · {member.reference}</strong>
        <p>{scope.companyName} · {formatRole(member.role)}</p>
      </div>
      {action === 'suspend' && <>
        <p>L’accès à cette entreprise et les droits de groupe seront retirés immédiatement.
          Les soldes et opérations en cours seront conservés.</p>
        {member.lastPayerGroups.length > 0 && <p className="ak-alert" role="alert">
          Ce membre est le dernier payeur des groupes suivants · {member.lastPayerGroups.join(', ')}.
          Les paiements resteront en attente. Organisez le remplacement dans chaque groupe.
        </p>}
      </>}
      {action === 'refuse-return' && <p>Le membre restera sans accès. Une nouvelle demande sera possible.</p>}
      {requireConsent && <label className="ak-team-check">
        <input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} required />
        <span>Je confirme le rôle « {formatRole(returning ? member.returnRequest!.role : member.role)} »
          sans droits supplémentaires, sans groupe ni droit de paiement rétabli.</span>
      </label>}
      {!returning && <label>Motif
        <textarea name="reason" required maxLength={300} value={reason} aria-describedby="reason-tip"
          onChange={event => setReason(event.target.value)} />
      </label>}
      {!returning && <small id="reason-tip" className="ak-team-muted">Sans code, téléphone, adresse, lien ni saut de ligne.</small>}
      {stale && <p className="ak-alert" role="alert">L’adhésion a changé. Consultez ses droits actuels avant de continuer.</p>}
      <CommandFeedback error={command.error} wait={command.wait} />
      <div className="ak-actions">
        {refreshRequired ? <button type="button" className="ak-btn" onClick={() => { close(); refetch() }}>
          Vérifier la liste</button> :
          <button type="button" className="ak-btn" disabled={command.pending} onClick={() => {
            setDecision(undefined); setReason(''); setAccepted(false); command.reset()
          }}>Annuler</button>}
        <button type="submit" className={'ak-btn ' + (requireConsent ? 'primary' : 'danger')} disabled={blocked}>
          {command.pending ? 'Enregistrement…' : actionLabels[action][1]}
        </button>
      </div>
    </form>}
  </SettingsSurface>
}
