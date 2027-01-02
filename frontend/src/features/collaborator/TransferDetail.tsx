import { useEffect, useRef, useState } from 'react'
import { Clock, KeyRound, Pencil } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import { DetailLine } from '../correspondent/TransferActions'
import { dateTime, formatRate, receiptNames } from '../correspondent/transferData'
import { Confirmation, ReceiptButton, WithdrawalCode } from './OperationControls'
import type { OperationProps, Transfer } from './types'

const statuses: Record<Transfer['status'], [string, string]> = {
  pending: ['À payer', 'wait'],
  partial: ['Partiel', 'part'],
  paid: ['Payé', 'ok'],
  suspended: ['Suspendu', 'stop'],
  cancelled: ['Annulé', ''],
  verify: ['À vérifier', 'wait'],
  incident: ['Incident', 'stop'],
}

const titles = {
  summary: 'Transfert client',
  reveal: 'Code de retrait',
  correct: 'Corriger une faute dans le nom',
  report: 'Signaler un impayé',
}

type Panel = keyof typeof titles
type DetailProps = { context: OperationProps; transfer: Transfer }

function Correction({ context, transfer, done }: DetailProps & { done: () => void }) {
  const [name, setName] = useState(transfer.beneficiary)
  const [reason, setReason] = useState('')
  const beneficiary = name.trim()
  return (
    <Confirmation
      context={context}
      action="requestChange"
      label="Confirmer la correction"
      payload={{ transferId: transfer.id, kind: 'name', beneficiary, reason: reason.trim() }}
      disabled={!beneficiary || beneficiary === transfer.beneficiary || !reason.trim()}
      done={done}
    >
      <h3>{transfer.beneficiary}</h3>
      <p className="note">
        Corrigez uniquement l’orthographe du nom de la même personne. Le code reste valable.
      </p>
      <label>
        Nom corrigé
        <input
          name="beneficiary"
          required
          maxLength={100}
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Motif transmis au gestionnaire
        <textarea
          name="reason"
          maxLength={300}
          value={reason}
          required
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
    </Confirmation>
  )
}

function Reveal({ context, transfer }: DetailProps) {
  const [code, setCode] = useState('')
  const [error, setError] = useState(false)
  if (code) return <WithdrawalCode code={code} />
  return (
    <Confirmation
      context={context}
      label="Afficher le code"
      action="revealCode"
      payload={{ transferId: transfer.id }}
      done={(r) => {
        if (typeof r.code === 'string' && r.code) setCode(r.code)
        else setError(true)
      }}
    >
      <h3>{transfer.beneficiary}</h3>
      <p className="pair">
        Reste à payer <strong>{money(transfer.total - transfer.paid)}</strong>
      </p>
      <p className="note">La consultation du code initial sera inscrite dans votre journal.</p>
      {error && <p role="alert">Code indisponible.</p>}
    </Confirmation>
  )
}

export function TransferDetail({ context, transfer: t }: DetailProps) {
  const { state, hidden, pending, navigate } = context
  const [completed, setCompleted] = useState<Panel>()
  const [requested, setRequested] = useState<Panel>('summary')
  const enabled = !t.mobileId && state.permissions.includes(t.advance ? 'advance' : 'transfer')
  const reveal =
    enabled && t.canReveal && t.paid < t.total && ['pending', 'partial'].includes(t.status)
  const correct = enabled && t.canCorrect && t.status === 'pending' && t.paid === 0
  const report = enabled && t.advance && t.canReport && !t.reported && t.debt > 0
  const permitted = { summary: true, reveal, correct, report }
  const panel = !hidden && permitted[requested] ? requested : 'summary'
  if (panel !== requested) setRequested(panel)
  const summary = useRef<HTMLDivElement>(null)
  const previous = useRef<Panel>('summary')
  useEffect(() => {
    if (panel === previous.current) return
    const dialog = summary.current?.closest('dialog')
    const target =
      panel === 'summary'
        ? dialog?.querySelector<HTMLElement>('[data-action="' + previous.current + '"]')
        : dialog?.querySelector<HTMLElement>('input')
    previous.current = panel
    const destination = target ?? summary.current
    destination?.focus()
  }, [panel])

  function show(next: Panel, feedback?: Panel) {
    setRequested(next)
    setCompleted(feedback)
  }
  const [status, tone] = statuses[t.status]
  const receipts = state.receipts.filter(
    (r) => r.transferId === t.id || r.allocations?.some((a) => a.transferId === t.id),
  )
  const original = receipts.find((r) => r.kind === 'cash' && r.transferId === t.id)
  const refund = receipts.find((r) => r.kind === 'refund' && r.transferId === t.id)
  const client = state.clients.find((c) => c.id === t.clientId)
  const gnf = (value: number) => money(value, 'GNF', hidden)
  const fcfa = (value: number) => money(value, 'FCFA', hidden)

  return (
    <Dialog
      title={titles[panel]}
      onClose={() => {
        if (!pending) context.close()
      }}
      closeDisabled={pending}
      onBack={panel === 'summary' ? undefined : () => show('summary')}
      backDisabled={pending}
    >
      <div className="stacked" ref={summary} tabIndex={-1}>
        <div className="pair">
          <span className="meta selectable">{t.ref}</span>
          <span className={'badge ' + tone}>{status}</span>
        </div>
        {t.externalRef && <p className="note">Référence d’origine · {t.externalRef}</p>}
      </div>
      {panel === 'summary' && (
        <>
          {completed === 'correct' && (
            <p className="green" role="status">
              Nom corrigé. Le code reste valable.
            </p>
          )}
          {completed === 'report' && t.debt > 0 && (
            <p className="green" role="status">
              Impayé signalé. La dette reste ouverte.
            </p>
          )}
          <div>
            <p className="value">{fcfa(t.total)}</p>
            <h3>{t.beneficiary}</h3>
            <p className="meta">
              {t.advance ? 'Avance client' : 'Au comptant'} · {dateTime(t.at)}
            </p>
          </div>
          <dl>
            <DetailLine label="Client">{t.client}</DetailLine>
            {client && <DetailLine label="Téléphone">{client.phone}</DetailLine>}
            <DetailLine label="Taux client">
              {hidden ? '••••' : formatRate(t.rate)} GNF pour 1 FCFA
            </DetailLine>
            <DetailLine label="Déjà versé">{fcfa(t.paid)}</DetailLine>
            {t.status !== 'incident' && (
              <DetailLine label={t.status === 'cancelled' ? 'Solde annulé' : 'Reste à payer'}>
                {fcfa(t.total - t.paid)}
              </DetailLine>
            )}
            {!t.advance && original && original.amount !== t.repaid && (
              <DetailLine label="Encaissement initial">{gnf(original.amount)}</DetailLine>
            )}
            {/* Annulation and restitution do not erase the historical collection. */}
            <DetailLine label={t.advance ? 'Dette au taux client' : 'Encaissement brut'}>
              {gnf(t.advance ? t.gross : t.repaid)}
            </DetailLine>
            {t.advance && (
              <>
                <DetailLine label="Remboursé">{gnf(t.repaid)}</DetailLine>
                <DetailLine label="Dette restante">{gnf(t.debt)}</DetailLine>
                {(t.reported || (!t.debt && t.repaid > 0)) && (
                  <DetailLine label="État de la dette">
                    {t.debt > 0 ? 'Impayé signalé' : 'Dette soldée'}
                  </DetailLine>
                )}
              </>
            )}
            {t.refunded !== undefined && (
              <DetailLine label="Restitution">
                {t.refunded ? 'Confirmée' : 'En attente'}
                {t.refunded && refund && ' · ' + gnf(refund.amount)}
              </DetailLine>
            )}
          </dl>
          {t.status === 'suspended' && (
            <p className="notice warn">Paiement suspendu pendant l’examen du dossier.</p>
          )}
          {['verify', 'incident'].includes(t.status) && (
            <p className="notice warn">
              Le gestionnaire doit vérifier ce dossier avant tout autre versement.
            </p>
          )}
          {t.mobileId && state.permissions.includes('transfer') && (
            <button type="button" className="btn" onClick={() => navigate('mobileMoney', t.mobileId)}>
              Voir l’opération Mobile Money
            </button>
          )}
          {hidden && (reveal || correct || report) && (
            <p className="note">Affichez les montants pour continuer.</p>
          )}
          {reveal && !hidden && (
            <button
              type="button"
              className="btn primary large"
              data-action="reveal"
              onClick={() => show('reveal')}
            >
              <KeyRound size={16} aria-hidden />
              Afficher le code
            </button>
          )}
          {correct && !hidden && (
            <button
              type="button"
              className="btn"
              data-action="correct"
              onClick={() => show('correct')}
            >
              <Pencil size={16} aria-hidden />
              {titles.correct}
            </button>
          )}
          {report && !hidden && (
            <button
              type="button"
              className="btn"
              data-action="report"
              onClick={() => show('report')}
            >
              {titles.report}
            </button>
          )}
          {client && state.permissions.includes('advance') && (
            <button type="button" className="btn" onClick={() => navigate('clients', client.id)}>
              Voir la fiche client
            </button>
          )}
          {client && t.advance && t.debt > 0 && state.permissions.includes('repay') && (
            <button type="button" className="btn" onClick={() => navigate('repay', client.id)}>
              Encaisser un remboursement
            </button>
          )}
          {!hidden && !!receipts.length && (
            <section className="stacked">
              <h3>Justificatifs du client</h3>
              {receipts.map((r) => (
                <ReceiptButton
                  key={r.id}
                  context={context}
                  id={r.id}
                  label={receiptNames[r.kind] + ' · ' + dateTime(r.at)}
                />
              ))}
            </section>
          )}
          {!!t.history.length && (
            <section>
              <h3>Historique</h3>
              {[...t.history].reverse().map((row, i) => (
                <div className="trail" key={i}>
                  <Clock size={16} aria-hidden />
                  <div>
                    {hidden && /GNF|FCFA/.test(row.label)
                      ? row.label.replace(/\d[\d\s.,]*/g, '•••• ')
                      : row.label}
                    <small>
                      {row.actor} · {dateTime(row.at)}
                    </small>
                  </div>
                </div>
              ))}
            </section>
          )}
        </>
      )}
      {panel === 'reveal' && <Reveal context={context} transfer={t} />}
      {panel === 'correct' && (
        <Correction context={context} transfer={t} done={() => show('summary', 'correct')} />
      )}
      {panel === 'report' && (
        <Confirmation
          context={context}
          action="reportDefault"
          payload={{ transferId: t.id }}
          label="Confirmer le signalement"
          done={() => show('summary', 'report')}
        >
          <h3>{t.client}</h3>
          <p className="pair">
            Dette restante <strong>{gnf(t.debt)}</strong>
          </p>
          <p className="note">
            La dette reste ouverte. Le signalement ne déplace aucun fonds et ne suspend pas le
            paiement au bénéficiaire.
          </p>
        </Confirmation>
      )}
    </Dialog>
  )
}
