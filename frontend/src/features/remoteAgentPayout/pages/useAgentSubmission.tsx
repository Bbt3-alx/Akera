import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { forgetAttempt, readAttempt, submitOnce, type Submission, type SubmissionDetails } from '../submission.ts'

const inProgress = 'Une demande est en cours dans un autre onglet. Attendez sa confirmation.'
const unavailable = 'Reprise indisponible. Vérifiez le stockage du navigateur et la connexion sécurisée avant de réessayer.'

function load(slot: string) {
  try {
    return { attempt: readAttempt(slot), message: '' }
  } catch {
    return { attempt: null, message: unavailable }
  }
}

export function useAgentSubmission(scope: string, kind: Submission) {
  const slot = `akera.agent.${scope}.${kind}`
  const [{ attempt, message }, setState] = useState(() => load(slot))
  const busy = useRef(false)

  async function run<T>(details: SubmissionDetails, send: (key: string) => Promise<T>) {
    if (busy.current) return
    busy.current = true
    try {
      const outcome = await submitOnce(slot, kind, attempt, details, send)
      const current = load(slot)
      switch (outcome.state) {
        case 'success':
          setState(outcome.retained
            ? { attempt: null, message: 'Demande confirmée. Vérifiez l’historique avant tout nouvel envoi.' }
            : current)
          return outcome.result
        case 'changed':
          setState({ attempt, message: 'Les données diffèrent de l’envoi initial. Aucune demande envoyée.' })
          break
        case 'stale':
          setState({ ...current, message: 'La situation a changé dans un autre onglet. Vérifiez l’historique avant de continuer.' })
          break
        case 'busy':
          setState({ ...current, message: inProgress })
          break
        case 'failed':
          setState(current)
      }
    } catch {
      setState({ attempt, message: unavailable })
    } finally {
      busy.current = false
    }
  }

  async function startNew() {
    if (busy.current || !attempt || !window.confirm(
      'Avez-vous vérifié l’historique ? Oublier cette tentative ne l’annule pas. Un nouvel envoi pourrait créer un doublon.',
    )) return
    try {
      const outcome = await forgetAttempt(slot, attempt.key)
      setState(outcome.state === 'busy' ? { attempt, message: inProgress } : load(slot))
    } catch {
      setState({ attempt, message: unavailable })
    }
  }

  function notice(saving: boolean) {
    if (saving || (!attempt && !message)) return null
    const deposit = kind === 'agent-deposit'
    return (
      <div className="ra-retry bg-amber-50" role="alert">
        {message && <p className="font-semibold">{message}</p>}
        {attempt && <>
          <strong>{deposit ? 'Dépôt à vérifier' : 'Ordre à vérifier'}</strong>
          <p>Confirmation non reçue. Reprenez les mêmes informations et saisissez votre PIN.
            Si la demande a déjà abouti, Akera retrouvera sa référence.</p>
          <div>
            <Link to={deposit ? '/app/operations' : '/app/remote-agent-payout?tab=payouts'}>
              {deposit ? 'Consulter l’historique' : 'Consulter les ordres'}
            </Link>
            <button type="button" onClick={startNew}>Oublier après vérification</button>
          </div>
        </>}
      </div>
    )
  }

  return { run, notice, retrying: Boolean(attempt) }
}
