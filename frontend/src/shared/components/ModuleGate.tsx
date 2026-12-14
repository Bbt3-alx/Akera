import type { ReactNode } from 'react'

import { useMe } from '../../features/auth/hooks.ts'
import {
  getEnabledModulesForMembership,
  hasCompanyModule,
} from '../../features/companies/companyModules.ts'
import { useCompaniesStore } from '../../features/companies/store.ts'
import type { CompanyModule } from '../../features/companies/types.ts'
import { ModulePlaceholderPage } from './ModulePlaceholderPage.tsx'

type ModuleGateProps = {
  children: ReactNode
  moduleName: CompanyModule
}

export function ModuleGate({ children, moduleName }: ModuleGateProps) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const { data, isLoading } = useMe()
  const activeMembership = data?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const enabledModules = getEnabledModulesForMembership(activeMembership)

  if (isLoading) {
    return (
      <ModulePlaceholderPage
        description="Vérification des modules de l’entreprise."
        title="Chargement du module"
      />
    )
  }

  if (!activeCompanyId || !hasCompanyModule(enabledModules, moduleName)) {
    return (
      <ModulePlaceholderPage
        description="Ce module n’est pas activé pour cette entreprise."
        title="Module indisponible"
      />
    )
  }

  return children
}
