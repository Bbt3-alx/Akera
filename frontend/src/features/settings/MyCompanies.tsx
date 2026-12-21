import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { ReadFailure } from '../../shared/components/ReadFailure.tsx'
import { AUTH_ME_QUERY_KEY, useMe } from '../auth/hooks.ts'
import { revokeCachedAccess } from '../auth/companyAccess.ts'
import { formatRole } from '../auth/formatRole.ts'
import type { AuthRole } from '../auth/types.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { clearCompanyQueries } from '../companies/hooks.ts'
import { SettingsSurface } from './SettingsSurface.tsx'
import { bamako, useDecision, usePersonalRead } from './personalAccess.ts'

type OwnAccess = {
  id: string
  version: number
  company: { id: string; name: string; code: string; status: 'active' | 'inactive' }
  status: 'active' | 'left' | 'suspended'
  role: AuthRole
  reference: string
  lastManager: boolean
  deadline?: string
  lastPayerGroups: string[]
  returnRequest?: { id: string; status: 'pending' | 'approved' | 'refused' | 'cancelled'; role: AuthRole }
}
type Result = { status: OwnAccess['status']; frozen?: { deadline: string } }
const states = { active: 'En activité', left: 'Départ confirmé', suspended: 'Accès suspendu' }
const replies = { pending: 'Retour en attente', refused: 'Retour refusé', cancelled: 'Demande annulée', approved: 'Retour accepté' }

export function MyCompanies({ userId }: { userId: string }) {
  const mine = usePersonalRead<OwnAccess[]>(userId, '/memberships/mine')
  const [choice, setChoice] = useState<OwnAccess | null>(null)
  const [message, setMessage] = useState('')
  const me = useMe()
  const client = useQueryClient()
  const navigate = useNavigate()
  const store = useCompaniesStore()
  function refresh() {
    void mine.refetch()
    void client.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY })
  }
  function complete(item: OwnAccess, result: Result) {
    setChoice(null)
    if (item.status !== 'left') {
      revokeCachedAccess(item.company.id)
      if (store.activeCompanyId === item.company.id) {
        store.clearActiveCompanyId()
        clearCompanyQueries(client)
      }
      setMessage('Vous avez quitté ' + item.company.name + '.' + (result.frozen
        ? ' Opérations gelées. Échéance du profil le ' + bamako(result.frozen.deadline) + '.' : ''))
    } else {
      setMessage(item.returnRequest?.status === 'pending' ? 'Demande annulée.' : 'Demande de retour envoyée.')
    }
    refresh()
  }
  function line(item: OwnAccess) {
    const { company, role, status, returnRequest: ticket } = item
    const canOpen = status === 'active' && company.status === 'active' &&
      me.data?.memberships.some(m => m.companyId === company.id && m.status === 'active')
    return <div className="ak-kv" key={item.id}>
      <div><strong>{company.name}</strong><small>{company.code} · {formatRole(role)}</small></div>
      <div>
        <strong className={canOpen ? 'ak-success' : ''}>{states[status]}</strong>
        {ticket && status === 'left' && <p>{replies[ticket.status]}</p>}
        {company.status === 'inactive' && <p className="ak-quiet">Entreprise inactive. Opérations gelées.</p>}
        <div className="ak-actions">
          {canOpen && <button className="ak-link" onClick={() => {
            if (store.activeCompanyId !== company.id) clearCompanyQueries(client)
            store.setActiveCompanyId(company.id)
            navigate('/app/dashboard')
          }}>Ouvrir <ArrowUpRight size={16} /></button>}
          {status !== 'left' ? <button className="ak-btn danger" onClick={() => setChoice(item)}>Quitter</button>
            : (company.status === 'active' || ticket?.status === 'pending') &&
              <button className="ak-btn" onClick={() => setChoice(item)}>
                {ticket?.status === 'pending' ? 'Annuler ma demande' : 'Demander mon retour'}
              </button>}
          {company.status === 'inactive' && <Link className="ak-link" to="/settings/recovery">Reprise d’entreprise</Link>}
        </div>
      </div>
    </div>
  }
  const former = mine.data?.filter(item => item.status === 'left') ?? []
  return <>
    <div className="ak-title"><h1>Mes entreprises</h1>
      <button className="ak-btn" onClick={refresh} disabled={mine.isFetching || !!mine.error}>
        <RefreshCw size={16} />Actualiser
      </button>
    </div>
    {message && <p role="status" className="ak-alert ak-info">{message}</p>}
    {mine.isPending ? <p role="status">Chargement de vos entreprises…</p>
      : mine.error ? <ReadFailure label="Mes entreprises" error={mine.error}
          fallback="Impossible de vérifier vos adhésions." busy={mine.isFetching} retry={refresh} />
      : <>
        {mine.data.length === 0 && <p className="ak-empty">Vous n’avez aucune adhésion à afficher.</p>}
        <div>{mine.data.filter(item => item.status !== 'left').map(line)}</div>
        {former.length > 0 && <><h2 className="mt-8 mb-4">Anciennes entreprises</h2><div>{former.map(line)}</div></>}
      </>}
    <div className="ak-actions">
      <Link className="ak-link" to="/join-company">Rejoindre une entreprise</Link>
      <Link className="ak-btn" to="/create-company">Créer une entreprise</Link>
    </div>
    {choice && <PersonalDecision item={choice} onClose={() => setChoice(null)}
      onVerify={() => { setChoice(null); refresh() }} onDone={result => complete(choice, result)} />}
  </>
}

function PersonalDecision({ item, onClose, onVerify, onDone }: {
  item: OwnAccess; onClose: () => void; onVerify: () => void; onDone: (result: Result) => void
}) {
  const [agreed, setAgreed] = useState(false)
  const { busy, submit, verify, error, remaining } = useDecision(onDone)
  const { name } = item.company
  const leave = item.status !== 'left'
  const cancel = item.returnRequest?.status === 'pending'
  const role = item.role === 'manager' ? 'employee' : item.role
  const action = leave ? 'leave' : cancel ? 'cancel-return' : 'request-return'
  const title = leave ? 'Quitter ' + name + ' ?' : cancel ? 'Annuler ma demande ?' : 'Revenir chez ' + name + ' ?'
  const label = leave ? item.lastManager ? 'Quitter et geler les opérations' : 'Confirmer mon départ'
    : cancel ? 'Confirmer l’annulation' : 'Envoyer ma demande'
  return <SettingsSurface title={title} busy={busy} onClose={verify ? onVerify : onClose}>
    <form className="ak-stack" onSubmit={e => {
      e.preventDefault()
      const detail = leave ? { confirmFreeze: item.lastManager, lastPayerGroups: item.lastPayerGroups }
        : cancel ? { requestId: item.returnRequest?.id } : { role, acceptScope: agreed }
      void submit('/memberships/mine/' + item.id + '/' + action, { version: item.version, ...detail })
    }}>
      <p className="ak-quiet">{name} · {item.company.code} · {formatRole(item.role)}</p>
      {leave ? <>
        <p>Vous perdrez immédiatement votre accès à {name}. Votre compte Akera, vos soldes et les opérations en cours seront conservés.</p>
        <p>{item.lastManager
          ? 'Un dirigeant devra d’abord demander la reprise de l’entreprise. Une fois l’entreprise réactivée, vous pourrez demander votre retour au gestionnaire en poste.'
          : 'Pour revenir, vous devrez faire une demande à un gestionnaire.'}</p>
        {item.lastPayerGroups.length > 0 && <p className="ak-alert">Vous êtes le dernier payeur de ces groupes : {item.lastPayerGroups.join(', ')}. Les paiements resteront en attente de régularisation.</p>}
        {item.lastManager && item.deadline && <div className="ak-alert">
          <strong>Vous êtes le dernier gestionnaire.</strong>
          <p>Votre départ rendra cette entreprise inactive et gèlera ses opérations. Son profil sera supprimé après 60 jours, sauf dépôt d’une demande de reprise recevable par un dirigeant avant l’échéance. La suppression restera bloquée pendant l’examen.</p>
          <p>Échéance estimée le {bamako(item.deadline)}. Le serveur fixe la date à la confirmation.</p>
        </div>}
      </> : cancel ? <p>Votre demande auprès de {name} sera annulée. Votre accès restera fermé.</p> :
        <label className="ak-consent"><input type="checkbox" required checked={agreed} onChange={e => setAgreed(e.target.checked)} />
          J’accepte un retour comme {formatRole(role).toLowerCase()}, sans mandat de gestionnaire ni droit de paiement de groupe. Un gestionnaire devra approuver ma demande.
        </label>}
      {error && <p className="ak-alert" role="alert">{error} {remaining > 0 && 'Encore ' + remaining + ' s.'}</p>}
      <div className="ak-actions">
        <button className="ak-btn" type="button" disabled={busy} onClick={verify ? onVerify : onClose}>Annuler</button>
        {verify ? <button type="button" className="ak-btn primary" onClick={onVerify}>Vérifier la situation</button>
          : <button className={leave ? 'ak-btn danger' : 'ak-btn primary'}
              disabled={busy || remaining > 0 || (leave && item.lastManager && !item.deadline)}>
            {busy ? 'Envoi…' : label}
          </button>}
      </div>
    </form>
  </SettingsSurface>
}
