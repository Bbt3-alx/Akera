import { useEffect, useState, type FormEvent } from 'react'
import { ChevronLeft, ChevronRight, Copy, Info, Search, UserRoundPlus } from 'lucide-react'
import Dialog from '../manager/Dialog'
import { PinField } from '../manager/TransactionPin'
import type { LocalMember, Permission } from './teamTypes'
import type { Props } from './types'

const rights: [Permission, string, string][] = [
  ['transfer', 'Saisir un transfert', 'Transferts'],
  ['rate', 'Ajuster le taux client', 'Taux client'],
  ['advance', 'Accorder une avance', 'Avances'],
  ['repay', 'Encaisser un remboursement', 'Remboursements'],
  ['order', 'Exécuter un ordre de retrait', 'Ordres de retrait'],
  ['reports', 'Consulter les rapports', 'Rapports'],
]
const labels = {
  active: 'En activité',
  suspended: 'Suspendu',
  invited: 'En attente',
  expired: 'Expirée',
  revoked: 'Révoquée',
}
const verbs = {
  invite: 'Créer l’invitation',
  update: 'Modifier les droits',
  resend: 'Renouveler l’invitation',
  revoke: 'Révoquer l’invitation',
  suspend: 'Suspendre l’accès',
  activate: 'Réactiver l’accès',
}
const notices = {
  invite: 'Invitation créée. Vous pouvez copier le code.',
  update: 'Droits enregistrés.',
  resend: 'Nouveau code créé. L’ancien code ne fonctionne plus.',
  revoke: 'Invitation révoquée.',
  suspend: 'Accès suspendu.',
  activate: 'Accès réactivé.',
}
type Operation = keyof typeof verbs
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const invitation = (m: LocalMember) => m.status !== 'active' && m.status !== 'suspended'
const date = (value: string) => new Date(value).toLocaleDateString('fr-FR', { dateStyle: 'medium' })
const access = (m: LocalMember) =>
  rights
    .filter(([key]) => m.permissions.includes(key))
    .map(([, , label]) => label)
    .join(' · ')

function useRoster(members: LocalMember[]) {
  const [now, setNow] = useState(() => Date.now())
  const next = members.reduce((time, m) => {
    const expiry = m.status === 'invited' && m.expiresAt ? Date.parse(m.expiresAt) : 0
    return expiry > now ? Math.min(time, expiry) : time
  }, Infinity)
  useEffect(() => {
    if (!Number.isFinite(next)) return
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1, next - Date.now()))
    return () => window.clearTimeout(timer)
  }, [next])
  return members.map(
    (m): LocalMember =>
      m.status === 'invited' && m.expiresAt && Date.parse(m.expiresAt) <= now
        ? { ...m, status: 'expired', invitationCode: undefined }
        : m,
  )
}

function Person({ member }: { member: LocalMember }) {
  return (
    <span className="eq-id eq-area">
      <span className={'eq-avatar eq-c' + ((member.id.charCodeAt(0) % 4) + 1)} aria-hidden>
        {member.name
          .split(/\s+/)
          .slice(0, 2)
          .map((part) => part[0])
          .join('')
          .toLocaleUpperCase('fr')}
      </span>
      <span>
        {member.name}
        <small>{member.email}</small>
      </span>
    </span>
  )
}

function Badge({ status }: Pick<LocalMember, 'status'>) {
  return (
    <span className={'eq-status eq-' + (status === 'invited' ? 'pending' : status)}>
      {labels[status]}
    </span>
  )
}

function MemberForm({
  context,
  member,
  operation,
  cancel,
  done,
}: {
  context: Props
  member?: LocalMember
  operation: Operation
  cancel: () => void
  done: (id: string) => void
}) {
  const { pending, state, run } = context
  const [revision] = useState(state.privateRevision)
  const [error, setError] = useState('')
  const stale = revision !== state.privateRevision
  const invite = operation === 'invite'
  const changeRights = invite || operation === 'update'
  const decision = operation === 'activate' || operation === 'suspend'
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || stale) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const permissions = fields.getAll('permissions')
    if (changeRights && !permissions.length) {
      setError('Choisissez au moins une permission.')
      form.querySelector<HTMLInputElement>('[name="permissions"]')?.focus()
      return
    }
    const pin = fields.get('pin')
    setError('')
    try {
      const result = invite
        ? await run('inviteCollaborator', {
            name: fields.get('name'),
            email: fields.get('email'),
            permissions,
            pin,
          })
        : await run('editCollaborator', {
            id: member?.id,
            operation,
            pin,
            ...(changeRights ? { permissions } : {}),
            ...(decision ? { reason: fields.get('reason') } : {}),
          })
      done(member?.id ?? String(result.id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Opération non confirmée. Vérifiez la fiche.')
    } finally {
      const input = form.elements.namedItem('pin')
      if (input instanceof HTMLInputElement) input.value = ''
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
        </>
      ) : (
        member && <Person member={member} />
      )}
      {changeRights && (
        <fieldset className="stacked" disabled={pending}>
          <legend className="label">Permissions dans cet établissement</legend>
          {rights.map(([key, label]) => (
            <label className="check" key={key}>
              <input
                type="checkbox"
                name="permissions"
                value={key}
                defaultChecked={member?.permissions.includes(key)}
              />
              {label}
            </label>
          ))}
          <small>Vous seul pouvez retirer vos bénéfices.</small>
        </fieldset>
      )}
      {invite && (
        <p className="note">
          Transmettez le code au destinataire. Son accès commence dès qu’il accepte avec le compte Akera
          vérifié associé à cette adresse.
        </p>
      )}
      {operation === 'resend' && (
        <p className="notice">Le nouveau code remplacera l’ancien et sera valable sept jours.</p>
      )}
      {operation === 'revoke' && (
        <p className="notice">Le destinataire ne pourra plus accepter cette invitation.</p>
      )}
      {operation === 'suspend' && (
        <p className="notice">
          Ce collaborateur perdra immédiatement tous ses accès à cet établissement.
        </p>
      )}
      {operation === 'activate' && member && (
        <p className="note">
          Droits rétablis après confirmation
          <br />
          {access(member)}
        </p>
      )}
      {decision && (
        <label>
          Motif de la décision
          <input name="reason" required maxLength={300} />
        </label>
      )}
      <PinField name="pin" label="PIN de transaction" busy={pending} />
      {(stale || error) && (
        <p className="red" role="alert">
          {stale ? 'Les données ont changé. Rouvrez le formulaire pour vérifier les droits.' : error}
        </p>
      )}
      <footer className="formfoot">
        <button type="button" className="btn large" disabled={pending} onClick={cancel}>
          Annuler
        </button>
        <button className="btn large primary" disabled={pending || stale}>
          {pending ? 'Confirmation…' : operation === 'update' ? 'Enregistrer' : verbs[operation]}
        </button>
      </footer>
    </form>
  )
}

function Details({ member, act }: { member: LocalMember; act: (operation: Operation) => void }) {
  const [message, setMessage] = useState('')
  const { invitationCode, expiresAt, status, invitedAt, acceptedAt } = member
  const action = (op: Operation) => (
    <button className="btn" onClick={() => act(op)}>
      {verbs[op]}
    </button>
  )
  async function copy() {
    if (!invitationCode || !expiresAt || Date.parse(expiresAt) <= Date.now()) return
    try {
      await navigator.clipboard.writeText(invitationCode)
      setMessage('Code copié.')
    } catch {
      setMessage('Sélectionnez le code pour le copier manuellement.')
    }
  }
  return (
    <>
      <div className="pair eq-area">
        <Person member={member} />
        <Badge status={status} />
      </div>
      <dl>
        <div className="line">
          <dt>Invitation créée le</dt>
          <dd>{date(invitedAt)}</dd>
        </div>
        {acceptedAt && (
          <div className="line">
            <dt>Acceptée le</dt>
            <dd>{date(acceptedAt)}</dd>
          </div>
        )}
        {expiresAt && (
          <div className="line">
            <dt>{status === 'expired' ? 'Expirée le' : 'Expire le'}</dt>
            <dd>
              {new Date(expiresAt).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}
            </dd>
          </div>
        )}
        {status === 'revoked' && (
          <div className="line">
            <dt>Révoquée le</dt>
            <dd>{date(member.updatedAt)}</dd>
          </div>
        )}
        {status === 'suspended' && (
          <div className="line">
            <dt>Motif</dt>
            <dd>{member.reason}</dd>
          </div>
        )}
      </dl>
      {status === 'invited' && invitationCode && (
        <div className="stacked">
          <label>
            Code d’invitation
            <input readOnly value={invitationCode} onFocus={(e) => e.target.select()} />
          </label>
          <button className="btn" onClick={copy}>
            <Copy size={16} /> Copier le code
          </button>
          <small>Partagez ce code uniquement avec le destinataire. Aucun e-mail n’est envoyé.</small>
          <p role="status">{message}</p>
        </div>
      )}
      {status !== 'revoked' && (
        <>
          <div>
            <h3>
              {invitation(member)
                ? 'Droits prévus'
                : status === 'suspended'
                  ? 'Droits suspendus'
                  : 'Droits actuels'}
            </h3>
            <p className="note">{access(member)}</p>
          </div>
          <div className="stacked">
            {action('update')}
            {invitation(member) ? (
              <>
                {action('resend')}
                {action('revoke')}
              </>
            ) : (
              action(status === 'active' ? 'suspend' : 'activate')
            )}
          </div>
        </>
      )}
    </>
  )
}

export default function Team(context: Props) {
  const { state, selected, pending } = context
  const roster = useRoster(state.team.members)
  const linked = roster.find((m) => selected === m.id)
  const [invites, setInvites] = useState(linked ? invitation(linked) : selected === 'invitations')
  const [focusId, setFocusId] = useState(linked?.id)
  const [overview, setOverview] = useState(false)
  const [operation, setOperation] = useState<Operation>()
  const [status, setStatus] = useState('')
  const [right, setRight] = useState('')
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(1)
  const [notice, setNotice] = useState('')
  const member = roster.find((m) => m.id === focusId)
  const filtered = roster.filter(
    (m) =>
      invitation(m) === invites &&
      (!status || m.status === status) &&
      (!right || m.permissions.some((key) => key === right)) &&
      fold(m.name + ' ' + m.email).includes(fold(query)),
  )
  const last = Math.max(1, Math.ceil(filtered.length / 10))
  const page = Math.min(current, last)
  const start = (page - 1) * 10
  const choose = (next: boolean) => {
    setInvites(next)
    setStatus('')
    setQuery('')
    setRight('')
    setCurrent(1)
  }
  const close = () => {
    if (pending) return
    setFocusId(undefined)
    setOverview(false)
    setOperation(undefined)
    setNotice('')
    if (linked) context.go('team')
  }
  const cancel = () => (member ? setOperation(undefined) : close())
  return (
    <>
      <section className="eq-area">
        <div className="eq-heading eq-directory">
          <h1>Équipe</h1>
          <button id="eqScope" aria-haspopup="dialog" onClick={() => setOverview(true)}>
            Équipe de {state.name} <Info size={15} />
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
            <button aria-pressed={!invites} onClick={() => choose(false)}>
              Membres
            </button>
            <button aria-pressed={invites} onClick={() => choose(true)}>
              Invitations
            </button>
          </div>
          <div className="eq-filters">
            <select
              aria-label="Filtrer par état"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value)
                setCurrent(1)
              }}
            >
              <option value="">Tous les états</option>
              {Object.entries(labels)
                .filter(([key]) => invites === !['active', 'suspended'].includes(key))
                .map(([key, text]) => (
                  <option key={key} value={key}>
                    {text}
                  </option>
                ))}
            </select>
            <select
              aria-label="Filtrer par droit"
              value={right}
              onChange={(e) => {
                setRight(e.target.value)
                setCurrent(1)
              }}
            >
              <option value="">Tous les droits</option>
              {rights.map(([key, , label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <label className="eq-search">
              <Search size={16} />
              <input
                id="eqSearch"
                aria-label="Rechercher un collaborateur"
                type="search"
                placeholder="Nom ou e-mail"
                autoComplete="off"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setCurrent(1)
                }}
              />
            </label>
          </div>
        </div>
        {filtered.length ? (
          <table
            className={'eq-table' + (invites ? ' eq-invites' : '')}
            aria-label={invites ? 'Invitations' : 'Membres'}
          >
            <thead>
              <tr>
                <th>{invites ? 'Destinataire' : 'Membre'}</th>
                <th>État</th>
                <th>{invites ? 'Invitation créée le' : 'Membre depuis le'}</th>
                <th>{invites ? 'Droits prévus' : 'Droits'}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(start, start + 10).map((m) => (
                <tr key={m.id} data-member={m.id} onClick={() => setFocusId(m.id)}>
                  <td>
                    <button type="button" className="eq-person" aria-haspopup="dialog">
                      <Person member={m} />
                    </button>
                  </td>
                  <td>
                    <Badge status={m.status} />
                  </td>
                  <td data-label={invites ? 'Créée le' : 'Depuis le'}>
                    {date(m.acceptedAt ?? m.invitedAt)}
                  </td>
                  <td data-label="Droits">
                    <span className="eq-end">
                      {m.status === 'revoked' ? 'Aucun' : access(m)}
                      <ChevronRight size={16} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="eq-empty muted">
            {status || query || right
              ? 'Aucun résultat pour ces critères.'
              : invites
                ? 'Vous n’avez encore créé aucune invitation.'
                : 'Les collaborateurs apparaîtront ici après avoir accepté votre invitation.'}
          </div>
        )}
        <div id="eqFooter">
          <span role="status">
            {filtered.length} résultat{filtered.length > 1 ? 's' : ''}
          </span>
          {last > 1 && (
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
          )}
        </div>
      </section>
      {overview && (
        <Dialog title="Votre équipe" onClose={close} wide>
          <h3>{state.companyName}</h3>
          <p>Vous gérez les collaborateurs de votre établissement. Leur liste reste privée.</p>
          <p>
            Si le gestionnaire suspend votre accès, toute votre équipe perd temporairement ses accès. À
            votre réactivation, seuls les collaborateurs auparavant actifs retrouvent leurs droits.
          </p>
        </Dialog>
      )}
      {operation ? (
        <Dialog
          key={operation}
          title={operation === 'invite' ? 'Inviter un collaborateur' : verbs[operation]}
          onClose={close}
          onBack={cancel}
          backDisabled={pending}
          closeDisabled={pending}
        >
          <MemberForm
            context={context}
            member={member}
            operation={operation}
            cancel={cancel}
            done={(id) => {
              choose(member ? invitation(member) : true)
              setOperation(undefined)
              setFocusId(id)
              setNotice(notices[operation])
            }}
          />
        </Dialog>
      ) : (
        member && (
          <Dialog
            title={invitation(member) ? 'Invitation' : 'Collaborateur'}
            onClose={close}
            onBack={close}
          >
            {notice && <p role="status">{notice}</p>}
            <Details
              member={member}
              act={(op) => {
                setNotice('')
                setOperation(op)
              }}
            />
          </Dialog>
        )
      )}
    </>
  )
}
