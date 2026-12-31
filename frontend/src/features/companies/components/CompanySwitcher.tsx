import { useId } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'

import { useMe } from '../../auth/hooks.ts'
import { clearCompanyQueries } from '../hooks.ts'
import { useCompaniesStore } from '../store.ts'

export function CompanySwitcher({ hasDraft }: { hasDraft: () => boolean }) {
  const selectId = useId()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data } = useMe()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const setActiveCompanyId = useCompaniesStore(
    (state) => state.setActiveCompanyId,
  )
  const memberships = data?.memberships ?? []
  const activeMembership = memberships.find(
    (membership) => membership.companyId === activeCompanyId,
  )

  function handleCompanyChange(companyId: string) {
    if (!companyId || companyId === activeCompanyId) {
      return
    }

    const target = memberships.find(item => item.companyId === companyId)
    if (!target || !activeMembership) return

    const pending = queryClient.isMutating() > 0
    if (pending || hasDraft()) {
      const warning = pending
        ? 'Une opération déjà envoyée restera liée à ' + activeMembership.companyName +
          '. Vérifiez son résultat avant de réessayer.'
        : 'La saisie en cours pour ' + activeMembership.companyName + ' sera effacée.'
      if (!window.confirm(warning + ' Passer à ' + target.companyName + ' ?')) return
    }

    clearCompanyQueries(queryClient)
    setActiveCompanyId(companyId)
    navigate('/app')
  }

  if (memberships.length > 1) {
    return (
      <div className="w-full min-w-0">
        <label
          className="sr-only"
          htmlFor={selectId}
        >
          Entreprise
        </label>
        <select
          className="mt-1 w-full min-w-0 rounded border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 outline-none transition focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10 "
          id={selectId}
          onChange={(event) => handleCompanyChange(event.target.value)}
          value={activeCompanyId ?? ''}
        >
          {memberships.map((membership) => (
            <option key={membership.membershipId} value={membership.companyId}>
              {membership.companyName}
            </option>
          ))}
        </select>
        <Link
          className="mt-2 inline-flex text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-950 hover:decoration-slate-700"
          to="/app/companies/new"
        >
          Créer une entreprise
        </Link>
      </div>
    )
  }

  return (
    <div className="w-full min-w-0">
      <div className="sr-only">
        Entreprise
      </div>
      <div className="mt-1 truncate text-sm font-medium text-slate-900">
        {activeMembership?.companyName ?? 'Aucune entreprise sélectionnée'}
      </div>
      <Link
        className="mt-2 inline-flex text-xs font-medium text-slate-600 underline decoration-slate-300 underline-offset-2 hover:text-slate-950 hover:decoration-slate-700"
        to="/app/companies/new"
      >
        Créer une entreprise
      </Link>
    </div>
  )
}
