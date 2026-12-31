import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, useNavigate, useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Building2, ChevronDown, ChevronRight, Clock3, Layers, LogOut,
  Mail, Menu, Moon, ShieldCheck, Sun, UserRound, Users,
} from 'lucide-react'
import { ProtectedRoute } from '../../shared/components/ProtectedRoute.tsx'
import { getStorageItem, setStorageItem } from '../../shared/lib/storage.ts'
import { useMe } from '../auth/hooks.ts'
import { logout } from '../auth/api.ts'
import { formatRole } from '../auth/formatRole.ts'
import { clearCompanyQueries } from '../companies/hooks.ts'
import { ACTIVE_COMPANY_STORAGE_KEY, storedCompanyId, useCompaniesStore } from '../companies/store.ts'
import { SettingsSurface } from './SettingsSurface.tsx'
import { CompanySettings } from './CompanySettings.tsx'
import { MyCompanies } from './MyCompanies.tsx'
import { Recovery } from './Recovery.tsx'
import './settings.css'

const sections = {
  company: ['Profil de l’entreprise', Building2],
  members: ['Membres', Users],
  invitations: ['Invitations', Mail],
  activity: ['Journal d’activité', Clock3],
  profile: ['Mon profil', UserRound],
  companies: ['Mes entreprises', Layers],
  recovery: ['Reprise d’entreprise', ShieldCheck],
  review: ['Examen des reprises', ShieldCheck],
} as const

type Section = keyof typeof sections
type CompanySection = 'company' | 'members' | 'invitations' | 'activity'
function isCompany(section: Section): section is CompanySection {
  return section === 'company' || section === 'members' || section === 'invitations' || section === 'activity'
}

export function SettingsPage() {
  const { section } = useParams()
  if (!section || !Object.hasOwn(sections, section)) return <Navigate to="/settings/profile" replace />
  const selected = section as Section
  return <ProtectedRoute requireCompany={isCompany(selected)}>
    <SettingsLayout section={selected} />
  </ProtectedRoute>
}

function SettingsLayout({ section }: { section: Section }) {
  const { data } = useMe()
  const companyId = useCompaniesStore(s => s.activeCompanyId)
  const active = data?.memberships.find(m => m.companyId === companyId && m.status === 'active')
  const manager = active?.role === 'manager'
  const navigate = useNavigate()
  const client = useQueryClient()
  const [dark, setDark] = useState(() => getStorageItem('akera.theme') === 'dark')
  const [menu, setMenu] = useState(false)
  const [title] = sections[section]

  useEffect(() => {
    const old = document.title
    document.title = title + ' · Paramètres · Akera'
    window.scrollTo(0, 0)
    return () => { document.title = old }
  }, [title])

  useEffect(() => {
    function changed(e: StorageEvent) {
      if (e.key !== ACTIVE_COMPANY_STORAGE_KEY && e.key !== null) return
      if (storedCompanyId() === companyId) return
      clearCompanyQueries(client)
      navigate('/select-company', { replace: true, state: { companyChanged: true } })
    }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [client, companyId, navigate])
  if (!data) return null
  if (isCompany(section) && !manager) return <Navigate to="/settings/companies" replace />

  const { firstName, lastName, email, id } = data.user
  const name = [firstName, lastName].filter(Boolean).join(' ') || email
  const initials = ((firstName?.[0] ?? '') + (lastName?.[0] ?? '') || email[0]).toUpperCase()
  const role = active && formatRole(active.role)
  const group = isCompany(section) ? 'Entreprise' : section === 'review' ? 'Administration' : 'Personnel'
  const themeLabel = dark ? 'Mode clair' : 'Mode sombre'
  const toggle = () => {
    setStorageItem('akera.theme', dark ? 'light' : 'dark')
    setDark(!dark)
  }
  const entry = (slug: Section) => {
    const [caption, Icon] = sections[slug]
    return <NavLink key={slug} to={'/settings/' + slug} className="ak-navlink"
      onClick={() => setMenu(false)}><Icon size={18} aria-hidden />{caption}</NavLink>
  }
  const navigation = <>
    <Link className="ak-firm" to="/settings/companies" onClick={() => setMenu(false)}>
      <Building2 size={18} aria-hidden />{active?.companyName ?? 'Mes entreprises'}<ChevronDown size={17} aria-hidden />
    </Link>
    <nav aria-label="Paramètres">
      {!menu && <p className="ak-nav-title">Paramètres</p>}
      {manager && <>
        <p className="ak-category">Entreprise</p>
        {entry('company')}{entry('members')}{entry('invitations')}{entry('activity')}
      </>}
      <p className="ak-category">Personnel</p>
      {entry('profile')}{entry('companies')}{entry('recovery')}
      <Link to={active ? '/app/dashboard' : '/welcome'} className="ak-navlink">
        <ArrowLeft size={17} aria-hidden />Retour à l’accueil
      </Link>
    </nav>
    <Link to="/settings/profile" onClick={() => setMenu(false)} className="ak-identity">
      <span className="ak-avatar">{initials}</span>
      <span><strong>{name}</strong><small>{role ?? 'Compte personnel'}</small></span>
    </Link>
  </>
  const profile = <>
    <div className="ak-title">
      <div className="ak-inline">
        <span className="ak-avatar ak-portrait" aria-hidden>{initials}</span><h1>{name}</h1>
      </div>
    </div>
    <dl>
      <div className="ak-kv"><dt><strong>Nom affiché</strong><small>Ce nom apparaît dans vos entreprises.</small></dt>
        <dd>{name}</dd></div>
      <div className="ak-kv"><dt><strong>Adresse e-mail</strong></dt>
        <dd>{email} <span className="ak-success">· Vérifiée</span></dd></div>
      <div className="ak-kv"><dt><strong>Entreprise sélectionnée</strong><small>Gérez vos accès ou quittez une entreprise.</small></dt>
        <dd>{active ? active.companyName + ' · ' + role : 'Aucune entreprise sélectionnée'}
          <div><Link className="ak-link" to="/settings/companies">Mes entreprises <ChevronRight size={17} /></Link></div></dd></div>
      <div className="ak-kv"><dt><strong>Apparence</strong></dt>
        <dd><button className="ak-link" onClick={toggle}>Passer au {themeLabel.toLowerCase()}</button></dd></div>
      <div className="ak-kv"><dt><strong>Session</strong></dt>
        <dd><button className="ak-link" onClick={() => void logout()}><LogOut size={17} />Se déconnecter</button></dd></div>
    </dl>
  </>
  return <div className="ak-settings" data-theme={dark ? 'dark' : 'light'}>
    <aside className="ak-rail">
      <Link className="ak-rail-brand" to={active ? '/app/dashboard' : '/welcome'}>
        <svg width="40" height="34" viewBox="0 0 40 34" aria-hidden>
          <path fill="currentColor" d="M1 31 20 2l19 29h-8L20 14 9 31zm13 0 6-9 6 9h-5l-1-2-1 2z" />
        </svg>Akera
      </Link>
      {navigation}
    </aside>
    <header className="ak-crumb">
      <button aria-label="Menu des paramètres" aria-expanded={menu} className="ak-icon ak-menu-toggle"
        onClick={() => setMenu(true)}><Menu size={21} /></button>
      <div className="ak-crumb-path">
        <span>Paramètres</span><span>/</span><span>{group}</span><span>/</span>
        <span className="ak-mobile">{active?.companyName ?? group}</span><strong>{title}</strong>
      </div>
      <button className="ak-icon" aria-label={themeLabel} onClick={toggle}>
        {dark ? <Sun size={20} /> : <Moon size={19} />}
      </button>
      <Link className="ak-avatar" aria-label="Mon profil" to="/settings/profile">{initials}</Link>
    </header>
    <main tabIndex={-1} key={[id, section, isCompany(section) ? companyId : null].join('.')}>
      {isCompany(section) && active ? <CompanySettings section={section} companyId={active.companyId} /> :
        section === 'companies' ? <MyCompanies userId={id} /> :
        section === 'recovery' || section === 'review' ? <Recovery userId={id} admin={section === 'review'} /> : profile}
    </main>
    {menu && <SettingsSurface panel title="Paramètres" onClose={() => setMenu(false)}>{navigation}</SettingsSurface>}
  </div>
}
