import { useEffect, useRef, useState } from 'react'
import {
  Activity,
  ChartNoAxesCombined,
  ArrowLeftRight,
  Banknote,
  Bell,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  HandCoins,
  House,
  Menu,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { useMe } from '../auth/hooks'
import { reminders, useManagerProfile } from './profileAccess'
import ManagerProfile from './ManagerProfile'
import { useCompanyLogo } from './companyLogoAccess'
import { CompanyMark } from './ProfileEditors'
import Dialog, { BackButton } from './Dialog'
import AccountPopover, { type AccountItem } from './AccountPopover'
import { TransactionPin } from './TransactionPin'
import LogoutDialog from './LogoutDialog'
import type { ManagerProps } from './types'
import ManagerHome from './ManagerHome'
import ManagerTeam from './ManagerTeam'
import ManagerSettings from './ManagerSettings'
import GlobalSearch from './GlobalSearch'
import { managerForSearch, canSearchRegister } from './managerSearch'
import './manager.css'

type MenuItem = [string, string, LucideIcon]
type Panel = 'menu' | 'profile' | 'appearance' | 'search' | 'quick' | 'notifications' | 'pin' | 'logout'
const activity: MenuItem[] = [
  ['home', 'Accueil', House],
  ['transactions', 'Transactions', ArrowLeftRight],
  ['payments', 'Paiements', HandCoins],
  ['mobileMoney', 'Mobile Money', Smartphone],
  ['reports', 'Rapports', ChartNoAxesCombined],
]
const treasury: MenuItem[] = [
  ['cash', 'Caisses', Wallet],
  ['exchange', 'Change partenaire', RefreshCw],
  ['orders', 'Ordre de retrait', Banknote],
  ['transit', 'Fonds en transit', Clock],
]
const account: AccountItem[] = [
  ['profile', 'Mon profil'],
  ['profile', 'Notifications', 'notifications'],
  ['profile', 'Sécurité', 'security'],
  ['security', 'PIN de transaction'],
]
const quickActions = [activity[1], treasury[1], treasury[2], treasury[0]]
const titles = Object.fromEntries([
  ...activity,
  ...treasury,
  ...account.filter(([, , section]) => !section),
  ...[
    ['settings', 'Paramètres'],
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

export default function ManagerShell(props: ManagerProps) {
  const { state, page, selected, children, go, hidden, toggleHidden } = props
  const { data, isError } = useMe()
  const searchUser = isError ? undefined : managerForSearch(data, state.companyId)
  const [panel, setPanel] = useState<Panel>()
  const user = data?.user
  const managerId = searchUser && canSearchRegister(state, state.companyId, searchUser) ? searchUser : undefined
  const personal = useManagerProfile(state.companyId, managerId)
  const logo = useCompanyLogo(state.companyId, managerId)
  const { profile: saved, theme } = personal
  const notices = saved ? reminders(state, saved.notifications) : []
  const count = notices.reduce((n, item) => n + item.count, 0)
  const company =
    data?.memberships.find((m) => m.companyId === state.companyId)?.companyName || state.companyName
  const firstName =
    user?.firstName || state.members.find((m) => m.role === 'manager')?.name.split(' ')[0] || ''
  const initials = ((firstName[0] ?? '') + (user?.lastName?.[0] ?? '')).toLocaleUpperCase('fr') || 'G'
  const workspace = useRef<HTMLDivElement>(null)
  const main = useRef<HTMLElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const home = ['home', 'cash', 'transit'].includes(page)
  const contentKey = home ? 'home' : page === 'profile' ? page + (selected ?? '') : page
  const profile = panel === 'profile' || panel === 'appearance'
  const open = (next: string, id?: string) => {
    if (next === 'appearance') {
      setPanel('appearance')
      return
    }
    if (next === 'security') {
      if (!props.pending) setPanel('pin')
      return
    }
    setPanel(undefined)
    go(next, id)
  }
  const homeLabel = 'Accueil · ' + company
  const goHome = () => open('home')
  useEffect(() => {
    const previous = document.title
    document.title = (titles[page] ?? 'Gestion') + ' · ' + company + ' · Akera'
    return () => {
      document.title = previous
    }
  }, [company, page])
  useEffect(() => {
    if (workspace.current) workspace.current.scrollTop = 0
    if (!document.querySelector('dialog[open]') && !document.activeElement?.closest('.personal-nav'))
      main.current?.focus({ preventScroll: true })
  }, [contentKey])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        if (props.pending || document.querySelector('dialog[open]')) return
        // A popover item is removed when the dialog opens. Restore to a persistent control.
        if (profile) searchButton.current?.focus({ preventScroll: true })
        setPanel('search')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [profile, props.pending])
  const close = () => setPanel(undefined)
  const maskLabel = hidden ? 'Afficher les soldes' : 'Masquer les soldes'
  const section =
    page === 'team' ? (
      <ManagerTeam key={selected} {...props} />
    ) : page === 'profile' && user ? (
      <ManagerProfile
        key={user.id}
        access={personal}
        user={user}
        go={open}
        selected={selected}
        initials={initials}
      />
    ) : ['settings', 'rates', 'security'].includes(page) ? (
      <ManagerSettings
        {...props}
        go={open}
        key={page + selected}
        theme={theme}
        logo={logo}
      />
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
              <CompanyMark logo={logo.data?.logo} />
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
              ref={searchButton}
              aria-haspopup="dialog"
              disabled={props.pending}
              aria-label="Rechercher dans Akera"
              aria-keyshortcuts="Control+K Meta+K"
              onClick={() => setPanel('search')}
            >
              <Search size={17} />
              <span className="desktop">
                Rechercher dans Akera <kbd>Ctrl K</kbd>
              </span>
            </button>
            <span className="grow desktop" />
            <button
              type="button"
              className="icon akm-bell"
              aria-haspopup="dialog"
              aria-label={count ? 'Notifications · ' + count + ' à consulter' : 'Notifications'}
              title="Notifications"
              onClick={() => setPanel('notifications')}
            >
              <Bell size={17} />
              {count > 0 && <span aria-hidden />}
            </button>
            <button className="icon" title={maskLabel} aria-label={maskLabel} onClick={toggleHidden}>
              {hidden ? <Eye size={17} /> : <EyeOff size={17} />}
            </button>
            <button
              className="icon"
              type="button"
              title="Paramètres"
              aria-label="Paramètres"
              onClick={() => open('settings')}
              disabled={props.pending}
            >
              <Settings size={17} aria-hidden />
            </button>
            <AccountPopover
              expanded={profile}
              initialAppearance={panel === 'appearance'}
              onOpen={() => setPanel('profile')}
              onClose={close}
              onRequestLogout={() => setPanel('logout')}
              initials={initials}
              avatar={saved?.avatar}
              firstName={firstName}
              lastName={user?.lastName}
              email={user?.email}
              company={company}
              items={account}
              appearance={personal}
              go={open}
            />
          </header>
          <main
            className={'akm-view' + (['transactions', 'payments'].includes(page) ? ' wide' : '')}
            ref={main}
            tabIndex={-1}
          >
            {!home && page !== 'pay' && <BackButton onClick={props.goBack} disabled={props.pending} />}
            {home && (
              <ManagerHome
                {...props}
                firstName={saved?.preferredName || firstName}
                quick={() => setPanel('quick')}
              />
            )}
            {section}
          </main>
        </div>
      </div>
      {panel === 'logout' ? (
        <LogoutDialog onClose={close} />
      ) : panel === 'pin' ? (
        <TransactionPin
          key={state.companyId + '/' + user?.id}
          companyId={state.companyId}
          userId={user?.id}
          onClose={close}
        />
      ) : panel && !profile && (
        <Dialog
          wide={panel !== 'notifications'}
          onClose={close}
          title={
            panel === 'menu'
              ? company
              : panel === 'search'
                ? 'Rechercher dans Akera'
                : panel === 'notifications'
                  ? 'Notifications'
                  : 'Raccourcis'
          }
        >
          {panel === 'notifications' ? (
            <div className="stack">
              <p className="note">{company}</p>
              {personal.loading ? (
                <p role="status">Chargement…</p>
              ) : !saved ? (
                <div>
                  <p role="alert">Notifications indisponibles.</p>
                  <button className="btn quiet" onClick={() => void personal.refresh()}>
                    Réessayer
                  </button>
                </div>
              ) : notices.length ? (
                <div>
                  {notices.map((item) => (
                    <button
                      type="button"
                      key={item.label + item.selected}
                      className="choice"
                      onClick={() => open(item.page, item.selected)}
                    >
                      <span className="grow">{item.label}</span>
                      <strong>{item.count}</strong>
                      <ChevronRight size={16} aria-hidden />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="note">
                  {Object.values(saved.notifications).some(Boolean)
                    ? 'Aucun rappel dans les catégories activées.'
                    : 'Tous vos rappels sont désactivés.'}
                </p>
              )}
              <button className="btn" onClick={() => open('profile', 'notifications')}>
                Gérer mes notifications
              </button>
            </div>
          ) : panel === 'search' ? (
            <GlobalSearch companyId={state.companyId} userId={searchUser} go={open} close={close} />
          ) : panel === 'menu' ? (
            <Navigation page={page} go={open} />
          ) : (
            <div>
              {quickActions.map(([key, label, Icon]) => (
                <button className="choice" onClick={() => open(key)} key={key}>
                  <Icon size={17} />
                  <span className="grow">{label}</span>
                  <ChevronRight size={16} />
                </button>
              ))}
            </div>
          )}
        </Dialog>
      )}
    </div>
  )
}
