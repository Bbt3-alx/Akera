import { useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Copy, Info, Search, UserRoundPlus } from 'lucide-react'
import Dialog, { money } from './Dialog'
import type { ManagerProps, ManagerMember } from './types'

const roles = {
  manager: 'Gestionnaire',
  correspondent: 'Correspondant',
  employee: 'Employé',
  buyer: 'Acheteur',
}
const labels = {
  active: 'En activité',
  invited: 'En attente',
  suspended: 'Suspendu',
  left: 'Départ',
  revoked: 'Révoquée',
}
const verbs = {
  invite: 'Créer l’invitation',
  update: 'Enregistrer',
  resend: 'Renouveler l’invitation',
  revoke: 'Révoquer l’invitation',
  suspend: 'Suspendre l’accès',
  activate: 'Réactiver l’accès',
  return: 'Accepter le retour',
  deny: 'Refuser le retour',
}
type Operation = keyof typeof verbs
const rights = [
  ['pay', 'Payer depuis sa caisse'],
  ['collect', 'Récupérer les FCFA'],
  ['exchange', 'Conclure un change'],
]
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const pendingInvite = (m: ManagerMember) => m.status === 'invited' || m.status === 'revoked'
const expired = (m: ManagerMember) =>
  m.status === 'invited' && m.expiresAt && Date.parse(m.expiresAt) <= new Date().getTime()
const prettyRate = (rate: number) => rate.toLocaleString('fr-FR', { maximumFractionDigits: 8 })
function access(member: ManagerMember) {
  if (member.status === 'left' || member.status === 'suspended')
    return member.returnRequested ? 'Retour demandé' : 'Accès fermé'
  if (member.role !== 'employee')
    return member.role === 'correspondent' ? 'Son établissement' : 'Entreprise'
  return (
    rights
      .filter(([key]) => member.permissions.includes(key))
      .map(([, text]) => text)
      .join(' · ') || 'Aucun droit financier'
  )
}
function Person({ member, index }: { member: ManagerMember; index: number }) {
  return (
    <span className="eq-id">
      <span className={'eq-avatar eq-c' + ((index % 4) + 1)} aria-hidden>
        {member.name
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => word[0])
          .join('')
          .toLocaleUpperCase('fr')}
      </span>
      <span>
        {member.name}
        <small>{pendingInvite(member) ? member.email : member.id.slice(-8).toUpperCase()}</small>
      </span>
    </span>
  )
}
function MemberBadge({ member }: { member: ManagerMember }) {
  return (
    <span className={'eq-status eq-' + (member.status === 'invited' ? 'pending' : member.status)}>
      {expired(member) ? 'Expirée' : labels[member.status]}
    </span>
  )
}

type ActionProps = {
  member?: ManagerMember
  operation: Operation
  context: ManagerProps
  cancel: () => void
  done: (notice: string, id: string) => void
}
function MemberAction({ member, operation, context, cancel, done }: ActionProps) {
  const { pending, state, run } = context
  const [error, setError] = useState('')
  const [role, setRole] = useState(member?.role ?? 'employee')
  const [revision] = useState(state.revision)
  const invite = operation === 'invite'
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending || state.revision !== revision) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const pin = fields.get('pin')
    const rate = Number(fields.get('rate'))
    const access =
      role === 'employee' ? { permissions: fields.getAll('rights') } : { rate: rate ? rate / 5000 : null }
    setError('')
    try {
      const result = invite
        ? await run('invite', {
            name: fields.get('name'),
            email: fields.get('email'),
            pin,
            role,
            ...access,
          })
        : await run('member', {
            id: member?.id,
            operation,
            pin,
            reason: fields.get('reason'),
            ...(operation === 'update' ? access : {}),
          })
      done(
        invite || operation === 'resend' ? 'Invitation prête à partager.' : 'Modifications enregistrées.',
        member?.id ?? String(result.id),
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Opération non confirmée. Vérifiez la fiche.')
    } finally {
      const field = form.elements.namedItem('pin')
      if (field instanceof HTMLInputElement) field.value = ''
    }
  }
  return (
    <form className="stack" onSubmit={submit}>
      {invite ? (
        <>
          <label>
            Nom complet
            <input required name="name" maxLength={180} autoComplete="off" />
          </label>
          <label>
            Adresse e-mail
            <input required type="email" name="email" maxLength={254} autoComplete="off" />
          </label>
          <label>
            Rôle
            <select
              value={role}
              onChange={(event) => setRole(event.target.value as ManagerMember['role'])}
            >
              <option value="employee">Employé</option>
              <option value="correspondent">Correspondant</option>
            </select>
          </label>
        </>
      ) : (
        <p>
          {member?.name}
          <br />
          <small>
            {member?.email} · {roles[role]}
          </small>
        </p>
      )}
      {(invite || operation === 'update') &&
        (role === 'employee' ? (
          <fieldset className="stacked">
            <legend className="label">Habilitations de l’employé</legend>
            {rights.map(([id, label]) => (
              <label className="check" key={id}>
                <input
                  type="checkbox"
                  name="rights"
                  value={id}
                  defaultChecked={member?.permissions.includes(id)}
                />
                {label}
              </label>
            ))}
            <small>Seul le gestionnaire peut émettre un ordre de retrait.</small>
          </fieldset>
        ) : (
          <label>
            Taux individuel en GNF pour 5 000 FCFA
            <input
              type="number"
              name="rate"
              inputMode="decimal"
              min="0.000001"
              step="any"
              defaultValue={member?.rate ? Number((member.rate * 5000).toFixed(8)) : ''}
            />
            <small>
              Pour appliquer le taux général de {prettyRate(state.settings.rate * 5000)} GNF, laisser ce
              champ vide.
            </small>
          </label>
        ))}
      {['suspend', 'activate', 'return', 'deny'].includes(operation) && (
        <label>
          Motif de la décision
          <input name="reason" required maxLength={300} />
        </label>
      )}
      {invite && (
        <p className="note">
          Vous pourrez copier l’invitation après confirmation. Aucun accès avant acceptation.
        </p>
      )}
      {operation === 'resend' && (
        <p className="notice">L’ancien code ne sera plus utilisable. Les avoirs restent inchangés.</p>
      )}
      {operation === 'revoke' && (
        <p className="notice">Le code de cette invitation deviendra inutilisable.</p>
      )}
      <label>
        PIN de transaction
        <input
          required
          type="password"
          name="pin"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          autoComplete="off"
        />
      </label>
      <p role="alert">
        {state.revision !== revision ? 'La fiche a changé. Revenez à la fiche pour la relire.' : error}
      </p>
      <footer className="formfoot">
        <button type="button" className="btn large" disabled={pending} onClick={cancel}>
          Annuler
        </button>
        <button className="btn large primary" disabled={pending || state.revision !== revision}>
          {pending ? 'Confirmation…' : verbs[operation]}
        </button>
      </footer>
    </form>
  )
}

function MemberDetails({
  member,
  context,
  act,
}: {
  member: ManagerMember
  context: ManagerProps
  act: (op: Operation) => void
}) {
  const { state, hidden, go } = context
  const [message, setMessage] = useState('')
  const invite = pendingInvite(member)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(member.invitationCode!)
      setMessage('Code copié.')
    } catch {
      setMessage('Sélectionnez le code pour le copier manuellement.')
    }
  }
  const action = (op: Operation, label = verbs[op]) => (
    <button className="btn" onClick={() => act(op)}>
      {label}
    </button>
  )
  return (
    <>
      <div className="pair">
        <Person member={member} index={state.members.indexOf(member)} />
        <MemberBadge member={member} />
      </div>
      <dl>
        <div className="line">
          <dt>Entreprise</dt>
          <dd>{state.companyName}</dd>
        </div>
        <div className="line">
          <dt>Rôle</dt>
          <dd>{roles[member.role]}</dd>
        </div>
        {!invite && (
          <div className="line">
            <dt>Adresse e-mail</dt>
            <dd>{member.email}</dd>
          </div>
        )}
        <div className="line">
          <dt>Référence</dt>
          <dd>{member.id}</dd>
        </div>
        {member.role === 'correspondent' && (
          <>
            <div className="line">
              <dt>Avoir de l’entreprise</dt>
              <dd>{money(member.gnf, 'GNF', hidden)}</dd>
            </div>
            <div className="line">
              <dt>{member.rate ? 'Taux individuel' : 'Taux général'}</dt>
              <dd>{prettyRate(member.rate ?? state.settings.rate)} GNF / FCFA</dd>
            </div>
          </>
        )}
        {member.role === 'employee' && (
          <div className="line">
            <dt>Caisse individuelle</dt>
            <dd>
              {member.id in state.cash ? money(state.cash[member.id], 'FCFA', hidden) : 'Indisponible'}
            </dd>
          </div>
        )}
      </dl>
      {member.status === 'invited' && member.invitationCode && !expired(member) && (
        <div className="stacked">
          <label>
            Code d’invitation
            <input readOnly value={member.invitationCode} onFocus={(e) => e.target.select()} />
          </label>
          {member.expiresAt && (
            <small>Expire le {new Date(member.expiresAt).toLocaleString('fr-FR')}</small>
          )}
          <button className="btn" onClick={copy}>
            <Copy size={16} />
            Copier le code
          </button>
          <p role="status">{message}</p>
        </div>
      )}
      <div>
        <h3>{invite ? 'Accès après acceptation' : 'Accès'}</h3>
        <p className="note">{access(member)}</p>
      </div>
      {member.role === 'correspondent' && (
        <div className="row">
          <button className="link" onClick={() => go('reservations')}>
            Engagements
          </button>
          <button className="link" onClick={() => go('advances', member.id)}>
            Avances
          </button>
        </div>
      )}
      {!invite && (
        <button className="btn" onClick={() => go('audit', member.userId)}>
          Activité du membre
        </button>
      )}
      {member.role !== 'manager' && (
        <div className="stacked">
          {(member.status === 'active' || member.status === 'invited' || member.status === 'suspended') &&
            action(
              'update',
              member.role === 'employee' ? 'Modifier les droits' : 'Modifier le taux individuel',
            )}
          {invite && action('resend')}
          {member.status === 'invited' && action('revoke')}
          {member.status === 'active' && action('suspend')}
          {member.status === 'suspended' && action('activate')}
          {member.status === 'left' && member.returnRequested && (
            <>
              {action('return')}
              {action('deny')}
            </>
          )}
        </div>
      )}
    </>
  )
}

export default function ManagerTeam(context: ManagerProps) {
  const { state, pending, selected } = context
  const roster = state.members.filter((m) => m.role !== 'buyer')
  const linkedMember = roster.find((m) => m.id === selected)
  const [tab, setTab] = useState(
    selected === 'invitations' || (linkedMember && pendingInvite(linkedMember)) ? 'invites' : 'members',
  )
  const [status, setStatus] = useState<string>(
    linkedMember && !pendingInvite(linkedMember) ? linkedMember.status : 'active',
  )
  const [role, setRole] = useState('')
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(1)
  const [focusId, setFocusId] = useState(selected)
  const [overview, setOverview] = useState(false)
  const [operation, setOperation] = useState<Operation>()
  const [notice, setNotice] = useState('')
  const invites = tab === 'invites'
  const filtered = roster.filter(
    (m) =>
      (invites ? pendingInvite(m) : m.status === status) &&
      (!role || m.role === role) &&
      fold([m.name, m.id, m.email].join(' ')).includes(fold(query)),
  )
  const member = roster.find((m) => m.id === focusId)
  const last = Math.max(1, Math.ceil(filtered.length / 10))
  const page = Math.min(current, last)
  const start = (page - 1) * 10
  const choose = (next: string) => {
    setTab(next)
    setQuery('')
    setRole('')
    setCurrent(1)
    setNotice('')
  }
  const close = () => {
    if (pending) return
    if (linkedMember) return context.go('team')
    setOverview(false)
    setFocusId(undefined)
    setOperation(undefined)
  }
  return (
    <section className="eq-area">
      <div className="eq-heading eq-directory">
        <h1>Équipe</h1>
        <button id="eqScope" aria-haspopup="dialog" onClick={() => setOverview(true)}>
          Annuaire de {state.companyName}
          <Info size={15} />
        </button>
        <button
          id="eqInvite"
          className="btn"
          aria-haspopup="dialog"
          onClick={() => setOperation('invite')}
        >
          Inviter <UserRoundPlus size={17} />
        </button>
      </div>
      <div className="eq-tools">
        <div className="eq-tabs" role="group" aria-label="Liste à afficher">
          <button aria-pressed={!invites} onClick={() => choose('members')}>
            Membres
          </button>
          <button aria-pressed={invites} onClick={() => choose('invites')}>
            Invitations
          </button>
        </div>
        <div className="eq-filters">
          {!invites && (
            <select
              aria-label="Filtrer par état"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value)
                setCurrent(1)
              }}
            >
              <option value="active">En activité</option>
              <option value="suspended">Suspendus</option>
              <option value="left">Départs</option>
            </select>
          )}
          <select
            aria-label="Filtrer par rôle"
            value={role}
            onChange={(e) => {
              setRole(e.target.value)
              setCurrent(1)
            }}
          >
            <option value="">Tous les rôles</option>
            {!invites && <option value="manager">Gestionnaire</option>}
            <option value="employee">Employé</option>
            <option value="correspondent">Correspondant</option>
          </select>
          <label className="eq-search">
            <Search size={16} />
            <input
              id="eqSearch"
              aria-label="Rechercher un membre"
              type="search"
              placeholder="Nom ou référence"
              value={query}
              autoComplete="off"
              onChange={(e) => {
                setQuery(e.target.value)
                setCurrent(1)
              }}
            />
          </label>
        </div>
      </div>
      <div id="eqNote" role="status">
        {notice}
      </div>
      {filtered.length ? (
        <table className="eq-table" aria-label={invites ? 'Invitations' : 'Membres'}>
          <thead>
            <tr>
              <th>{invites ? 'Destinataire' : 'Membre'}</th>
              <th>État</th>
              <th>Rôle</th>
              <th>Accès</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(start, start + 10).map((m, i) => (
              <tr
                key={m.id}
                data-member={m.id}
                onClick={() => {
                  setNotice('')
                  setFocusId(m.id)
                }}
              >
                <td>
                  <button type="button" className="eq-person" aria-haspopup="dialog">
                    <Person member={m} index={start + i} />
                  </button>
                </td>
                <td>
                  <MemberBadge member={m} />
                </td>
                <td data-label="Rôle">{roles[m.role]}</td>
                <td data-label="Accès">
                  <span className="eq-end">
                    {invites ? 'À confirmer' : access(m)}
                    <ChevronRight size={16} />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="eq-empty muted">Aucun résultat dans cette liste.</div>
      )}
      <div id="eqFooter">
        <span role="status">
          {filtered.length} résultat{filtered.length > 1 ? 's' : ''}
        </span>
        <div id="eqPages">
          <button
            className="icon"
            aria-label="Page précédente"
            disabled={page === 1}
            onClick={() => setCurrent(page - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span>
            {page} / {last}
          </span>
          <button
            className="icon"
            aria-label="Page suivante"
            disabled={page === last}
            onClick={() => setCurrent(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      {overview && (
        <Dialog title="Périmètre de l’annuaire" onClose={close} onBack={close} wide>
          <h3>{state.companyName}</h3>
          <p>
            Gérez les accès des employés de votre entreprise et les invitations de vos correspondants.
          </p>
          <p>
            Chaque correspondant gère ses propres collaborateurs. Les acheteurs sont rattachés au change
            partenaire.
          </p>
        </Dialog>
      )}
      {operation ? (
        <Dialog
          key={operation}
          title={
            operation === 'invite'
              ? 'Inviter un membre'
              : operation === 'update'
                ? member?.role === 'employee'
                  ? 'Modifier les droits'
                  : 'Modifier le taux individuel'
                : verbs[operation]
          }
          wide
          onClose={close}
          onBack={() => setOperation(undefined)}
          backDisabled={pending}
        >
          <MemberAction
            context={context}
            member={member}
            operation={operation}
            cancel={() => setOperation(undefined)}
            done={(text, id) => {
              if (operation === 'invite') choose('invites')
              setNotice(text)
              setOperation(undefined)
              setFocusId(id)
            }}
          />
        </Dialog>
      ) : (
        member && (
          <Dialog
            title={invites ? 'Invitation' : 'Fiche du membre'}
            onClose={close}
            onBack={selected === member.id ? context.goBack : close}
            backDisabled={pending}
          >
            {notice && <p role="status">{notice}</p>}
            <MemberDetails member={member} context={context} act={setOperation} />
          </Dialog>
        )
      )}
    </section>
  )
}
