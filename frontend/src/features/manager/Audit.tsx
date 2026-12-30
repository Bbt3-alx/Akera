import { useState } from 'react'
import { ChevronRight, RefreshCw } from 'lucide-react'
import Dialog, { money } from './Dialog'
import type { AuditEntry, ManagerProps } from './types'

const labels: Record<string, string> = {
  settings: 'Taux et règles',
  invite: 'Invitation',
  member: 'Accès d’un membre',
  cashDeposit: 'Dépôt',
  cashSend: 'Envoi de fonds',
  cashReceive: 'Réception',
  cashResolve: 'Écart de caisse',
  buyerSave: 'Acheteur',
  buyerAccess: 'Accès de l’acheteur',
  exchangeCreate: 'Change partenaire',
  cashPickup: 'Récupération demandée',
  cashCollect: 'Collecte FCFA',
  priority: 'Priorité modifiée',
  orderCreate: 'Ordre de retrait',
  orderDeliver: 'Remise de GNF',
  orderCancel: 'Annulation d’ordre',
  costCorrect: 'Régularisation de coût',
  collectTransfer: 'Transfert confirmé',
  repayAdvance: 'Remboursement d’avance',
  coverAdvance: 'Couverture d’avance',
  reportDefault: 'Impayé signalé',
  verifyTransfer: 'Justificatifs vérifiés',
  payTransfer: 'Versement',
  requestChange: 'Demande de modification',
  decideChange: 'Décision',
  refundTransfer: 'Remboursement',
  resolveOverpayment: 'Régularisation du trop-versé',
  reconcile: 'Rapprochement',
  resolveCheck: 'Écart examiné',
}
const date = (iso: string) =>
  new Date(iso).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })
export default function Audit({ state, run, pending, hidden, selected, go }: ManagerProps) {
  const [review, setReview] = useState(false)
  const [query, setQuery] = useState('')
  const [since, setSince] = useState('')
  const [actor, setActor] = useState(selected || '')
  const [action, setAction] = useState('')
  const [entry, setEntry] = useState<AuditEntry>()
  const [error, setError] = useState('')
  const [limit, setLimit] = useState(30)
  const [reportId, setReportId] = useState('')
  const report = state.checks.find((x) => x.id === reportId) || state.checks[0]
  const rows = state.audit.filter(
    (e) =>
      (!actor || actor === e.userId) &&
      (!action || action === e.action) &&
      (!since || new Date(e.at) >= new Date(since + 'T00:00:00')) &&
      [e.ref, e.actor, e.reason, labels[e.action] || e.action].some((x) =>
        x?.toLowerCase().includes(query.toLowerCase().trim()),
      ),
  )
  const receipt = state.receipts.find((r) => r.ref === entry?.ref)
  const tx = state.transfers.find((t) => t.id === receipt?.transferId || t.ref === entry?.ref)
  async function submit(cmd: string, params: object) {
    setError('')
    try {
      const result = await run(cmd, params)
      if (result.id) setReportId(String(result.id))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <>
      <div className="titlebar">
        <h1>Contrôles</h1>
        <div className="row">
          <button className="btn" aria-pressed={!review} onClick={() => setReview(false)}>
            Journal d’activité
          </button>
          <button className="btn" aria-pressed={review} onClick={() => setReview(true)}>
            Rapprochement
          </button>
        </div>
      </div>
      {review ? (
        <section className="stack">
          <div className="titlebar">
            <h2>Caisses, versements et créances</h2>
            <button
              className="btn primary"
              disabled={pending}
              onClick={() => void submit('reconcile', {})}
            >
              <RefreshCw size={15} />
              Lancer le contrôle
            </button>
          </div>
          {!report ? (
            <p className="note">Aucun contrôle effectué pour cette entreprise.</p>
          ) : (
            <>
              <label>
                Contrôle
                <select value={report.id} onChange={(e) => setReportId(e.target.value)}>
                  {state.checks.map((c) => (
                    <option key={c.id} value={c.id}>
                      {date(c.at)} · {c.actor} · {c.issues.length} écart(s)
                    </option>
                  ))}
                </select>
              </label>
              {!report.issues.length && (
                <p className="notice" role="status">
                  Aucun écart détecté à cette date.
                </p>
              )}
              {report.issues.map((issue, index) => (
                <div key={report.id + index} className="stack">
                  <h3>{issue.label}</h3>
                  <span>{issue.ref}</span>
                  {issue.reason ? (
                    <p className="notice">Décision enregistrée · {issue.reason}</p>
                  ) : (
                    <form
                      className="stack"
                      onSubmit={(e) => {
                        e.preventDefault()
                        const f = new FormData(e.currentTarget)
                        void submit('resolveCheck', {
                          id: report.id,
                          index,
                          pin: f.get('pin'),
                          reason: f.get('reason'),
                        })
                      }}
                    >
                      <label>
                        Justification de la décision
                        <input name="reason" required maxLength={300} />
                      </label>
                      <label>
                        PIN de transaction
                        <input
                          type="password"
                          autoComplete="off"
                          inputMode="numeric"
                          name="pin"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          required
                        />
                      </label>
                      <p className="note">
                        La décision laisse les soldes intacts. Vérifiez la correction avec un nouveau
                        contrôle.
                      </p>
                      <button className="btn primary" disabled={pending}>
                        Enregistrer la décision
                      </button>
                    </form>
                  )}
                </div>
              ))}
            </>
          )}
          {error && (
            <p className="notice warn" role="alert">
              {error}
            </p>
          )}
        </section>
      ) : (
        <>
          <div className="duo">
            <label>
              Référence ou motif
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
            </label>
            <label>
              Depuis le
              <input type="date" value={since} onChange={(e) => setSince(e.target.value)} />
            </label>
            <label>
              Intervenant
              <select value={actor} onChange={(e) => setActor(e.target.value)}>
                <option value="">Tous</option>
                {state.members
                  .filter((m) => m.userId)
                  .map((m) => (
                    <option key={m.id} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Opération
              <select value={action} onChange={(e) => setAction(e.target.value)}>
                <option value="">Toutes</option>
                {[...new Set(state.audit.map((e) => e.action))].map((v) => (
                  <option key={v} value={v}>
                    {labels[v] || v}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {!rows.length && <p className="note">Aucune opération pour ces critères.</p>}
          {rows.slice(0, limit).map((e) => (
            <button key={e.id} className="audit-row" onClick={() => setEntry(e)}>
              <span>
                {labels[e.action] || e.action}
                <small>{e.ref}</small>
              </span>
              <span>
                {e.actor}
                <small>{date(e.at)}</small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
          {rows.length > limit && (
            <button className="btn" onClick={() => setLimit(limit + 30)}>
              Voir la suite
            </button>
          )}
        </>
      )}
      {entry && (
        <Dialog
          title={labels[entry.action] || entry.action}
          onClose={() => setEntry(undefined)}
          onBack={() => setEntry(undefined)}
        >
          <div className="stack">
            <p>
              {entry.actor} · {date(entry.at)}
            </p>
            <p className="note">{entry.ref}</p>
            {entry.reason && <p>{entry.reason}</p>}
            {entry.changes?.map((c) => (
              <div key={c.account + c.currency}>
                <h3>
                  {c.account === 'main'
                    ? 'Caisse principale'
                    : state.members.find((m) => m.id === c.account)?.name || c.account}
                </h3>
                <dl>
                  <div className="line">
                    <dt>Avant</dt>
                    <dd>{money(c.before, c.currency, hidden)}</dd>
                  </div>
                  <div className="line">
                    <dt>Après</dt>
                    <dd>{money(c.after, c.currency, hidden)}</dd>
                  </div>
                </dl>
              </div>
            ))}
            {tx && (
              <button className="btn" onClick={() => go('transactions', tx.id)}>
                Voir le transfert et ses reçus
              </button>
            )}
          </div>
        </Dialog>
      )}
    </>
  )
}
