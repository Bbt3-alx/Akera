import { Check } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import {
  AuthHeader,
  PrimaryButton,
} from '../../../shared/components/AuthUI.tsx'
import { useMe } from '../../auth/hooks.ts'
import { getGoldAvailability } from '../companyModules.ts'
import { useCompaniesStore } from '../store.ts'
import { CompanyAuthPage } from './CompanyAuthPage.tsx'

export function OnboardingReadyPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const activeCompanyId = useCompaniesStore(state => state.activeCompanyId)
  const { data } = useMe()
  const membership = data?.memberships.find(
    item => item.companyId === activeCompanyId && item.status === 'active',
  )
  const availability = getGoldAvailability(membership)
  const message = (location.state as { message?: string } | null)?.message ??
    (membership ? 'Votre entreprise est enregistrée.' : 'Sélectionnez une entreprise pour continuer.')

  return (
    <CompanyAuthPage>
      <AuthHeader
        icon={Check}
        title={membership && !availability ? 'Votre espace Akera est prêt.' : 'Votre espace Akera'}
        subtitle={[message, availability].filter(Boolean).join(' ')}
      />
      <PrimaryButton className="w-full" onClick={() => navigate(membership ? '/app' : '/select-company')}>
        {!membership ? 'Choisir une entreprise' : availability ? 'Ouvrir mon espace' : 'Accéder au tableau de bord'}
      </PrimaryButton>
      <p className="auth-footer">
        <Link className="auth-secondary-link" to="/docs">
          Consulter la documentation
        </Link>
      </p>
    </CompanyAuthPage>
  )
}
