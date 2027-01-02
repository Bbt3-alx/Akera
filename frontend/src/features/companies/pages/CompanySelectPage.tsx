import { formatRole } from '../../auth/formatRole.ts'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'

import { AUTH_ME_QUERY_KEY, useMe } from '../../auth/hooks.ts'
import { logout } from '../../auth/api.ts'
import { useAuthStore } from '../../auth/store.ts'
import {
  useAcceptInvitation,
  useMyInvitations,
  useRejectInvitation,
} from '../../invitations/hooks.ts'
import type {
  CompanyInvitation,
  InvitationCompany,
} from '../../invitations/types.ts'
import { AppApiError } from '../../../shared/api/types.ts'
import { storedCompanyId, useCompaniesStore } from '../store.ts'
import { AccessList } from '../../collaborator/Access'
import { useLocalSpaces } from '../../collaborator/accessData'

export function CompanySelectPage() {
  const navigate = useNavigate()
  const { state } = useLocation()
  const companyChanged = state?.companyChanged === true
  const accessLost = state?.accessLost === true
  const lossNotice = accessLost && (
    <p role="alert" className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-950">
      Vous n’avez plus accès à cette entreprise. Vérifiez le résultat des opérations déjà envoyées
      avant toute nouvelle tentative.
    </p>
  )
  const queryClient = useQueryClient()
  const accessToken = useAuthStore((state) => state.accessToken)
  const setActiveCompanyId = useCompaniesStore(
    (state) => state.setActiveCompanyId,
  )
  const meQuery = useMe()
  const spaces = useLocalSpaces(accessLost ? undefined : meQuery.data?.user.id)
  const singleDirectSpace = spaces.isSuccess && spaces.data.length === 0
  const myInvitationsQuery = useMyInvitations()
  const acceptInvitationMutation = useAcceptInvitation()
  const rejectInvitationMutation = useRejectInvitation()
  const memberships = meQuery.data?.memberships
  const pendingInvitations = (myInvitationsQuery.data ?? []).filter(
    (invitation) => invitation.status === 'pending',
  )
  const hasPendingInvitations = pendingInvitations.length > 0
  const onlyCompanyId =
    memberships?.length === 1 ? memberships[0]?.companyId : null
  const invitationActionError = getErrorMessage(
    acceptInvitationMutation.error ?? rejectInvitationMutation.error,
  )
  const invitationListError = getErrorMessage(myInvitationsQuery.error)

  // Clear only after the redirect commits. Otherwise an intermediate
  // no-selection redirect could auto-open the remaining company.
  useEffect(() => {
    if (!accessLost) return
    const { activeCompanyId, clearActiveCompanyId } = useCompaniesStore.getState()
    if (!activeCompanyId || memberships?.some(m => m.companyId === activeCompanyId && m.status === 'active')) return
    if (storedCompanyId() === activeCompanyId) clearActiveCompanyId()
    else useCompaniesStore.setState({ activeCompanyId: null })
  }, [accessLost, memberships])

  useEffect(() => {
    if (
      !accessLost && !companyChanged && singleDirectSpace && onlyCompanyId &&
      !myInvitationsQuery.isLoading &&
      !hasPendingInvitations
    ) {
      setActiveCompanyId(onlyCompanyId)
      navigate('/app', { replace: true })
    }
  }, [
    accessLost,
    companyChanged,
    hasPendingInvitations,
    myInvitationsQuery.isLoading,
    navigate,
    onlyCompanyId,
    singleDirectSpace,
    setActiveCompanyId,
  ])

  async function handleAcceptInvitation(invitation: CompanyInvitation) {
    try {
      const response = await acceptInvitationMutation.mutateAsync(invitation.id)
      const companyId = getCompanyId(
        response.membership?.company ?? response.invitation.company,
      )

      await queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY })

      if (companyId) {
        setActiveCompanyId(companyId)
        navigate('/app', { replace: true })
      }
    } catch {
      return
    }
  }

  async function handleRejectInvitation(invitation: CompanyInvitation) {
    try {
      await rejectInvitationMutation.mutateAsync(invitation.id)
    } catch {
      return
    }
  }

  if (!accessToken) {
    return <Navigate to="/login" replace />
  }

  if (meQuery.isLoading) {
    return <CompanySelectShell>Chargement…</CompanySelectShell>
  }

  if (meQuery.isError) {
    return (
      <CompanySelectShell>
        Impossible de charger vos accès. Veuillez réessayer.
      </CompanySelectShell>
    )
  }

  if (!memberships || memberships.length === 0) {
    return (
      <CompanySelectShell>
        <div className="w-full">
          {lossNotice}
          <Link className="mb-4 inline-block text-sm font-medium text-indigo-800 underline" to="/settings/companies">Mes entreprises</Link>
          <h1 className="text-2xl font-semibold">
            {hasPendingInvitations
              ? 'Invitations en attente'
              : spaces.data?.length ? 'Mes espaces' : 'Accès aux espaces'}
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            {hasPendingInvitations
              ? 'Acceptez une invitation ci-dessous ou créez votre propre espace.'
              : 'Choisissez un établissement, utilisez un code ou créez votre entreprise.'}
          </p>

          <AccessList spaces={spaces} />
          <InvitationList
            acceptingInvitationId={
              acceptInvitationMutation.isPending
                ? acceptInvitationMutation.variables
                : null
            }
            actionError={invitationActionError}
            invitations={pendingInvitations}
            isLoading={myInvitationsQuery.isLoading}
            listError={invitationListError}
            onAccept={(invitation) => void handleAcceptInvitation(invitation)}
            onReject={(invitation) => void handleRejectInvitation(invitation)}
            rejectingInvitationId={
              rejectInvitationMutation.isPending
                ? rejectInvitationMutation.variables
                : null
            }
          />

          <div className="mt-6 flex flex-col gap-3 sm:flex-row">
            <button
              className="rounded bg-slate-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800"
              onClick={() => navigate('/create-company')}
              type="button"
            >
              Créer une entreprise
            </button>
            <button
              className="rounded border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
              onClick={() => void logout()}
              type="button"
            >
              Se déconnecter
            </button>
          </div>
        </div>
      </CompanySelectShell>
    )
  }

  if (!accessLost && !companyChanged && singleDirectSpace && memberships.length === 1 && !hasPendingInvitations) {
    return <CompanySelectShell>Redirection…</CompanySelectShell>
  }

  return (
    <CompanySelectShell>
      <div className="w-full">
        {lossNotice}
        <Link className="mb-4 inline-block text-sm font-medium text-indigo-800 underline" to="/settings/companies">Mes entreprises</Link>
        {companyChanged && (
          <p role="alert" className="mb-4 rounded bg-amber-50 p-3 text-sm text-amber-900">
            L’entreprise a changé dans un autre onglet. Sélectionnez votre entreprise
            et vérifiez les opérations déjà envoyées avant de valider à nouveau.
          </p>
        )}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h1 className="text-3xl font-bold">Sélecteur d’entreprise</h1>
          <Link
            className="inline-flex h-10 items-center justify-center rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800"
            to="/create-company"
          >
            Créer une entreprise
          </Link>
        </div>

        <AccessList spaces={spaces} />
        <InvitationList
          acceptingInvitationId={
            acceptInvitationMutation.isPending
              ? acceptInvitationMutation.variables
              : null
          }
          actionError={invitationActionError}
          invitations={pendingInvitations}
          isLoading={myInvitationsQuery.isLoading}
          listError={invitationListError}
          onAccept={(invitation) => void handleAcceptInvitation(invitation)}
          onReject={(invitation) => void handleRejectInvitation(invitation)}
          rejectingInvitationId={
            rejectInvitationMutation.isPending
              ? rejectInvitationMutation.variables
              : null
          }
        />

        <div className="mt-6 space-y-3">
          {memberships.map((membership) => (
            <button
              className="w-full rounded border border-slate-200 bg-white p-4 text-left transition hover:border-slate-400 hover:bg-slate-50"
              key={membership.membershipId}
              onClick={() => {
                setActiveCompanyId(membership.companyId)
                navigate('/app')
              }}
              type="button"
            >
              <div className="font-medium text-slate-950">
                {membership.companyName}
              </div>
              <div className="mt-2 flex flex-wrap gap-2 text-sm text-slate-600">
                <span>{formatRole(membership.role)}</span>
                <span aria-hidden="true">-</span>
                <span>{formatStatus(membership.status)}</span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </CompanySelectShell>
  )
}

type InvitationListProps = {
  acceptingInvitationId?: string | null
  actionError: string | null
  invitations: CompanyInvitation[]
  isLoading: boolean
  listError: string | null
  onAccept: (invitation: CompanyInvitation) => void
  onReject: (invitation: CompanyInvitation) => void
  rejectingInvitationId?: string | null
}

function InvitationList({
  acceptingInvitationId,
  actionError,
  invitations,
  isLoading,
  listError,
  onAccept,
  onReject,
  rejectingInvitationId,
}: InvitationListProps) {
  if (isLoading) {
    return (
      <p className="mt-4 rounded border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
        Chargement des invitations…
      </p>
    )
  }

  return (
    <div className="mt-5 space-y-3">
      {listError ? (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {listError}
        </p>
      ) : null}

      {actionError ? (
        <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {actionError}
        </p>
      ) : null}

      {invitations.map((invitation) => {
        const isAccepting = acceptingInvitationId === invitation.id
        const isRejecting = rejectingInvitationId === invitation.id
        const isMutating = Boolean(acceptingInvitationId || rejectingInvitationId)

        return (
          <article
            className="rounded border border-slate-200 bg-white p-4 shadow-sm"
            key={invitation.id}
          >
            <div>
              <h2 className="font-medium text-slate-950">
                {getCompanyName(invitation.company)}
              </h2>
              <dl className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
                <InvitationDetail label="Rôle" value={formatRole(invitation.role)} />
                {invitation.currency ? (
                  <InvitationDetail
                    label="Devise"
                    value={invitation.currency}
                  />
                ) : null}
                {invitation.role === 'partner' ? (
                  <InvitationDetail
                    label="Solde initial"
                    value={formatAmount(
                      invitation.startingBalance ?? 0,
                      invitation.currency,
                    )}
                  />
                ) : null}
                <InvitationDetail
                  label="Expiration"
                  value={formatDate(invitation.expiresAt)}
                />
              </dl>
            </div>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row">
              <button
                className="rounded bg-slate-950 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isMutating}
                onClick={() => onAccept(invitation)}
                type="button"
              >
                {isAccepting ? 'Acceptation…' : 'Accepter'}
              </button>
              <button
                className="rounded border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                disabled={isMutating}
                onClick={() => onReject(invitation)}
                type="button"
              >
                {isRejecting ? 'Refus…' : 'Refuser'}
              </button>
            </div>
          </article>
        )
      })}
    </div>
  )
}

type InvitationDetailProps = {
  label: string
  value: string
}

function InvitationDetail({ label, value }: InvitationDetailProps) {
  return (
    <div>
      <dt className="font-medium text-slate-500">{label}</dt>
      <dd className="mt-1 text-slate-900">{value}</dd>
    </div>
  )
}

type CompanySelectShellProps = {
  children: ReactNode
}

function CompanySelectShell({ children }: CompanySelectShellProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-950">
      <section className="w-full max-w-3xl border border-slate-300 bg-white p-8 shadow-sm sm:p-10">
        {children}
      </section>
    </main>
  )
}

function getCompanyId(company?: InvitationCompany | null): string | null {
  if (!company) {
    return null
  }

  return typeof company === 'string' ? company : company.id
}

function getCompanyName(company: InvitationCompany): string {
  return typeof company === 'string' ? 'Invitation d’entreprise' : company.name
}

function formatAmount(amount: number, currency?: string) {
  const formattedAmount = new Intl.NumberFormat(undefined, {
    maximumFractionDigits: 2,
  }).format(amount)

  return currency ? `${formattedAmount} ${currency}` : formattedAmount
}

function formatDate(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function formatStatus(value: string) {
  return (
    {
      active: 'Actif',
      invited: 'Invité',
      suspended: 'Suspendu',
    }[value] ?? value
  )
}

function getErrorMessage(error: unknown): string | null {
  if (!error) {
    return null
  }

  if (error instanceof AppApiError || error instanceof Error) {
    return error.message
  }

  return 'Veuillez réessayer.'
}
