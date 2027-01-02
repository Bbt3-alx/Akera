import { useEffect, useRef, useState, type Ref } from 'react'
import {
  Activity,
  ChartNoAxesCombined,
  ArrowLeftRight,
  Banknote,
  Bell,
  BookUser,
  Building2,
  ChevronRight,
  Eye,
  EyeOff,
  HandCoins,
  House,
  Menu,
  Percent,
  Search,
  Send,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { AuthUser } from '../auth/types'
import { useTransactionPinStatus } from '../security/hooks'
import { useManagerProfile, type Category, type Notifications } from '../manager/profileAccess'
import AccountPopover from '../manager/AccountPopover'
import ManagerProfile from '../manager/ManagerProfile'
import { TransactionPin } from '../manager/TransactionPin'
import LogoutDialog from '../manager/LogoutDialog'
import Dialog, { BackButton } from '../manager/Dialog'
import { clean } from './transferData'
import type { Props, State } from './types'
import Home from './Home'
import Transfer from './Transfer'
import Reports from '../reports/Reports'
import Transactions from './Transactions'
import Clients from './Clients'
import Team from './Team'
import Treasury from './Treasury'

type Item = [string, string, LucideIcon]
const activity: Item[] = [
  ['home', 'Accueil', House],
  ['new', 'Nouveau transfert', Send],
  ['transactions', 'Transactions', ArrowLeftRight],
  ['clients', 'Clients', BookUser],
  ['advances', 'Avances', HandCoins],
  ['reports', 'Rapports', ChartNoAxesCombined],
]
const cash: Item[] = [
  ['cash', 'Caisse', Wallet],
  ['orders', 'Ordres de retrait', Banknote],
  ['profits', 'Bénéfices', Percent],
]
const pages: Item[] = [
  ...activity,
  ...cash,
  ['team', 'Équipe', Users],
  ['rates', 'Taux et arrondis', Percent],
  ['settings', 'Paramètres', Settings],
  ['profile', 'Mon profil', Users],
  ['pin', 'PIN de transaction', Settings],
]
const labels: Record<Category, [string, string]> = {
  transfers: ['Transferts', 'Demandes en cours et restitutions à remettre'],
  treasury: ['Trésorerie', 'Ordres de retrait à exécuter'],
  checks: ['Reprise', 'Dossiers à compléter'],
  team: ['Équipe', 'Invitations en attente ou expirées'],
}
type Link = [string, string, string?]
function reminders(s: State, prefs?: Notifications) {
  const rows: Link[] = []
  const refunds = new Set(s.refunds.filter((r) => !r.paid).map((r) => r.transferId))
  function add(category: Category, count: number, title: string, page: string) {
    if (count && prefs?.[category])
      rows.push([title + ' · ' + count, page, page === 'team' ? 'invitations' : undefined])
  }
  add(
    'transfers',
    s.transfers.filter((t) => t.status === 'suspended').length,
    'Demandes en cours',
    'transactions',
  )
  add(
    'transfers',
    s.transfers.filter((t) => s.finance.privateTerms[t.id]?.refund || refunds.has(t.id)).length,
    'Restitutions',
    'transactions',
  )
  add(
    'treasury',
    s.orders.filter((o) => !o.cancelled && o.sent < o.amount).length,
    'Ordres à remettre',
    'orders',
  )
  add('checks', s.finance.incomplete, 'Dossiers à compléter', 'transactions')
  add(
    'team',
    s.team.members.filter((m) => ['expired', 'invited'].includes(m.status)).length,
    'Invitations à suivre',
    'team',
  )
  return rows
}

function Links({ rows, go }: { rows: Link[]; go: Props['go'] }) {
  return (
    <div>
      {rows.map(([label, page, id]) => (
        <button
          type="button"
          className="choice"
          key={[label, page, id].join('/')}
          onClick={() => go(page, id)}
        >
          <span className="grow">{label}</span>
          <ChevronRight size={16} />
        </button>
      ))}
    </div>
  )
}
function SearchPanel({ state: s, go, field }: Props & { field: Ref<HTMLInputElement> }) {
  const [text, setText] = useState('')
  const term = clean(text)
  const results: Link[] = pages.map(([key, label]) => [label, key])
  if (term) {
    for (const t of s.transfers)
      results.push([
        [t.ref, t.client, t.beneficiary, t.externalRef].filter(Boolean).join(' · '),
        'transactions',
        t.id,
      ])
    for (const c of s.finance.clients) results.push([c.name + ' · ' + c.phone, 'clients', c.id])
    for (const o of s.orders) results.push([o.ref + ' · ' + o.recipient, 'orders', o.id])
    for (const r of s.finance.receipts)
      results.push([r.ref + ' · ' + r.client, 'transactions', r.transferId])
  }
  const matches = results.filter(([label]) => clean(label).includes(term))
  return (
    <div className="stack">
      <label>
        Référence, nom ou rubrique
        <input
          ref={field}
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing || !matches[0]) return
            // La fermeture rend le focus au bouton précédent avant l’action native d’Entrée.
            e.preventDefault()
            go(matches[0][1], matches[0][2])
          }}
        />
      </label>
      {!matches.length && <p role="status">Aucun résultat dans cet établissement.</p>}
      <Links rows={matches.slice(0, 30)} go={go} />
      {matches.length > 30 && (
        <p className="note">Précisez la recherche pour voir les autres résultats.</p>
      )}
    </div>
  )
}
function Navigation({ page, go }: Pick<Props, 'page' | 'go'>) {
  const link = ([key, label, Icon]: Item) => (
    <button
      key={key}
      className="side-link"
      aria-current={page === key ? 'page' : undefined}
      onClick={() => go(key)}
    >
      <Icon size={16} />
      {label}
    </button>
  )
  return (
    <nav aria-label="Navigation principale">
      <div className="nav-top">
        <button aria-pressed={page !== 'team'} onClick={() => go('home')}>
          <Activity size={16} />
          Activité
        </button>
        <button aria-pressed={page === 'team'} onClick={() => go('team')}>
          <Users size={16} />
          Équipe
        </button>
      </div>
      {activity.map(link)}
      <hr />
      <p className="tiny">Trésorerie</p>
      {cash.map(link)}
    </nav>
  )
}
type Panel = 'menu' | 'profile' | 'search' | 'notifications' | 'pin' | 'logout' | 'appearance'

export default function Shell(props: Props & { user: AuthUser; notice: string }) {
  const { page, state, selected, user, pending, hidden, toggleHidden, go, children } = props
  const [panel, setPanel] = useState<Panel>()
  const access = useManagerProfile(state.companyId, user.id, true)
  const pin = useTransactionPinStatus(!['home', 'pin'].includes(page), user.id)
  const saved = access.profile
  const notices = reminders(state, saved?.notifications)
  const initials = ((user.firstName?.[0] ?? '') + (user.lastName?.[0] ?? '')).toUpperCase() || 'C'
  const main = useRef<HTMLElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  // Le dialogue natif choisit son premier bouton à l’ouverture, après le montage du champ.
  useEffect(() => {
    if (panel === 'search') searchField.current?.focus()
  }, [panel])
  const company = state.companyName
  const name = saved?.preferredName || user.firstName || state.name
  const title = pages.find(([key]) => key === page)?.[1] ?? 'Accueil'
  useEffect(() => {
    const previous = document.title
    document.title = title + ' · ' + company + ' · Akera'
    main.current?.parentElement?.scrollTo?.(0, 0)
    if (!document.querySelector('dialog[open]')) main.current?.focus({ preventScroll: true })
    return () => {
      document.title = previous
    }
  }, [title, company])
  useEffect(() => {
    function search(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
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
  const close = () => setPanel(undefined)
  function open(next: string, id?: string) {
    if (pending) return
    if (next === 'appearance') return setPanel('appearance')
    if (next === 'security') return setPanel('pin')
    close()
    go(next, id)
  }
  const maskLabel = hidden ? 'Afficher les soldes' : 'Masquer les soldes'
  const profile = panel === 'profile' || panel === 'appearance'
  const large = ['transactions', 'advances', 'clients'].includes(page)
  function content() {
    switch (page) {
      case 'new':
        return <Transfer {...props} key={selected} />
      case 'reports':
        return <Reports {...props} key={state.companyId + '/' + state.memberId + '/' + (selected ?? '')} />
      case 'transactions':
        return <Transactions {...props} key={selected} />
      case 'clients':
      case 'advances':
        return <Clients {...props} key={page + '/' + (selected ?? '')} />
      case 'team':
        return <Team {...props} key={selected} />
      case 'cash':
      case 'orders':
      case 'profits':
      case 'rates':
        return <Treasury {...props} key={page} />
      case 'pin':
        return <TransactionPin companyId={state.companyId} userId={user.id} />
      case 'profile':
        return (
          <ManagerProfile
            roleLabel="Correspondant"
            labels={labels}
            access={access}
            user={user}
            initials={initials}
            go={open}
            selected={selected}
          />
        )
      case 'settings':
        return (
          <section className="stack">
            <h1>Paramètres</h1>
            <Links
              go={open}
              rows={[
                ['Taux client et arrondis', 'rates'],
                ['Mon profil', 'profile'],
                ['Notifications', 'profile', 'notifications'],
                ['Apparence', 'appearance'],
                ['Sécurité', 'profile', 'security'],
                ['PIN de transaction', 'pin'],
                ['Mon équipe', 'team'],
                ['Changer d’entreprise', 'settings', 'companies'],
              ]}
            />
          </section>
        )
      default:
        return <Home {...props} name={name} />
    }
  }
  return (
    <div className="akm mgr akc" data-theme={access.theme}>
      <button className="skip" onClick={() => main.current?.focus()}>
        Aller au contenu
      </button>
      <div className="akm-shell">
        <aside className="akm-rail">
          <button className="org" title={company} onClick={() => open('settings', 'companies')}>
            <span className="round">
              <Building2 size={17} />
            </span>
            <span className="grow">{company}</span>
          </button>
          <Navigation page={page} go={open} />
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
            <button className="mobile mobile-brand" onClick={() => open('home')}>
              <span className="brand">
                <svg viewBox="0 0 46 36" fill="currentColor" aria-hidden>
                  <path d="M1 34 23 1l22 33h-9L23 14 10 34Zm15-1 7-10 7 10h-5l-2-3-2 3z" />
                </svg>
                Akera
              </span>
              <small className="short-id" title={company} aria-label={company}>
                {company.length > 5 && company.includes(' ')
                  ? company
                      .trim()
                      .split(/\s+/)
                      .slice(0, 3)
                      .map((word) => word[0])
                      .join('')
                      .toUpperCase()
                  : company}
              </small>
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
              className="icon akm-bell"
              aria-label="Notifications"
              onClick={() => setPanel('notifications')}
            >
              <Bell size={17} />
              {notices.length > 0 && <span aria-hidden />}
            </button>
            <button className="icon" aria-label={maskLabel} onClick={toggleHidden}>
              {hidden ? <Eye size={17} /> : <EyeOff size={17} />}
            </button>
            <button className="icon" aria-label="Paramètres" onClick={() => open('settings')}>
              <Settings size={17} />
            </button>
            <AccountPopover
              roleLabel="Correspondant"
              expanded={profile}
              initialAppearance={panel === 'appearance'}
              onOpen={() => setPanel('profile')}
              onClose={close}
              onRequestLogout={() => setPanel('logout')}
              initials={initials}
              avatar={saved?.avatar}
              firstName={user.firstName}
              lastName={user.lastName}
              email={user.email}
              company={company}
              appearance={access}
              go={open}
              items={[
                ['profile', 'Mon profil'],
                ['profile', 'Notifications', 'notifications'],
                ['profile', 'Sécurité', 'security'],
                ['security', 'PIN de transaction'],
              ]}
            />
          </header>
          <main
            className={
              'akm-view' +
              (large ? ' wide' : ['new', 'rates', 'pin', 'settings'].includes(page) ? ' formpage' : '')
            }
            ref={main}
            tabIndex={-1}
          >
            {page !== 'new' && page !== 'home' && (
              <BackButton onClick={props.goBack} disabled={pending} />
            )}
            {props.notice && (
              <p role="status" className="notice">
                {props.notice}
              </p>
            )}
            {!['home', 'pin'].includes(page) && pin.data?.configured === false && (
              <div className="notice pair">
                <span>Un PIN est nécessaire pour confirmer vos opérations.</span>
                <button className="btn" onClick={() => open('security')}>
                  Créer mon PIN
                </button>
              </div>
            )}
            {content()}
          </main>
        </div>
      </div>
      {panel === 'logout' && <LogoutDialog onClose={close} />}
      {panel === 'pin' && (
        <TransactionPin companyId={state.companyId} userId={user.id} onClose={close} />
      )}
      {panel === 'search' && (
        <Dialog title="Rechercher dans Akera" onClose={close}>
          <SearchPanel {...props} go={open} field={searchField} />
        </Dialog>
      )}
      {panel === 'menu' && (
        <Dialog title={company} onClose={close}>
          <Navigation page={page} go={open} />
        </Dialog>
      )}
      {panel === 'notifications' && (
        <Dialog title="Notifications" onClose={close}>
          {!saved ? (
            <button type="button" className="btn" onClick={() => void access.refresh()}>
              Actualiser les notifications
            </button>
          ) : notices.length ? (
            <Links rows={notices} go={open} />
          ) : (
            <p>Aucun rappel en attente.</p>
          )}
          <button className="btn quiet" onClick={() => open('profile', 'notifications')}>
            Gérer les notifications
          </button>
        </Dialog>
      )}
      {children}
    </div>
  )
}
