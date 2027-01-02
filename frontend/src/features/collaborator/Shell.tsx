import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Activity as ActivityIcon,
  Banknote,
  BookUser,
  Building2,
  Calculator,
  ChartNoAxesColumn,
  ChevronRight,
  CircleUserRound,
  Eye,
  EyeOff,
  HandCoins,
  House,
  Menu,
  ReceiptText,
  RefreshCw,
  Search,
  Smartphone,
  Send,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import { clean, formatRate } from '../correspondent/transferData'
import Dialog, { money } from '../manager/Dialog'
import { LocalSearch, type LocalResult } from '../manager/Finder'
import { labels } from './accessData'
import { useLocalPin, useLocalProfile } from './localProfile'
import Account from './Account'
import Activity from './Activity'
import Operations from './Operations'
import MobileWorkspace from '../mobileMoney/MobileWorkspace'
import Orders from './Orders'
import type { OperationProps, Page, Permission, State } from './types'

type Props = Omit<OperationProps, 'navigate' | 'close' | 'page' | 'selected' | 'hidden'> & {
  children: ReactNode
  notice: string
  dismiss: () => void
}
type Entry = [Page, string, LucideIcon, Permission?]
const nav: Entry[] = [
  ['home', 'Accueil', House],
  ['transfer', 'Nouveau transfert', Send, 'transfer'],
  ['mobileMoney', 'Mobile Money', Smartphone, 'transfer'],
  ['advance', 'Nouvelle avance', HandCoins, 'advance'],
  ['simulate', 'Simuler un transfert', Calculator, 'rate'],
  ['repay', 'Encaisser', Wallet, 'repay'],
  ['clients', 'Clients', BookUser, 'advance'],
  ['orders', 'Ordres de retrait', Banknote, 'order'],
  ['deliveries', 'Mes remises', ReceiptText, 'order'],
  ['activity', 'Mon activité', ActivityIcon],
  ['reports', 'Rapports', ChartNoAxesColumn, 'reports'],
  ['account', 'Mon compte', CircleUserRound],
]
function menu(s: State) {
  return nav.filter(([key, , , right]) => {
    if (key === 'activity')
      return (
        s.activity.some((r) => r.mine) ||
        s.permissions.some((p) => ['transfer', 'advance', 'repay', 'order'].includes(p))
      )
    if (key === 'simulate' && s.permissions.some((p) => p === 'transfer' || p === 'advance'))
      return false
    return !right || s.permissions.includes(right)
  })
}

type LinkProps = { state: State; go: OperationProps['navigate']; hidden: boolean }
function find(state: State, go: LinkProps['go'], query: string) {
  const term = clean(query)
  const results: LocalResult[] = []
  function add(title: string, kind: string, page: Page, id?: string, detail?: string) {
    if (term && clean(title + ' ' + (detail ?? kind)).includes(term))
      results.push({ title, kind, detail, open: () => go(page, id) })
  }
  for (const [key, label] of menu(state)) add(label, 'Navigation', key)
  if (state.permissions.includes('transfer'))
    for (const op of state.mobileMoney?.operations ?? [])
      add(
        op.phone,
        'Mobile Money',
        'mobileMoney',
        op.id,
        [op.ref, op.operatorRef].filter(Boolean).join(' · '),
      )
  for (const t of state.transfers)
    add(t.client + ' → ' + t.beneficiary, 'Transfert', 'detail', t.id, t.ref)
  for (const c of state.clients)
    add(
      c.name,
      'Client',
      state.permissions.includes('advance') ? 'clients' : 'repay',
      c.id,
      c.phone,
    )
  for (const o of state.orders) add(o.recipient, 'Ordre de retrait', 'orders', o.id, o.ref)
  for (const r of state.activity)
    if (!r.transferId) add(r.name, 'Activité', r.mine ? 'activity' : 'reports', r.ref, r.ref)
  return results
}

function Home({
  state,
  go,
  hidden,
  receipt,
  name,
}: LinkProps & { receipt: OperationProps['receipt']; name: string }) {
  const entries = menu(state)
  const tasks = entries.filter(([key]) =>
    ['transfer', 'advance', 'repay', 'orders', 'simulate'].includes(key),
  )
  const shortcuts = tasks.length ? tasks : entries.filter(([key]) => key === 'reports')
  const own = entries.some(([key]) => key === 'activity')
  const orders = state.orders.filter((o) => !o.cancelled && o.sent < o.amount)
  const totals = state.activity.filter(
    (r) => r.mine && r.at.slice(0, 10) === new Date().toISOString().slice(0, 10),
  )
  const collected = totals
    .filter((r) => ['cash', 'repayment'].includes(r.kind))
    .reduce((sum, r) => sum + r.amount, 0)
  const has = (k: Permission) => state.permissions.includes(k)
  return (
    <div className="stack">
      <div className="titlebar">
        <h1>Bonjour, {name}</h1>
      </div>
      <div className="group shortcuts akc-actions">
        {shortcuts.map(([key, label, Icon], i) => (
          <button className={i ? 'btn' : 'btn primary'} key={key} onClick={() => go(key)}>
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>
      <div className="local-summary">
        <section>
          <h2>{own ? 'Ma journée' : 'Mon établissement'}</h2>
          {has('transfer') || has('repay') ? (
            <>
              <p className="value">{money(collected, 'GNF', hidden)}</p>
              <p className="note">Encaissé aujourd’hui</p>
            </>
          ) : (
            <p className="value">{state.companyName}</p>
          )}
          {(has('rate') || has('transfer') || has('advance')) && (
            <div className="line">
              <span>Taux client</span>
              <strong>{hidden ? '••••' : formatRate(state.clientRate)} GNF / FCFA</strong>
            </div>
          )}
          {own && (
            <button className="choice" onClick={() => go('activity')}>
              <span className="grow">Mes opérations du jour</span>
              {totals.length}
              <ChevronRight size={16} />
            </button>
          )}
          {has('order') && (
            <button className="choice" onClick={() => go('orders')}>
              <span className="grow">Ordres en attente</span>
              {orders.length}
              <ChevronRight size={16} />
            </button>
          )}
          {has('reports') && own && (
            <button className="choice" onClick={() => go('reports')}>
              <span className="grow">Activité de l’établissement</span>
              <ChevronRight size={16} />
            </button>
          )}
        </section>
        <section>
          <button className="cap local-heading" onClick={() => go('account')}>
            <h2>Mes autorisations</h2>
            <ChevronRight size={16} />
          </button>
          <p className="note">Établissement de {state.ownerName}</p>
          <ul>
            {state.permissions.map((p) => (
              <li key={p}>{labels[p]}</li>
            ))}
          </ul>
        </section>
      </div>
      {own && <Activity state={state} navigate={go} hidden={hidden} receipt={receipt} recent />}
    </div>
  )
}

export default function Shell(props: Props) {
  const { state, pending, children, notice, dismiss, refresh } = props
  const switchSpace = useNavigate()
  const [params, setParams] = useSearchParams()
  const [panel, setPanel] = useState<'menu' | 'search'>()
  const [hidden, setHidden] = useState(false)
  const [updating, setUpdating] = useState(false)
  const main = useRef<HTMLElement>(null)
  const profile = useLocalProfile(state.companyId, state.memberId)
  const pin = useLocalPin(state.companyId, state.memberId)
  const entries = menu(state)
  const selected = params.get('id') || undefined
  const [page, title] = entries.find(([key]) => key === params.get('vue')) ?? entries[0]
  const detail = params.get('fiche') || undefined
  const canWrite = state.permissions.some((p) => !['reports', 'rate'].includes(p))
  const ready = pin.data?.configured
  const identity = profile.profile?.preferredName || state.name
  function go(next: Page, id?: string) {
    if (pending) return
    setPanel(undefined)
    dismiss()
    if (next === 'detail' && id) {
      if (!state.transfers.some((t) => t.id === id)) return
      const keep = page === 'home' || page === 'activity' || page === 'reports'
      const q = keep ? new URLSearchParams(params) : new URLSearchParams({ vue: 'activity' })
      q.set('fiche', id)
      setParams(q)
      return
    }
    if (!entries.some(([key]) => key === next)) return
    const q = new URLSearchParams({ vue: next })
    if (id) q.set('id', id)
    setParams(q)
  }
  function close() {
    if (pending) return
    if (detail || selected) {
      const q = new URLSearchParams(params)
      q.delete(detail ? 'fiche' : 'id')
      setParams(q, { replace: true })
    } else go('home')
  }
  useEffect(() => {
    const previous = document.title
    document.title = title + ' · ' + state.companyName + ' · Akera'
    main.current?.parentElement?.scrollTo?.(0, 0)
    if (!document.querySelector('dialog[open]')) main.current?.focus({ preventScroll: true })
    return () => {
      document.title = previous
    }
  }, [title, state.companyName])
  useEffect(() => {
    function search(e: KeyboardEvent) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'k' &&
        !pending &&
        !document.querySelector('dialog[open]')
      ) {
        e.preventDefault()
        setPanel('search')
      }
    }
    window.addEventListener('keydown', search)
    return () => window.removeEventListener('keydown', search)
  }, [pending])
  const common = {
    state,
    run: props.run,
    receipt: props.receipt,
    refresh,
    hidden,
    pending,
    navigate: go,
    close,
    selected,
  }
  function content() {
    switch (page) {
      case 'mobileMoney':
        return (
          <MobileWorkspace
            key={state.companyId + '/' + state.memberId}
            role="collaborator"
            onDismissSelection={close}
            quote={{
              clientRate: state.clientRate,
              roundGNF: state.settings.roundGNF,
              offerVersion: state.offerVersion,
            }}
            {...common}
          />
        )
      case 'home':
        return (
          <Home
            state={state}
            go={go}
            hidden={hidden}
            receipt={props.receipt}
            name={identity.split(' ')[0]}
          />
        )
      case 'account':
        return (
          <Account
            companyId={state.companyId}
            memberId={state.memberId}
            permissions={state.permissions}
          />
        )
      case 'orders':
      case 'deliveries':
        return (
          <Orders
            key={page}
            {...common}
            orders={state.orders}
            mine={page === 'deliveries'}
            onClose={close}
          />
        )
      case 'activity':
      case 'reports':
        return (
          <Activity
            key={page + (selected ?? '')}
            {...common}
            reports={page === 'reports'}
            query={selected}
          />
        )
      case 'detail':
        return null
      default:
        return <Operations {...common} page={page} />
    }
  }
  const navLinks = (
    <nav aria-label="Navigation principale">
      <p className="tiny local-holder">Chez {state.ownerName}</p>
      {entries.map(([key, label, Icon]) => (
        <button
          className="side-link"
          key={key}
          aria-current={page === key ? 'page' : undefined}
          onClick={() => go(key)}
        >
          <Icon size={16} />
          {label}
        </button>
      ))}
      <hr />
      <button className="side-link" onClick={() => switchSpace('/select-company')}>
        <Building2 size={16} />
        Mes espaces
      </button>
    </nav>
  )
  const form = ['advance', 'transfer', 'simulate', 'account'].includes(page)
  return (
    <div className="akm mgr akc local-desk" data-theme={profile.theme}>
      <button className="skip" onClick={() => main.current?.focus()}>
        Aller au contenu
      </button>
      <div className="akm-shell">
        <aside className="akm-rail">
          <button
            className="org"
            onClick={() => switchSpace('/select-company')}
            title={state.companyName}
          >
            <span className="round">
              <Building2 size={17} />
            </span>
            <span className="grow">{state.companyName}</span>
          </button>
          {navLinks}
        </aside>
        <div className="akm-workspace">
          <header className="akm-top">
            <button
              className="icon mobile"
              aria-label="Ouvrir la navigation"
              onClick={() => setPanel('menu')}
            >
              <Menu size={19} />
            </button>
            <button
              className="mobile local-brand"
              title={state.companyName}
              onClick={() => go('home')}
            >
              <span>{state.companyName}</span>
            </button>
            <button
              className="btn search"
              aria-label="Rechercher dans Akera"
              aria-keyshortcuts="Control+K Meta+K"
              disabled={pending}
              onClick={() => setPanel('search')}
            >
              <Search size={17} />
              <span className="desktop">
                Rechercher dans Akera <kbd>Ctrl K</kbd>
              </span>
            </button>
            <span className="grow desktop" />
            <button
              className="icon"
              aria-label="Actualiser"
              disabled={pending || updating}
              onClick={async () => {
                setUpdating(true)
                try {
                  await refresh()
                } catch {
                  return
                } finally {
                  setUpdating(false)
                }
              }}
            >
              <RefreshCw size={16} />
            </button>
            <button
              className="icon"
              aria-label={hidden ? 'Afficher les montants' : 'Masquer les montants'}
              onClick={() => setHidden(!hidden)}
            >
              {hidden ? <Eye size={17} /> : <EyeOff size={17} />}
            </button>
            <button
              className="round local-avatar"
              aria-label="Mon compte"
              title={identity}
              onClick={() => go('account')}
            >
              {identity.slice(0, 1).toUpperCase()}
            </button>
          </header>
          <main ref={main} className={'akm-view' + (form ? ' formpage' : '')} tabIndex={-1}>
            {notice && (
              <div role="status" className="notice pair">
                {notice}
                <button className="icon" aria-label="Fermer le message" onClick={dismiss}>
                  <X size={15} />
                </button>
              </div>
            )}
            {canWrite && ready === false && page !== 'account' && (
              <div className="notice pair">
                <span>Un PIN personnel est nécessaire pour confirmer vos opérations.</span>
                <button className="btn" onClick={() => go('account')}>
                  Créer mon PIN
                </button>
              </div>
            )}
            {content()}
          </main>
        </div>
      </div>
      {detail && <Operations {...common} page="detail" selected={detail} />}
      {panel === 'menu' && (
        <Dialog title={state.companyName} onClose={() => setPanel(undefined)}>
          {navLinks}
        </Dialog>
      )}
      {panel === 'search' && (
        <LocalSearch find={(query) => find(state, go, query)} close={() => setPanel(undefined)} />
      )}
      {children}
    </div>
  )
}
