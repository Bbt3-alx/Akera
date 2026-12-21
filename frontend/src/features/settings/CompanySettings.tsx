import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, Plus, X } from 'lucide-react'
import { useMe } from '../auth/hooks.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { CompanyMembers } from './CompanyMembers.tsx'
import { CompanyActivity, CompanyIdentity } from './CompanyRecords.tsx'
import { CompanyInvites, InviteForm } from './CompanyInvites.tsx'
import type { CompanyScope } from './companySettingsApi.ts'
import './companySettings.css'

type Props = {
  section: 'members' | 'invitations' | 'company' | 'activity'
  companyId: string
}

export function CompanySettings({ companyId, section }: Props) {
  const active = useCompaniesStore(state => state.activeCompanyId)
  const profile = useMe()
  const manager = profile.data?.memberships.find(item => item.companyId === companyId &&
    item.status === 'active' && item.role === 'manager')
  if (!manager || !profile.data || profile.error || companyId !== active) {
    return <p role="status">L’accès aux paramètres de cette entreprise doit être vérifié.</p>
  }
  const scope = {
    companyId, companyName: manager.companyName, membershipId: manager.membershipId, userId: profile.data.user.id,
  }
  const key = [scope.userId, scope.companyId, scope.membershipId, section].join('/')
  if (section === 'company') return <CompanyIdentity key={key} scope={scope} manager={manager} />
  if (section === 'activity') return <CompanyActivity key={key} scope={scope} />
  return <Team key={key} section={section} scope={scope} />
}

function Team({ scope, section }: { scope: CompanyScope; section: 'members' | 'invitations' }) {
  const [invite, setInvite] = useState(false)
  const [notice, setNotice] = useState('')
  const [denied, setDenied] = useState(false)
  const members = section === 'members'
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 15000)
    return () => window.clearTimeout(timer)
  }, [notice])

  return (
    <>
      <div className="ak-title ak-team-heading">
        <h1 tabIndex={-1}>{members ? 'Membres' : 'Invitations'}</h1>
        {!denied && <button type="button" className="ak-btn primary" onClick={() => { setNotice(''); setInvite(true) }}>
          <Plus aria-hidden="true" size={19} />Inviter un membre
        </button>}
      </div>
      {members
        ? <CompanyMembers scope={scope} notify={setNotice} onDenied={setDenied} />
        : <CompanyInvites scope={scope} notify={setNotice} onDenied={setDenied} />}
      {invite && !denied && <InviteForm scope={scope} onClose={() => setInvite(false)}
        onSuccess={message => { setInvite(false); setNotice(message) }} />}
      {notice && !denied && <div className="ak-team-notice">
        <CheckCircle2 aria-hidden="true" size={19} />
        <div><p role="status">{notice}</p>
          {members && notice.startsWith('Invitation créée') &&
            <Link className="ak-link" to="/settings/invitations">Voir les invitations</Link>}
        </div>
        <button type="button" aria-label="Masquer la confirmation" onClick={() => setNotice('')}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>}
    </>
  )
}
