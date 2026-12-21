import { useEffect, useState } from 'react'
import { Mail } from 'lucide-react'
import { Link } from 'react-router-dom'
import { z } from 'zod'
import { AppApiError } from '../../shared/api/types.ts'
import { formatRole } from '../auth/formatRole.ts'
import { revokeInvitation } from '../invitations/api.ts'
import { useCompanyInvitations } from '../invitations/hooks.ts'
import { DELIVERY_LABELS, linkedMember, membershipLabel, STATUS_LABELS } from '../invitations/presentation.ts'
import type { InvitationCurrency, InvitationRole } from '../invitations/types.ts'
import { SettingsSurface } from './SettingsSurface.tsx'
import { CommandFeedback, Reading, Refresh, type TeamProps } from './CompanyControls.tsx'
import { MemberSummary } from './CompanyMembers.tsx'
import { actionMessage, needsVerification, sendInvitation, type CompanyScope, type Invite } from './companySettingsApi.ts'
import { settingsKey, useCommand, useDirectory, useRefreshInvitations } from './companySettingsHooks.ts'

function inScope(row: Invite, companyId: string) {
  return (typeof row.company === 'string' ? row.company : row.company?.id) === companyId
}
const delivery = (row: Invite) => DELIVERY_LABELS[row.deliveryStatus ?? 'unknown']
const validEmail = z.string().trim().email()

export function InviteForm({ scope, onClose, onSuccess }: {
  scope: CompanyScope; onClose: () => void; onSuccess: (message: string) => void
}) {
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<InvitationRole>('employee')
  const [currency, setCurrency] = useState<InvitationCurrency>('FCFA')
  const [amount, setAmount] = useState('0')
  const [invalid, setInvalid] = useState(false)
  const [missing, setMissing] = useState(false)
  const storage = settingsKey(scope, 'invitationCheck').join('.')
  const [unconfirmed, setUnconfirmed] = useState(() => sessionStorage.getItem(storage))
  const lookup = useCompanyInvitations(undefined, false, scope.membershipId)
  const refresh = useRefreshInvitations(scope.companyId)
  const command = useCommand(scope, async () => {
    const commandId = sessionStorage.getItem(storage) ?? crypto.randomUUID()
    sessionStorage.setItem(storage, commandId)
    try {
      const saved = await sendInvitation({
        email: email.trim(), role, commandId,
        ...(role === 'partner' && { currency, startingBalance: Number(amount) }),
      }, scope.companyId)
      sessionStorage.removeItem(storage)
      return saved
    } catch (error) {
      if (needsVerification(error)) setUnconfirmed(commandId)
      else sessionStorage.removeItem(storage)
      throw error
    }
  })
  function finish(saved: Invite) {
    refresh()
    onSuccess('Invitation créée. ' + delivery(saved) + '.')
  }
  async function check() {
    if (lookup.isFetching || !unconfirmed) return
    const result = await lookup.refetch({ cancelRefetch: false })
    if (result.isError || !result.data) return
    const matches = result.data.filter(row => inScope(row, scope.companyId) && row.commandId === unconfirmed)
    if (matches.length === 1) {
      sessionStorage.removeItem(storage)
      setUnconfirmed(null)
      finish(matches[0])
    } else setMissing(true)
  }

  const rejected = command.error instanceof AppApiError && [400, 409, 422].includes(command.error.statusCode)
  const emailError = invalid ? 'Saisissez une adresse e-mail valide.' : rejected ? actionMessage(command.error!) : null
  return <SettingsSurface title="Inviter un membre" onClose={onClose} busy={command.pending}>
    {unconfirmed ? <div className="ak-stack">
      <p role="alert" className="ak-alert">Résultat à vérifier pour {scope.companyName}. L’envoi de la dernière invitation n’est pas confirmé.</p>
      {missing && <div className="ak-stack">
        <p>Aucune invitation confirmée pour cette référence. Vous pouvez reprendre la même demande sans double envoi.</p>
        <button type="button" className="ak-link" onClick={() => { setUnconfirmed(null); command.reset() }}>
          Reprendre la demande
        </button>
      </div>}
      {lookup.error ? <Reading query={{ ...lookup, refetch: check }} label="Vérification" /> :
        <div className="ak-actions">
          <button type="button" className="ak-btn" onClick={onClose}>Fermer</button>
          <button type="button" className="ak-btn primary" disabled={lookup.isFetching} onClick={() => void check()}>
            {lookup.isFetching ? 'Vérification…' : 'Vérifier l’invitation'}
          </button>
        </div>}
    </div> : <form className="ak-stack ak-team-form" onSubmit={event => {
      event.preventDefault()
      if (!validEmail.safeParse(email).success) {
        setInvalid(true)
        event.currentTarget.querySelector<HTMLInputElement>('input[name=email]')?.focus()
        return
      }
      if (!command.wait && !command.pending) command.run(finish)
    }}>
      <p className="ak-team-note">Entreprise · <strong>{scope.companyName}</strong></p>
      <label>Adresse e-mail
        <input data-autofocus name="email" type="email" required placeholder="nom@entreprise.ml"
          aria-invalid={Boolean(emailError)} aria-describedby={emailError ? 'ak-invite-error' : undefined}
          disabled={command.pending} value={email} onChange={event => {
            setEmail(event.target.value)
            if (invalid) setInvalid(false)
            if (rejected) command.reset()
          }} />
      </label>
      {emailError && <p role="alert" className="ak-team-error" id="ak-invite-error">{emailError}</p>}
      <label>Rôle
        <select name="role" value={role} disabled={command.pending} onChange={event => setRole(event.target.value as InvitationRole)}>
          <option value="employee">Employé</option><option value="partner">Partenaire</option>
        </select>
      </label>
      {role === 'partner' && <>
        <label>Devise
          <select name="currency" value={currency} disabled={command.pending} onChange={event => setCurrency(event.target.value as InvitationCurrency)}>
            <option value="FCFA">FCFA</option><option value="GNF">GNF</option>
          </select>
        </label>
        <label>Solde initial
          <input name="startingBalance" type="number" inputMode="decimal" min="0" step="0.01" required
            value={amount} onChange={event => setAmount(event.target.value)} disabled={command.pending} />
        </label>
        <p className="ak-team-muted">Le solde sera crédité à l’acceptation de l’invitation.</p>
      </>}
      {!rejected && <CommandFeedback error={command.error} wait={command.wait} />}
      <div className="ak-actions">
        <button type="button" className="ak-btn" disabled={command.pending} onClick={onClose}>Annuler</button>
        <button className="ak-btn primary" type="submit" disabled={command.pending || command.wait > 0}>
          {command.pending ? 'Envoi…' : 'Envoyer l’invitation'}
        </button>
      </div>
    </form>}
  </SettingsSurface>
}

export function CompanyInvites({ scope, notify, onDenied }: TeamProps) {
  const query = useCompanyInvitations(undefined, true, scope.membershipId)
  const [active, setActive] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now)
  const denied = query.error instanceof AppApiError && [401, 403].includes(query.error.statusCode)
  useEffect(() => onDenied(denied), [denied, onDenied])
  useEffect(() => {
    let next = Infinity
    for (const row of query.data ?? []) {
      const expiry = Date.parse(row.expiresAt)
      if (row.status === 'pending' && expiry > now) next = Math.min(next, expiry)
    }
    if (!Number.isFinite(next)) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(2147483647, next - Date.now())))
    return () => window.clearTimeout(timer)
  }, [query.data, now])

  if (query.error || query.isPaused || !query.data || !query.isFetchedAfterMount) {
    return <Reading query={query} label="Suivi des invitations" />
  }
  const rows = query.data.filter(row => inScope(row, scope.companyId))
  const selected = rows.find(row => row.id === active)
  return <>
    <div className="ak-team-bar">
      <p>Une invitation acceptée reste dans l’historique, même après un départ.</p>
      <Refresh query={query} />
    </div>
    {rows.length === 0 && <p className="ak-team-empty">Aucune invitation envoyée.</p>}
    {rows.map(row => {
      const pending = row.status === 'pending'
      const expired = pending && Date.parse(row.expiresAt) <= now
      const member = linkedMember(row)
      return <div className="ak-team-item" key={row.id}>
        <Mail aria-hidden="true" size={20} />
        <div><strong>{row.email}</strong>
          <small>{formatRole(row.role)} · {STATUS_LABELS[expired ? 'expired' : row.status]}
            {row.status === 'accepted' && ' · ' + membershipLabel(member?.status)}
          </small>
          <small>{delivery(row)}{row.deliveryStatus === 'submitted' && ' · Livraison non confirmée'}</small>
          {pending && !expired && row.deliveryStatus !== 'submitted' &&
            <small>Le compte invité peut répondre depuis « Invitations reçues ».</small>}
          {expired && <small>Révoquez l’invitation avant d’en envoyer une nouvelle.</small>}
          {pending && row.role === 'partner' && row.startingBalance != null &&
            <small>Solde initial · {row.startingBalance.toLocaleString('fr-FR')} {row.currency}</small>}
        </div>
        {pending || member ?
          <button type="button" className={'ak-link' + (pending ? ' ak-team-error' : '')}
            disabled={query.isFetching} onClick={() => setActive(row.id)}>
            {pending ? 'Révoquer' : 'Voir le membre'}
          </button> :
          row.status === 'accepted' && <Link className="ak-link" to="/settings/activity">Consulter le journal</Link>}
      </div>
    })}
    {selected && (selected.status === 'pending'
      ? <Revoke scope={scope} invite={selected} onClose={() => setActive(null)} notify={notify} />
      : linkedMember(selected) && <LinkedPanel scope={scope} invite={selected} onClose={() => setActive(null)} />)}
  </>
}

type InviteDetails = { scope: CompanyScope; invite: Invite; onClose: () => void }

function Revoke({ scope, invite, onClose, notify }: InviteDetails & Pick<TeamProps, 'notify'>) {
  const refresh = useRefreshInvitations(scope.companyId)
  const command = useCommand(scope, () => revokeInvitation(invite.id))
  const uncertain = needsVerification(command.error)
  function close() {
    if (command.error) refresh()
    onClose()
  }
  return <SettingsSurface title="Révoquer l’invitation ?" onClose={close} busy={command.pending}>
    <div className="ak-stack">
      <p>{invite.email} · {scope.companyName}</p>
      <p>Cette invitation ne pourra plus être acceptée. Aucune adhésion ne sera suspendue.</p>
      <CommandFeedback error={command.error} wait={command.wait} />
      <div className="ak-actions">
        <button type="button" className="ak-btn" disabled={command.pending} onClick={close}>
          {uncertain ? 'Vérifier la liste' : 'Annuler'}
        </button>
        <button type="button" className="ak-btn danger" disabled={uncertain || command.pending || command.wait > 0}
          onClick={() => command.run(() => { onClose(); refresh(); notify('Invitation révoquée.') })}>
          {command.pending ? 'Révocation…' : 'Confirmer la révocation'}
        </button>
      </div>
    </div>
  </SettingsSurface>
}

function LinkedPanel({ scope, invite, onClose }: InviteDetails) {
  const query = useDirectory(scope)
  const verified = linkedMember(invite)
  const matches = query.data?.members.filter(member => member.reference === verified?.reference)
  const member = matches?.length === 1 ? matches[0] : null
  return <SettingsSurface title="Fiche du membre" onClose={onClose} panel>
    {query.error || query.isPaused || !query.isFetchedAfterMount || !query.data ? <Reading query={query} label="Annuaire" /> :
      <div className="ak-stack">
        {member && verified && member.status === verified.status && member.role === verified.role
          ? <MemberSummary member={member} scope={scope} />
          : <p className="ak-alert">Adhésion à vérifier</p>}
        <Link className="ak-link" to="/settings/members">Consulter les membres</Link>
      </div>}
  </SettingsSurface>
}
