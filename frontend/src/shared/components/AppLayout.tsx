import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight, Building2, Circle, History, Landmark, LayoutDashboard, LogOut,
  Mail, Menu, Moon, RefreshCw, Scale, ScrollText, Send, ShieldCheck, Sun, Users,
  Settings, Wallet, X, type LucideIcon,
} from 'lucide-react'
import { formatRole } from '../../features/auth/formatRole.ts'
import { getStorageItem, setStorageItem } from '../lib/storage.ts'
import './workspace.css'
import { useQueryClient } from '@tanstack/react-query'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'

import { useMe } from '../../features/auth/hooks.ts'
import { useSessionDraft } from '../../features/transactions/sessionDraft.ts'
import { logout } from '../../features/auth/api.ts'
import { getEnabledModulesForMembership } from '../../features/companies/companyModules.ts'
import { clearCompanyQueries } from '../../features/companies/hooks.ts'
import { CompanySwitcher } from '../../features/companies/components/CompanySwitcher.tsx'
import { ACTIVE_COMPANY_STORAGE_KEY, storedCompanyId, useCompaniesStore } from '../../features/companies/store.ts'
import { useMyInvitations } from '../../features/invitations/hooks.ts'
import {
  buildNavigationSections,
} from '../navigation/moduleNavigation.ts'

const CorrespondentWorkspace = lazy(() => import('../../features/manager/Workspace'))
const Counter = lazy(() => import('../../features/correspondent/Workspace'))

export function AppLayout() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data } = useMe()
  const myInvitationsQuery = useMyInvitations()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const user = data?.user
  const userDisplayName =
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
    user?.email ||
    'Utilisateur'
  const activeMembership = data?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const sessionDraft = useSessionDraft(user?.id, activeMembership)
  const canManageCompanySettings = activeMembership?.role === 'manager'
  const pendingInvitationCount =
    myInvitationsQuery.data?.filter(
      (invitation) => invitation.status === 'pending',
    ).length ?? 0
  const navigationSections = buildNavigationSections({
    enabledModules: getEnabledModulesForMembership(activeMembership),
    isManager: canManageCompanySettings,
    pendingInvitationCount,
    transferWorkflows:
      activeMembership?.company?.transferWorkflows ??
      activeMembership?.companyTransferWorkflows,
  })

  const menu = useRef<HTMLDialogElement>(null)
  const [dark, setDark] = useState(() => getStorageItem('akera.theme') === 'dark')
  const location = useLocation()
  const draft = useRef<HTMLFormElement | null>(null)
  useEffect(() => {
    menu.current?.close()
    draft.current = null
  }, [location.key, activeCompanyId])

  useEffect(() => {
    function checkCompany(event?: StorageEvent) {
      if (event?.key && event.key !== ACTIVE_COMPANY_STORAGE_KEY) return
      if (storedCompanyId() === activeCompanyId) return
      clearCompanyQueries(queryClient)
      navigate('/select-company', { replace: true, state: { companyChanged: true } })
    }
    checkCompany()
    window.addEventListener('storage', checkCompany)
    return () => window.removeEventListener('storage', checkCompany)
  }, [activeCompanyId, navigate, queryClient])

  const company = activeMembership?.company
  const workflows = company?.transferWorkflows ?? activeMembership?.companyTransferWorkflows
  const collection = activeCompanyId &&
    (company?.businessType ?? activeMembership?.companyBusinessType) === 'transfer' &&
    workflows?.length === 1 && workflows[0] === 'correspondent_collection' &&
    getEnabledModulesForMembership(activeMembership).includes('correspondent_collections')
  const scoped = collection && canManageCompanySettings
  if (collection && activeCompanyId && user && activeMembership?.role === 'partner' &&
    company?.correspondentWorkspace && company.id === activeCompanyId &&
    company.enabledModules?.includes('correspondent_collections') && location.pathname !== '/app/companies/new')
    return <Suspense fallback={<p role="status">Ouverture de l’établissement…</p>}>
      <Counter key={[user.id, activeCompanyId, activeMembership.membershipId].join('/')}
        companyId={activeCompanyId} user={user} />
    </Suspense>
  const openManager = scoped && location.pathname !== '/app/companies/new' &&
    (company?.correspondentWorkspace || new URLSearchParams(location.search).get('espace') === 'correspondants')
  if (openManager) return <Suspense fallback={<p role="status">Ouverture du registre…</p>}>
    <CorrespondentWorkspace key={activeCompanyId} companyId={activeCompanyId} />
  </Suspense>

  const sidebar = (
    <>
      <div className="ak-company">
        <Building2 size={20} />
        <CompanySwitcher hasDraft={() => Boolean(draft.current?.isConnected)} />
      </div>
      <nav aria-label="Navigation principale">
        {scoped && !company?.correspondentWorkspace && (
          <NavLink to="/app/dashboard?espace=correspondants">
            <Landmark size={17} />Ouvrir le registre Correspondants
          </NavLink>
        )}
        {navigationSections.map(({ label, items }) => (
          <section key={label}>
            <h2>{label}</h2>
            {items.map(({ to, label: title, count }) => {
              const Icon = icons[to] ?? Circle
              return (
                <NavLink key={to} to={to} onClick={() => menu.current?.close()}>
                  <Icon size={17} />{title}
                  {count ? <span className="ak-count">{count}</span> : null}
                </NavLink>
              )
            })}
          </section>
        ))}
      </nav>
      <div className="ak-account">
        <NavLink className="ak-profile-entry" title={user?.email} to="/settings/profile">{userDisplayName}</NavLink>
        <small>{activeMembership && formatRole(activeMembership.role)}</small>
        <button onClick={() => void logout()}><LogOut size={16} />Se déconnecter</button>
      </div>
    </>
  )

  return (
    <div className="ak-app" data-theme={dark ? 'dark' : 'light'}>
      <a className="sr-only focus:not-sr-only" href="#workspace">Aller au contenu</a>
      <header className="ak-bar">
        <button aria-label="Ouvrir le menu" className="ak-menu" onClick={() => menu.current?.showModal()}>
          <Menu size={20} />
        </button>
        <div className="ak-brand">
          <svg width="31" height="32" viewBox="0 0 32 32" aria-hidden="true">
            <path fill="currentColor" d="M1 28 13 4h7L8 28zm11 0 5-10h8l5 10h-8l-2-4-2 4zM18 15l4-8 4 8z"/>
          </svg><span>Akera</span>
        </div>
        {activeMembership && (
          <div className="ak-context" aria-label="Entreprise active">
            <strong title={activeMembership.companyName}>{activeMembership.companyName}</strong>
            <span>{formatRole(activeMembership.role)}</span>
          </div>
        )}
        <NavLink className="ak-settings-entry" to="/settings/profile" aria-label="Paramètres" title="Paramètres">
          <Settings size={18} aria-hidden />
        </NavLink>
        <button className="ak-theme" aria-label={dark ? 'Mode clair' : 'Mode sombre'}
          onClick={() => {
            setStorageItem('akera.theme', dark ? 'light' : 'dark')
            setDark(!dark)
          }}>
          {dark ? <Sun size={17}/> : <Moon size={17}/>}
          <span>{dark ? 'Mode clair' : 'Mode sombre'}</span>
        </button>
      </header>
      <aside className="ak-sidebar">{sidebar}</aside>
      <dialog ref={menu} className="ak-sidebar ak-drawer" aria-label="Menu"
        onClick={(event) => {
          if (event.target === event.currentTarget && event.clientX > event.currentTarget.offsetWidth) menu.current?.close()
        }}>
        <button className="ak-close" onClick={() => menu.current?.close()}><X size={19}/>Fermer</button>
        {sidebar}
      </dialog>
      <div className="ak-body">
        <main
          key={activeCompanyId}
          id="workspace"
          tabIndex={-1}
          onChangeCapture={event => {
            const form = (event.target as HTMLElement).closest('form')
            if (form) draft.current = form
          }}
          onResetCapture={() => { draft.current = null }}
        >
          {sessionDraft && location.pathname !== '/app/transactions/new' &&
            getEnabledModulesForMembership(activeMembership).includes('transfers') && (
              <p className="mb-4 text-sm" role="status">
                Une saisie non envoyée pour {activeMembership?.companyName} a été interrompue.{' '}
                <NavLink className="font-semibold underline" to="/app/transactions/new">Retrouver mon brouillon</NavLink>
              </p>
            )}
          <Outlet />
        </main>
      </div>
    </div>
  )
}

const icons: Record<string, LucideIcon> = {
  '/app/dashboard': LayoutDashboard,
  '/app/transactions': ArrowLeftRight,
  '/app/correspondent-collections': Landmark,
  '/app/remote-agent-payout': Users,
  '/app/operations': History,
  '/app/company/cash': Wallet,
  '/app/company/exchange-rate': RefreshCw,
  '/app/invitations': Mail,
  '/app/company/invitations': Send,
  '/app/reconciliation': Scale,
  '/app/audit-timeline': ScrollText,
  '/app/security/transaction-pin': ShieldCheck,
}
