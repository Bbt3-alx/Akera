import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ArrowLeftRight,
  Banknote,
  Building2,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  HandCoins,
  House,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Users,
  UserRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useMe } from '../auth/hooks'
import { logout } from '../auth/api'
import { getStorageItem, setStorageItem } from '../../shared/lib/storage'
import Dialog, { BackButton } from './Dialog'
import type { ManagerProps } from './types'
import ManagerHome from './ManagerHome'
import ManagerTeam from './ManagerTeam'
import ManagerSettings from './ManagerSettings'
import './manager.css'

type MenuItem = [string, string, LucideIcon]
type Panel = 'menu' | 'profile' | 'search' | 'quick'
const activity: MenuItem[] = [
  ['home', 'Accueil', House],
  ['transactions', 'Transactions', ArrowLeftRight],
  ['payments', 'Paiements', HandCoins],
]
const treasury: MenuItem[] = [
  ['cash', 'Caisses', Wallet],
  ['exchange', 'Change partenaire', RefreshCw],
  ['orders', 'Ordre de retrait', Banknote],
  ['transit', 'Fonds en transit', Clock],
]
const account: MenuItem[] = [
  ['profile', 'Mon profil', UserRound],
  ['settings', 'Paramètres', Settings],
  ['security', 'PIN de transaction', KeyRound],
]
const quickActions = [activity[1], treasury[1], treasury[2], treasury[0]]
const titles = Object.fromEntries([
  ...activity,
  ...treasury,
  ...account,
  ...[
    ['team', 'Équipe'],
    ['pay', 'Payer'],
    ['advances', 'Avances'],
    ['incidents', 'Incidents'],
    ['reservations', 'Réservations'],
    ['results', 'Résultats'],
    ['audit', 'Contrôles'],
    ['rates', 'Taux et règles'],
  ],
])

function Navigation({ page, go }: Pick<ManagerProps, 'page' | 'go'>) {
  const renderItem = ([key, text, Icon]: MenuItem) => (
    <button
      className="side-link"
      key={key}
      onClick={() => go(key)}
      aria-current={page === key ? 'page' : undefined}
    >
      <Icon size={16} aria-hidden />
      {text}
    </button>
  )
  return (
    <nav aria-label="Navigation principale">
      <div className="nav-top">
        <button onClick={() => go('home')} aria-pressed={page !== 'team'}>
          <Activity size={16} />
          Activité
        </button>
        <button onClick={() => go('team')} aria-pressed={page === 'team'}>
          <Users size={16} />
          Équipe
        </button>
      </div>
      {activity.map(renderItem)}
      <hr />
      <p className="tiny">Trésorerie</p>
      {treasury.map(renderItem)}
    </nav>
  )
}

function TransferSearch({
  state,
  go,
  close,
}: Pick<ManagerProps, 'state' | 'go'> & { close: () => void }) {
  const [query, setQuery] = useState('')
  const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
  const term = fold(query)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => input.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  const matches = state.transfers.filter((t) =>
    [t.beneficiary, t.ref, t.externalRef, t.code, t.client].some(
      (value) => value && fold(value).includes(term),
    ),
  )
  return (
    <>
      <label>
        Nom ou référence
        <input
          type="search"
          autoComplete="off"
          ref={input}
          value={query}
          placeholder="Bénéficiaire ou référence d’origine"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              close()
            }
            if (event.key === 'Enter' && matches.length === 1) go('transactions', matches[0].id)
          }}
        />
      </label>
      <p className="note" role="status">
        {matches.length === 0
          ? 'Aucun transfert trouvé.'
          : matches.length > 12
            ? 'Les 12 premiers résultats sur ' + matches.length + '. Précisez la recherche.'
            : matches.length + ' résultat' + (matches.length > 1 ? 's' : '')}
      </p>
      <div>
        {matches.slice(0, 12).map((t) => (
          <button className="choice" key={t.id} onClick={() => go('transactions', t.id)}>
            <span className="grow">
              {t.beneficiary}
              <small>
                {t.ref}
                {t.externalRef && ' · ' + t.externalRef}
              </small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
    </>
  )
}

export default function ManagerShell(props: ManagerProps) {
  const { state, page, selected, children, go, hidden, toggleHidden } = props
  const { data } = useMe()
  const [panel, setPanel] = useState<Panel>()
  const [dark, setDark] = useState(() => getStorageItem('akera.manager.theme') !== 'light')
  const user = data?.user
  const company =
    data?.memberships.find((m) => m.companyId === state.companyId)?.companyName || state.companyName
  const firstName =
    user?.firstName || state.members.find((m) => m.role === 'manager')?.name.split(' ')[0] || ''
  const initials = ((firstName[0] ?? '') + (user?.lastName?.[0] ?? '')).toLocaleUpperCase('fr') || 'G'
  const workspace = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const home = ['home', 'cash', 'transit'].includes(page)
  const contentKey = home ? 'home' : page
  const open = (next: string, id?: string) => {
    setPanel(undefined)
    go(next, id)
  }
  const homeLabel = 'Accueil · ' + company
  const goHome = () => open('home')
  const toggleTheme = () => {
    setStorageItem('akera.manager.theme', dark ? 'light' : 'dark')
    setDark(!dark)
  }
  useEffect(() => {
    const previous = document.title
    document.title = (titles[page] ?? 'Gestion') + ' · ' + company + ' · Akera'
    return () => {
      document.title = previous
    }
  }, [company, page])
  useEffect(() => {
    if (workspace.current) workspace.current.scrollTop = 0
    if (!document.querySelector('dialog[open]')) main.current?.focus({ preventScroll: true })
  }, [contentKey])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (!document.querySelector('dialog[open]')) setPanel('search')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const close = () => setPanel(undefined)
  const theme = dark ? 'dark' : 'light'
  const maskLabel = hidden ? 'Afficher les soldes' : 'Masquer les soldes'
  const themeLabel = dark ? 'Mode clair' : 'Mode sombre'
  const profile = panel === 'profile'
  const section =
    page === 'team' ? (
      <ManagerTeam {...props} />
    ) : ['settings', 'rates', 'security', 'profile'].includes(page) ? (
      <ManagerSettings {...props} key={page + selected} theme={theme} toggleTheme={toggleTheme} />
    ) : (
      children
    )
  return (
    <div className="akm mgr" data-theme={theme}>
      <button className="skip" onClick={() => main.current?.focus()}>
        Aller au contenu
      </button>
      <div className="akm-shell">
        <aside className="akm-rail">
          <button className="org" title={homeLabel} aria-label={homeLabel} onClick={goHome}>
            <span className="round">
              <Building2 size={14} />
            </span>
            <span className="grow">{company}</span>
          </button>
          <Navigation page={page} go={open} />
        </aside>
        <div className="akm-workspace" ref={workspace}>
          <header className="akm-top">
            <button
              className="icon mobile"
              aria-label="Ouvrir la navigation"
              onClick={() => setPanel('menu')}
            >
              <Menu size={19} />
            </button>
            <button
              className="mobile mobile-brand"
              aria-label={'Akera · ' + homeLabel}
              onClick={goHome}
            >
              <span className="brand">
                <svg viewBox="0 0 46 36" fill="currentColor" aria-hidden="true">
                  <path d="M1 34 23 1l22 33h-9L23 14 10 34Zm15-1 7-10 7 10h-5l-2-3-2 3z" />
                </svg>
                Akera
              </span>
              <small className="short-id">{company}</small>
            </button>
            <button
              className="btn search"
              aria-label="Rechercher un transfert"
              aria-keyshortcuts="Control+K Meta+K"
              onClick={() => setPanel('search')}
            >
              <Search size={17} />
              <span className="desktop">
                Rechercher un transfert <kbd>Ctrl K</kbd>
              </span>
            </button>
            <span className="grow desktop" />
            <button className="icon" title={maskLabel} aria-label={maskLabel} onClick={toggleHidden}>
              {hidden ? <Eye size={17} /> : <EyeOff size={17} />}
            </button>
            <button className="icon" title={themeLabel} aria-label={themeLabel} onClick={toggleTheme}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <button
              className="round"
              aria-label={'Profil de ' + firstName + ' · Gestionnaire'}
              onClick={() => setPanel('profile')}
            >
              {initials}
            </button>
          </header>
          <main
            className={'akm-view' + (['transactions', 'payments'].includes(page) ? ' wide' : '')}
            ref={main}
            tabIndex={-1}
          >
            {!home && page !== 'pay' && <BackButton onClick={props.goBack} disabled={props.pending} />}
            {home && <ManagerHome {...props} firstName={firstName} quick={() => setPanel('quick')} />}
            {section}
          </main>
        </div>
      </div>
      {panel && (
        <Dialog
          wide
          onClose={close}
          title={
            profile
              ? 'Mon compte'
              : panel === 'menu'
                ? company
                : panel === 'search'
                  ? 'Rechercher un transfert'
                  : 'Raccourcis'
          }
        >
          {panel === 'search' ? (
            <TransferSearch state={state} go={open} close={close} />
          ) : panel === 'menu' ? (
            <Navigation page={page} go={open} />
          ) : (
            <div>
              {profile && (
                <>
                  <p>
                    {firstName} {user?.lastName}
                  </p>
                  <small>{user?.email} · Gestionnaire</small>
                  <hr />
                </>
              )}
              {(profile ? account : quickActions).map(([key, label, Icon]) => (
                <button className="choice" onClick={() => open(key)} key={key}>
                  <Icon size={17} />
                  <span className="grow">{label}</span>
                  <ChevronRight size={16} />
                </button>
              ))}
              {profile && (
                <>
                  <button className="choice" onClick={() => open('settings', 'companies')}>
                    <Building2 size={17} />
                    <span className="grow">
                      Mes entreprises<small>{company}</small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                  <hr />
                  <button className="choice" onClick={() => void logout()}>
                    <LogOut size={17} />
                    Se déconnecter
                  </button>
                </>
              )}
            </div>
          )}
        </Dialog>
      )}
    </div>
  )
}
