import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import { getStorageItem } from '../../shared/lib/storage'
import Dialog from '../manager/Dialog'
import { useMe } from '../auth/hooks'
import { localApi } from './accessData'
import { useLocalPin } from './localProfile'
import { useWorkspaceCheck } from './useWorkspaceCheck'
import Document from './Document'
import type { State } from './types'
import Shell from './Shell'
import '../manager/manager.css'
import '../correspondent/counter.css'
import './workspace.css'

type Scope = { companyId: string; memberId: string }
type Reply = { state: State; result: Record<string, unknown> }
type Recovery = { state: State; applied: boolean; ref?: string; action?: string }

function message(error: AppApiError) {
  if (error.errorCode === 'INVALID_TRANSACTION_PIN') return 'PIN incorrect. Réessayez.'
  if (error.errorCode === 'TRANSACTION_PIN_NOT_CONFIGURED')
    return 'Créez votre PIN depuis Mon compte.'
  return error.message
}

export default function Workspace({ companyId, memberId }: Scope) {
  const userId = useMe().data?.user.id
  const client = useQueryClient()
  const queryKey = ['collaborator', userId, companyId, memberId]
  const path = localApi + '/' + companyId + '/' + encodeURIComponent(memberId)
  const key = 'akera.local.attempt/' + [userId, companyId, memberId].join('/')
  const [uncertain, setUncertain] = useState(() => getStorageItem(key))
  const [notice, setNotice] = useState('')
  const [pending, setPending] = useState(false)
  const [reset, setReset] = useState(0)
  const [pdf, setPdf] = useState<{ file: File; rights: string; ref: string }>()
  const busy = useRef(false)
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  function checked(s: State) {
    if (
      !alive.current ||
      s.companyId !== companyId ||
      s.memberId !== memberId ||
      s.userId !== userId ||
      !s.permissions.length
    )
      throw Error('Accès indisponible.')
    return s
  }
  const query = useQuery({
    queryKey,
    enabled: !!userId,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    refetchInterval: pending ? false : 30000,
    queryFn: async ({ signal }) => {
      try {
        return checked(await http.get<unknown, State>(path, { signal, timeout: 15000 }))
      } catch (error) {
        // A revocation must replace the snapshot, not leave old rows in the query cache.
        if (error instanceof AppApiError && [401, 403, 404].includes(error.statusCode)) return null
        throw error
      }
    },
  })
  const pin = useLocalPin(companyId, memberId)
  const { checking, epoch } = useWorkspaceCheck(!!userId, pending, query.refetch, pin.refetch)
  const state = query.isFetchedAfterMount ? query.data : undefined
  const rights = state?.permissions.join('/')
  const documentReceipt = pdf && state?.receipts.find((r) => r.id === pdf.ref)
  if (pdf && (pdf.rights !== rights || !documentReceipt || query.isError || query.isPaused))
    setPdf(undefined)
  async function refresh() {
    if (busy.current || checking) throw Error('Vérification en cours.')
    const result = await query.refetch({ throwOnError: true })
    if (!result.data) throw Error('Accès indisponible.')
    return checked(result.data)
  }
  function clear(id: string) {
    if (getStorageItem(key) === id) localStorage.removeItem(key)
    setUncertain(getStorageItem(key))
  }
  async function recover() {
    if (!uncertain || busy.current || checking) return
    busy.current = true
    setPending(true)
    setNotice('')
    try {
      await client.cancelQueries({ queryKey })
      const r = await http.post<unknown, Recovery>(
        path + '/recover',
        { commandId: uncertain },
        { timeout: 18000 },
      )
      client.setQueryData(queryKey, checked(r.state))
      clear(uncertain)
      setReset((n) => n + 1)
      const note = r.applied
        ? 'Opération enregistrée' + (r.ref ? ' · ' + r.ref : '') + '. Ne la ressaisissez pas.'
        : 'Aucune écriture enregistrée pour cette tentative.'
      setNotice(
        r.action === 'requestMobile'
          ? note + ' Consultez la demande dans Mobile Money.'
          : note + ' Si des espèces ont pu être remises, vérifiez l’ordre avant toute nouvelle remise.',
      )
    } catch {
      setNotice('Vérification indisponible. Ne recommencez pas l’opération.')
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  async function run(action: string, payload: Record<string, unknown>) {
    if (busy.current || !state || checking) throw Error('Une opération est déjà en cours.')
    checked(state)
    const prior = getStorageItem(key)
    if (prior) {
      setUncertain(prior)
      throw Error('Vérifiez la dernière tentative.')
    }
    const commandId = crypto.randomUUID()
    try {
      localStorage.setItem(key, commandId)
    } catch {
      throw Error('Autorisez le stockage local pour protéger la reprise après une coupure.')
    }
    busy.current = true
    setPending(true)
    setNotice('')
    try {
      await client.cancelQueries({ queryKey })
      const r = await http.post<unknown, Reply>(
        path + '/commands',
        {
          action,
          payload,
          commandId,
          revision: state.revision,
          privateRevision: state.privateRevision,
        },
        { timeout: 20000 },
      )
      client.setQueryData(queryKey, checked(r.state))
      clear(commandId)
      return r.result
    } catch (error) {
      if (
        error instanceof AppApiError &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        error.statusCode !== 408
      ) {
        clear(commandId)
        if (error.statusCode === 403 || error.statusCode === 409) {
          await query.refetch()
          setNotice(message(error))
          if (action === 'repayAdvance') setReset((n) => n + 1)
        }
        throw Error(message(error), { cause: error })
      }
      setUncertain(commandId)
      throw Error('Confirmation interrompue. Vérifiez son résultat avant de poursuivre.', {
        cause: error,
      })
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  async function receipt(ref: string) {
    if (!state || busy.current || checking) return
    const requested = epoch.current
    try {
      const file = await http.get<Blob, Blob>(path + '/receipts/' + encodeURIComponent(ref), {
        responseType: 'blob',
        timeout: 15000,
      })
      if (!alive.current || epoch.current !== requested) return
      const current = client.getQueryData<State | null>(queryKey)
      if (
        !current ||
        !rights ||
        checked(current).permissions.join('/') !== rights ||
        !current.receipts.some((r) => r.id === ref) ||
        !file.type.startsWith('application/pdf')
      )
        throw Error()
      setPdf({
        ref,
        rights,
        file: new File([file], ref.replace(/[^a-zA-Z0-9-]/g, '') + '.pdf', {
          type: 'application/pdf',
        }),
      })
    } catch {
      setNotice('Justificatif indisponible. Actualisez votre activité.')
    }
  }

  if (!state || query.isError || query.isPaused)
    return (
      <div className="akm akc">
        <main className="akm-view formpage stack">
          {query.isLoading || (!query.isFetchedAfterMount && query.isFetching) ? (
            <p role="status">Ouverture de l’établissement…</p>
          ) : (
            <>
              <h1>Établissement indisponible</h1>
              <p role="alert">Vérifiez votre connexion et votre accès à cet établissement.</p>
              <button className="btn primary" onClick={() => void query.refetch()}>
                Réessayer
              </button>
              <Link className="btn" to="/select-company">
                Mes espaces
              </Link>
            </>
          )}
        </main>
      </div>
    )
  return (
    <>
      {checking && (
        <div className="akm local-access-check" role="status">
          Vérification des accès…
        </div>
      )}
      <div hidden={checking} inert={checking}>
        <Shell
          key={state.permissions.join('/') + ':' + reset}
          state={state}
          run={run}
          pending={pending}
          receipt={receipt}
          refresh={refresh}
          notice={notice}
          dismiss={() => setNotice('')}
        >
          {uncertain && (
            <Dialog title="Vérifier la dernière tentative" onClose={() => {}} closeDisabled>
              <div className="stack">
                <p>
                  La réponse du serveur manque. Évitez toute nouvelle remise ou tout nouvel
                  encaissement.
                </p>
                {notice && <p role="alert">{notice}</p>}
                <button className="btn primary" onClick={() => void recover()} disabled={pending}>
                  {pending ? 'Vérification…' : 'Vérifier le résultat'}
                </button>
                <Link className="btn" to="/select-company">
                  Mes espaces
                </Link>
              </div>
            </Dialog>
          )}
          {!checking && pdf && documentReceipt && (
            <Document file={pdf.file} receipt={documentReceipt} close={() => setPdf(undefined)} />
          )}
        </Shell>
      </div>
    </>
  )
}
