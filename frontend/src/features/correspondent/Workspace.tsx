import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import { getStorageItem } from '../../shared/lib/storage'
import { useCompaniesStore } from '../companies/store'
import type { AuthUser } from '../auth/types'
import type { Props, State } from './types'
import Dialog from '../manager/Dialog'
import Shell from './Shell'
import '../manager/manager.css'
import './counter.css'

const routes: Record<string, string> = {
  '/app/collections': 'transactions',
  '/app/correspondent-collections': 'transactions',
  '/app/company/cash': 'cash',
  '/app/company/exchange-rate': 'rates',
  '/app/security/transaction-pin': 'pin',
  '/app/company/invitations': 'team',
}
type Response = { result: Record<string, unknown>; state: State }
type Recovery = { applied: boolean; action?: string; ref?: string; id?: string; state: State }

function DocumentDialog({ file, close }: { file: File; close: () => void }) {
  const container = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const link = URL.createObjectURL(file)
    container.current?.querySelector('object')?.setAttribute('data', link)
    container.current?.querySelectorAll('a').forEach((anchor) => {
      anchor.href = link
    })
    return () => URL.revokeObjectURL(link)
  }, [file])
  async function share() {
    try {
      await navigator.share({ files: [file], title: file.name })
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError('Téléchargez le PDF pour le partager.')
    }
  }
  return (
    <Dialog title="Justificatif client" onClose={close} wide>
      <div className="stack" ref={container}>
        <object type="application/pdf" aria-label="Aperçu du justificatif">
          <p>Ouvrez le PDF pour consulter et imprimer votre document.</p>
        </object>
        {error && <p role="alert">{error}</p>}
        <div className="akc-actions">
          <a className="btn" target="_blank" rel="noopener">
            Ouvrir et imprimer
          </a>
          <a className="btn primary" download={file.name}>
            Télécharger le PDF
          </a>
          {navigator.canShare?.({ files: [file] }) && (
            <button className="btn" onClick={share}>
              Partager
            </button>
          )}
        </div>
      </div>
    </Dialog>
  )
}

function message(e: unknown) {
  if (!(e instanceof AppApiError)) return 'Vérifiez votre connexion et réessayez.'
  if (e.errorCode === 'INVALID_TRANSACTION_PIN') return 'PIN incorrect. Réessayez.'
  if (e.errorCode === 'TRANSACTION_PIN_NOT_CONFIGURED')
    return 'Créez d’abord votre PIN dans les paramètres.'
  return e.message
}

export default function Workspace({ companyId, user }: { companyId: string; user: AuthUser }) {
  const navigate = useNavigate()
  const location = useLocation()
  const client = useQueryClient()
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [pdf, setPdf] = useState<File>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const scope = user.id + '/' + companyId
  const key = 'akera.correspondent.attempt/' + scope
  const [uncertain, setUncertain] = useState(() => getStorageItem(key))
  const url = '/manager/' + companyId + '/correspondent'
  const queryKey = ['correspondent', companyId, user.id]
  function check(state: State) {
    if (
      state?.companyId !== companyId ||
      state.userId !== user.id ||
      useCompaniesStore.getState().activeCompanyId !== companyId
    )
      throw Error('Établissement indisponible.')
    return state
  }
  const params = new URLSearchParams(location.search)
  const query = useQuery({
    refetchInterval: !pending && params.get('vue') === 'mobileMoney' ? 15000 : false,
    queryKey,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: !pending,
    queryFn: async ({ signal }) => check(await http.get<State, State>(url, { signal, timeout: 15000 })),
  })
  const state = query.data
  const page = params.get('vue') || routes[location.pathname] || 'home'
  const selected = params.get('id') || undefined
  const previous = location.state?.counterScope === scope
  function go(next: string, id?: string) {
    if (busy.current) return
    setNotice('')
    if (next === 'settings' && id === 'companies') return void navigate('/select-company')
    if (next === page && selected === id) return
    const q = new URLSearchParams({ espace: 'correspondant', vue: next })
    if (id) q.set('id', id)
    const replace = next === page && !!selected
    void navigate('/app/dashboard?' + q, {
      replace,
      state: replace ? location.state : { counterScope: scope },
    })
  }
  function goBack() {
    if (busy.current) return
    if (previous) void navigate(-1)
    else go('home')
  }
  async function refresh() {
    const reply = await query.refetch({ throwOnError: true })
    return check(reply.data!)
  }
  function clear(id: string) {
    if (localStorage.getItem(key) === id) localStorage.removeItem(key)
    setUncertain(getStorageItem(key))
  }
  async function recover() {
    if (!uncertain || busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      await client.cancelQueries({ queryKey })
      const response = await http.post<unknown, Recovery>(
        url + '/recover',
        { commandId: uncertain },
        { timeout: 18000 },
      )
      client.setQueryData(queryKey, check(response.state))
      clear(uncertain)
      const { applied, ref, id, action } = response
      if (applied) {
        const t = response.state.transfers.find((row) => row.id === id || row.ref === ref)
        const destinations: Record<string, string> = {
          requestMobile: 'mobileMoney',
          withdrawProfit: 'profits',
          orderDeliver: 'orders',
          inviteCollaborator: 'team',
          editCollaborator: 'team',
          saveClient: 'clients',
          setClientRate: 'rates',
        }
        const next = t ? 'transactions' : (destinations[action ?? ''] ?? 'cash')
        const q = new URLSearchParams({ vue: next })
        if (t) q.set('id', t.id)
        else if (next === 'orders') {
          const order = response.state.orders.find((row) => row.ref === ref)
          if (order) q.set('id', order.id)
        } else if (id && ['team', 'clients', 'mobileMoney'].includes(next)) q.set('id', id)
        void navigate('/app/dashboard?' + q, { replace: true })
      }
      setNotice(
        applied
          ? 'Opération déjà enregistrée' + (ref ? ' · ' + ref : '') + '. Ne la ressaisissez pas.'
          : 'Cette tentative n’a pas été enregistrée. Vous pouvez reprendre la saisie.',
      )
    } catch (e) {
      setError(message(e))
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  async function run(action: string, payload: object) {
    if (busy.current || !state) throw Error('Une vérification est en cours.')
    check(state)
    const existing = getStorageItem(key)
    if (existing) {
      setUncertain(existing)
      throw Error('Vérifiez la dernière tentative.')
    }
    const commandId = crypto.randomUUID()
    try {
      localStorage.setItem(key, commandId)
    } catch {
      throw Error('Autorisez le stockage local pour protéger la reprise en cas de coupure.')
    }
    busy.current = true
    setPending(true)
    setNotice('')
    try {
      await client.cancelQueries({ queryKey })
      const response = await http.post<unknown, Response>(
        url + '/commands',
        {
          commandId,
          action,
          payload,
          revision: state.revision,
          privateRevision: state.privateRevision,
        },
        { timeout: 20000 },
      )
      client.setQueryData(queryKey, check(response.state))
      clear(commandId)
      return response.result
    } catch (e) {
      if (
        e instanceof AppApiError &&
        e.statusCode >= 400 &&
        e.statusCode < 500 &&
        e.statusCode !== 408
      ) {
        clear(commandId)
        if ([403, 409].includes(e.statusCode)) await query.refetch()
        throw Error(message(e), { cause: e })
      }
      setUncertain(commandId)
      throw Error('Confirmation interrompue. Vérifiez le résultat avant de reprendre.', { cause: e })
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  async function receipt(ref: string) {
    const bytes = await http.get<Blob, Blob>(url + '/receipts/' + encodeURIComponent(ref), {
      responseType: 'blob',
      timeout: 15000,
    })
    if (state && check(state) && bytes.type.startsWith('application/pdf'))
      setPdf(new File([bytes], ref.replace(/[^a-zA-Z0-9-]/g, '') + '.pdf', { type: 'application/pdf' }))
    else throw Error('Justificatif indisponible.')
  }
  if (
    !state ||
    state.companyId !== companyId ||
    state.userId !== user.id ||
    query.isError ||
    query.isPaused
  )
    return (
      <div className="akm akc">
        <main className="akm-view formpage stack">
          {query.isLoading ? (
            <p role="status">Ouverture de l’établissement…</p>
          ) : (
            <>
              <h1>Établissement indisponible</h1>
              <p role="alert">Vérifiez votre connexion et votre accès à cette entreprise.</p>
              <button className="btn primary" onClick={() => void query.refetch()}>
                Réessayer
              </button>
              <button className="btn" onClick={() => navigate('/select-company')}>
                Changer d’entreprise
              </button>
            </>
          )}
        </main>
      </div>
    )
  const props: Props = {
    page,
    selected,
    go,
    goBack,
    state,
    pending,
    hidden,
    run,
    refresh,
    receipt,
    toggleHidden: () => setHidden((v) => !v),
  }
  return (
    <Shell {...props} user={user} notice={notice}>
      {uncertain && (
        <Dialog title="Vérifier la dernière tentative" closeDisabled onClose={() => {}}>
          <div className="stack">
            <p>
              La confirmation a été interrompue. Vérifiez si Akera a enregistré l’opération avant de
              reprendre.
            </p>
            {error && <p role="alert">{error}</p>}
            <button className="btn primary" disabled={pending} onClick={recover}>
              {pending ? 'Vérification…' : 'Vérifier le résultat'}
            </button>
            <button className="btn" disabled={pending} onClick={() => navigate('/select-company')}>
              Changer d’entreprise
            </button>
          </div>
        </Dialog>
      )}
      {pdf && <DocumentDialog file={pdf} close={() => setPdf(undefined)} />}
    </Shell>
  )
}
