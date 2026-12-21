import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, RefreshCw } from 'lucide-react'
import { ReadFailure } from '../../shared/components/ReadFailure.tsx'
import { AppApiError } from '../../shared/api/types.ts'
import { SettingsSurface } from './SettingsSurface.tsx'
import { bamako, useDecision, usePersonalRead } from './personalAccess.ts'

type Mandate = { id: string; companyName: string; managerName: string; deadline: string }
type Case = Mandate & {
  submittedAt: string
  protected: boolean
  status: 'pending' | 'approved' | 'rejected'
  acceptedAt: string | null
  conflict: boolean
  decidedAt?: string | null
  requesterName?: string
  canApprove?: boolean
  canDecide?: boolean
  obstruction?: string | null
}
type Queue = { requests: Case[]; canReview?: boolean; mandates?: Mandate[]; proposals?: Case[] }
const labels = { pending: 'Reprise en cours', rejected: 'Demande refusée', approved: 'Reprise approuvée' }
const actions = {
  submit: 'Déposer ma demande',
  accept: 'Accepter la charge',
  approve: 'Approuver la reprise',
  reject: 'Refuser la reprise',
}
type Selection = { action: keyof typeof actions; item: Mandate }

export function Recovery({ userId, admin }: { userId: string; admin: boolean }) {
  const query = usePersonalRead<Queue>(userId, '/company-recoveries/' + (admin ? 'review' : 'mine'))
  const [choice, setChoice] = useState<Selection | null>(null)
  const [message, setMessage] = useState('')
  const title = admin ? 'Examen des reprises' : 'Reprise d’entreprise'
  const { data, error } = query
  if (error instanceof AppApiError && error.statusCode === 403) {
    return <><h1>Accès refusé</h1><p className="my-4">Cette file est réservée aux administrateurs habilités.</p>
      <Link className="ak-link" to="/settings/recovery">Retour à mes demandes</Link></>
  }
  const refresh = () => { setChoice(null); void query.refetch() }
  function button(action: Selection['action'], item: Mandate) {
    return <button className={action === 'reject' ? 'ak-btn danger' : 'ak-btn primary'}
      onClick={() => setChoice({ item, action })}>{actions[action]}</button>
  }
  function row(item: Case, proposal = false) {
    return <div className="ak-kv" key={item.id}>
      <div><strong>{item.companyName}</strong>
        <small>Responsable proposé · {item.managerName}</small>
        {item.requesterName && <small>Demandeur · {item.requesterName}</small>}
        <small>Dépôt le {bamako(item.submittedAt)}</small>
        <small>Échéance initiale le {bamako(item.deadline)}</small>
      </div>
      <div className="ak-stack">
        <strong>{labels[item.status]}</strong>
        {item.protected && <p>Les opérations restent gelées. Le profil ne sera pas supprimé avant la décision d’un administrateur Akera habilité.</p>}
        {item.decidedAt && <small>Décision du {bamako(item.decidedAt)}</small>}
        {item.acceptedAt && <p>Charge acceptée le {bamako(item.acceptedAt)}.</p>}
        {item.obstruction ? <p className="ak-alert">{item.obstruction}</p>
          : item.conflict && <p className="ak-alert">Des mandats concurrents nécessitent un arbitrage.</p>}
        {proposal && !item.acceptedAt && <div>{button('accept', item)}</div>}
        {admin && item.canDecide && <div className="ak-actions">
          {button('reject', item)}{item.canApprove && button('approve', item)}
        </div>}
      </div>
    </div>
  }
  return <>
    <div className="ak-title"><h1>{title}</h1>
      <button className="ak-btn" disabled={query.isFetching || !!error} onClick={refresh}><RefreshCw size={16} />Actualiser</button>
    </div>
    {message && <p role="status" className="ak-alert ak-info">{message}</p>}
    {error ? <ReadFailure label={title} error={error} busy={query.isFetching}
      fallback="Impossible de lire les dossiers de reprise." retry={refresh} />
      : !data ? <p role="status">Chargement des dossiers…</p> : <>
        {admin ? <Link className="ak-link" to="/settings/recovery">Retour à mon espace personnel</Link> : <>
          <p className="ak-quiet">Pour déposer un dossier, faites vérifier votre mandat de dirigeant auprès d’Akera avant l’échéance. Le dépôt ne vous donne aucun accès à l’entreprise.</p>
          {data.canReview && <Link className="ak-link" to="/settings/review">Examiner les demandes <ChevronRight size={17} /></Link>}
          {data.mandates?.map(item => <div className="ak-kv" key={item.id}>
            <div><strong>{item.companyName}</strong><small>Mandat vérifié · Responsable proposé · {item.managerName}</small></div>
            <div>À déposer avant le {bamako(item.deadline)}<div className="ak-actions">{button('submit', item)}</div></div>
          </div>)}
          {!!data.proposals?.length && <><h2 className="mt-8 mb-4">Responsabilités proposées</h2>
            <div>{data.proposals.map(item => row(item, true))}</div></>}
          <h2 className="mt-8 mb-4">Mes demandes</h2>
        </>}
        {data.requests.length ? <div>{data.requests.map(item => row(item))}</div>
          : <p className="ak-empty">{admin ? 'Aucun dossier à examiner.' : 'Vous n’avez déposé aucune demande.'}</p>}
        {choice && <Decision item={choice.item} action={choice.action} onClose={() => setChoice(null)}
          refresh={refresh} complete={() => {
            setMessage(choice.action === 'submit' ? 'Votre demande a été reçue.' :
              choice.action === 'accept' ? 'Charge acceptée. La décision administrative reste nécessaire.' :
              choice.action === 'approve' ? 'Reprise approuvée. Aucun ancien ordre n’a été exécuté.' : 'Refus enregistré.')
            refresh()
          }} />}
      </>}
  </>
}

function Decision({ item, action, complete, refresh, onClose }: Selection & {
  complete: () => void; refresh: () => void; onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [verified, setVerified] = useState(false)
  const { busy, error, remaining, verify, submit } = useDecision(complete)
  const admin = action === 'approve' || action === 'reject'
  return <SettingsSurface title={actions[action]} busy={busy} onClose={verify ? refresh : onClose}>
    <form className="ak-stack" onSubmit={e => {
      e.preventDefault()
      const body = admin ? { requestId: item.id, decision: action, reason: reason.trim(), verified }
        : action === 'accept' ? { requestId: item.id } : { mandateId: item.id }
      void submit('/company-recoveries/' + (admin ? 'decide' : action), body)
    }}>
      <div><strong>{item.companyName}</strong><p>Responsable proposé · {item.managerName}</p>
        <small>Échéance initiale le {bamako(item.deadline)}</small></div>
      {action === 'submit' && <p>Une fois la demande reçue à temps, l’entreprise restera gelée et son profil sera protégé pendant l’examen.</p>}
      {action === 'reject' && <p className="ak-alert">Le gel sera maintenu. Si l’échéance est dépassée et qu’il ne reste aucun dossier protégé, le profil sera supprimé définitivement.</p>}
      {action === 'approve' && <p>Cette décision réactive l’entreprise et attribue la gestion au responsable vérifié. Les opérations en attente ne seront pas rejouées.</p>}
      {admin && <label>Motif de la décision
        <textarea data-autofocus rows={3} required minLength={3} maxLength={400} value={reason}
          onChange={e => setReason(e.target.value)} />
        <small>Sans donnée confidentielle ni pièce justificative.</small>
      </label>}
      {(action === 'accept' || action === 'approve') && <label className="ak-consent">
        <input type="checkbox" required checked={verified} onChange={e => setVerified(e.target.checked)} />
        {action === 'accept' ? 'J’accepte la charge de gestionnaire de cette entreprise si la reprise est approuvée.'
          : 'J’ai vérifié le mandat, l’identité et l’accord du responsable légitime.'}
      </label>}
      {error && <p role="alert" className="ak-alert">{error} {remaining > 0 && 'Encore ' + remaining + ' s.'}</p>}
      <div className="ak-actions">
        <button className="ak-btn" disabled={busy} type="button" onClick={verify ? refresh : onClose}>Annuler</button>
        {verify ? <button className="ak-btn primary" type="button" onClick={refresh}>Vérifier la situation</button>
          : <button className={action === 'reject' ? 'ak-btn danger' : 'ak-btn primary'}
              disabled={busy || remaining > 0 || (admin && reason.trim().length < 3)}>
            {busy ? 'Envoi…' : 'Confirmer'}
          </button>}
      </div>
    </form>
  </SettingsSurface>
}
