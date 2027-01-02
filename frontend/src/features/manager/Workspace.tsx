import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import { getStorageItem } from '../../shared/lib/storage'
import { useCompaniesStore } from '../companies/store'
import { AUTH_ME_QUERY_KEY } from '../auth/hooks'
import type { ManagerProps, ManagerState } from './types'
import { RuleFields } from './OpeningFields'
import { money } from './Dialog'
import Reports from '../reports/Reports'
import MobileWorkspace from '../mobileMoney/MobileWorkspace'
import ManagerShell from './ManagerShell'
import Audit from './Audit'
import Payments from './Payments'
import Treasury from './Treasury'
import './opening.css'

const paymentPages = ['transactions', 'payments', 'pay', 'advances', 'incidents']
const treasuryPages = ['cash', 'transit', 'exchange', 'orders', 'reservations', 'results']
const pages = [
  ...paymentPages,
  ...treasuryPages,
  'home',
  'team',
  'settings',
  'rates',
  'profile',
  'security',
  'audit',
  'reports',
  'mobileMoney',
]
const shortcuts: Record<string, string> = {
  '/app/collections': 'transactions',
  '/app/correspondent-collections': 'transactions',
  '/app/company/cash': 'cash',
  '/app/company/exchange-rate': 'rates',
  '/app/security/transaction-pin': 'security',
  '/app/reconciliation': 'audit',
  '/app/audit-timeline': 'audit',
  '/app/company/invitations': 'team',
  '/app/invitations': 'settings',
}
const theme = () => (getStorageItem('akera.manager.theme') === 'light' ? 'light' : 'dark')
function Existing({ state, run, pending }: ManagerProps) {
  const navigate = useNavigate()
  const [rules, setRules] = useState(state.settings)
  const [error, setError] = useState('')
  return (
    <div className="akm mgr ak-opening" data-theme={theme()}>
      <main className="open-centered">
        <h1>Reprendre {state.companyName}</h1>
        <p className="note">
          Ce registre reprend les avoirs, transferts et retraits déjà saisis dans Akera. Après
          confirmation, les opérations financières de cette entreprise passent par le nouveau
          circuit.
        </p>
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault()
            const fields = new FormData(e.currentTarget)
            setError('')
            try {
              await run('adopt', {
                ...rules,
                cost: fields.get('cost'),
                estimated: fields.has('estimated'),
                pin: fields.get('pin'),
              })
            } catch (e) {
              setError((e as Error).message)
            }
          }}
        >
          <div className="line">
            <span>Caisse actuelle</span>
            <strong>{money(state.cash.main)}</strong>
          </div>
          <label>
            Coût moyen en GNF pour 1 FCFA
            <input type="number" min="0" step="any" name="cost" required={state.cash.main > 0} />
          </label>
          <label className="check">
            <input type="checkbox" name="estimated" />
            Coût estimé
          </label>
          <RuleFields value={rules} onChange={setRules} />
          <label>
            PIN de transaction
            <input
              name="pin"
              required
              type="password"
              autoComplete="off"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
            />
          </label>
          {error && (
            <p className="notice warn" role="alert">
              {error}
            </p>
          )}
          <div className="formfoot">
            <button type="button" className="btn" onClick={() => navigate('/app/dashboard')}>
              Retour
            </button>
            <button disabled={pending} className="btn primary">
              Valider la reprise
            </button>
          </div>
        </form>
      </main>
    </div>
  )
}

type Response = { state: ManagerState; result: Record<string, unknown> }
export default function Workspace({ companyId }: { companyId: string }) {
  const client = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const [pending, setPending] = useState(false)
  const [hidden, setHidden] = useState(false)
  const busy = useRef(false)
  const uncertain = useRef<
    { key: string; action: string; signature: string; revision: number } | undefined
  >(undefined)
  const api = '/manager/' + companyId
  const queryKey = ['manager', companyId]
  const params = new URLSearchParams(location.search)
  const query = useQuery({
    refetchInterval: !pending && params.get('vue') === 'mobileMoney' ? 15000 : false,
    queryKey,
    retry: false,
    refetchOnWindowFocus: !pending,
    queryFn: async ({ signal }) => {
      const data = await http.get<ManagerState, ManagerState>(api, { signal })
      if (data.companyId !== companyId || (!data.legacy && !Array.isArray(data.members)))
        throw new Error('Registre indisponible pour cet accès.')
      return data
    },
  })
  const requested = params.get('vue') || shortcuts[location.pathname] || 'home'
  const page = pages.includes(requested) ? requested : 'home'
  const selected =
    params.get('fiche') || (location.pathname === '/app/invitations' ? 'received' : undefined)
  // Only follow history entries created inside this company's workspace.
  const previous = location.state?.managerPrevious
  const hasPrevious = previous?.companyId === companyId
  const canNavigate = () =>
    !busy.current && useCompaniesStore.getState().activeCompanyId === companyId
  const go: ManagerProps['go'] = (next, key) => {
    if (!canNavigate()) return
    if (!query.isFetching) void query.refetch()
    if (page === next && selected === key) return
    if (hasPrevious && previous.page === next && previous.selected === key) {
      navigate(-1)
      return
    }
    const q = new URLSearchParams({ espace: 'correspondants', vue: next })
    if (key) q.set('fiche', key)
    // Closing a linked detail must not put the closed detail back in the path.
    const closingDetail = next === page && !!selected && !key
    const source = closingDetail ? previous : { companyId, page, selected }
    navigate('/app/dashboard?' + q, {
      replace: closingDetail,
      state: next === 'home' ? null : { managerPrevious: source },
    })
  }
  const goBack = () => {
    if (!canNavigate()) return
    if (!hasPrevious) return go('home')
    if (!query.isFetching) void query.refetch()
    navigate(-1)
  }
  const state = query.data
  if (!state || query.isError)
    return (
      <div className="akm ak-opening" data-theme={theme()}>
        <main className="open-centered stack">
          {query.isError ? (
            <>
              <h1>Registre indisponible</h1>
              <p role="alert">{query.error.message}</p>
              <button className="btn" onClick={() => void query.refetch()}>
                Réessayer
              </button>
              <button className="btn" onClick={() => navigate('/select-company')}>
                Changer d’entreprise
              </button>
            </>
          ) : (
            <p role="status">Ouverture du registre…</p>
          )}
        </main>
      </div>
    )

  const run: ManagerProps['run'] = async (action, payload) => {
    if (busy.current) throw Error('Une opération est en cours.')
    if (useCompaniesStore.getState().activeCompanyId !== companyId)
      throw Error('Entreprise modifiée. Rouvrez le dossier.')
    const signature = JSON.stringify(payload, (key, value) => (key === 'pin' ? undefined : value))
    const previous = uncertain.current
    const attempt =
      previous?.action === action && previous.signature === signature
        ? previous
        : { signature, action, key: crypto.randomUUID(), revision: state.revision }
    busy.current = true
    setPending(true)
    try {
      await client.cancelQueries({ queryKey })
      const data = await http.post<Response, Response>(api + '/commands', {
        action,
        payload,
        commandId: attempt.key,
        revision: attempt.revision,
      })
      uncertain.current = undefined
      if (useCompaniesStore.getState().activeCompanyId !== companyId)
        throw Error('Entreprise différente. Vérifiez le registre avant de réessayer.')
      client.setQueryData(queryKey, data.state)
      if (action === 'adopt') await client.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY })
      return data.result
    } catch (e) {
      if (e instanceof AppApiError) {
        if (!e.statusCode || e.statusCode >= 500) {
          uncertain.current = attempt
          throw Error(
            'Confirmation incertaine. Réessayez sans modifier les données pour retrouver le résultat.',
            { cause: e },
          )
        }
        if (e.statusCode === 409) {
          uncertain.current = undefined
          await query.refetch()
        }
        if (e.errorCode === 'INVALID_TRANSACTION_PIN')
          throw Error('PIN incorrect. Vérifiez les six chiffres.', { cause: e })
        if (e.errorCode === 'TRANSACTION_PIN_NOT_CONFIGURED')
          throw Error('Configurez votre PIN dans les paramètres de sécurité.', { cause: e })
      }
      throw e
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  const props = {
    state,
    page,
    selected,
    go,
    goBack,
    run,
    pending,
    hidden,
    toggleHidden: () => setHidden((v) => !v),
  }
  if (state.legacy) return <Existing {...props} />
  return (
    <ManagerShell {...props}>
      {page === 'mobileMoney' && (
        <MobileWorkspace
          key={companyId}
          role="manager"
          cash={state.cash.main}
          onDismissSelection={() => go('mobileMoney')}
          {...props}
        />
      )}
      {paymentPages.includes(page) && <Payments key={page + '-' + (selected ?? '')} {...props} />}
      {treasuryPages.includes(page) && <Treasury key={page + '-' + (selected ?? '')} {...props} />}
      {page === 'reports' && <Reports {...props} key={companyId + '/' + (selected ?? '')} />}
      {page === 'audit' && <Audit key={selected} {...props} />}
    </ManagerShell>
  )
}
