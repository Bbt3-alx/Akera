import { formatRole } from '../../auth/formatRole.ts'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId, useState, type ReactNode } from 'react'
import {
  useForm,
  useWatch,
  type UseFormRegisterReturn,
} from 'react-hook-form'
import { z } from 'zod'

import { AppApiError } from '../../../shared/api/types.ts'
import { ReadFailure } from '../../../shared/components/ReadFailure.tsx'
import { partnerName } from '../../../shared/financial/partnerIdentity.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import {
  useCompanyInvitations,
  useCreateInvitation,
  useRevokeInvitation,
} from '../hooks.ts'
import type {
  CompanyInvitation,
  CreateInvitationPayload,
  InvitationCurrency,
} from '../types.ts'

const CURRENCIES = ['FCFA', 'GNF'] as const
const INVITATION_ROLES = ['partner', 'employee'] as const

const employeeInvitationSchema = z.object({
  email: z.string().trim().email('Saisissez une adresse e-mail valide.'),
  role: z.literal('employee'),
  currency: z.enum(CURRENCIES).optional(),
  startingBalance: z
    .number({ error: 'Saisissez un solde initial valide.' })
    .min(0, 'Le solde initial doit être positif ou nul.')
    .optional(),
})

const partnerInvitationSchema = z.object({
  email: z.string().trim().email('Saisissez une adresse e-mail valide.'),
  role: z.literal('partner'),
  currency: z.enum(CURRENCIES, {
    error: 'Sélectionnez une devise pour inviter un partenaire.',
  }),
  startingBalance: z
    .number({ error: 'Saisissez un solde initial valide.' })
    .min(0, 'Le solde initial doit être positif ou nul.')
    .optional(),
})

const createInvitationSchema = z.discriminatedUnion('role', [
  partnerInvitationSchema,
  employeeInvitationSchema,
])

type CreateInvitationFormValues = z.infer<typeof createInvitationSchema>

const DEFAULT_FORM_VALUES: CreateInvitationFormValues = {
  email: '',
  role: 'employee',
  currency: 'FCFA',
  startingBalance: 0,
}

export function CompanyInvitationsPage() {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const meQuery = useMe()
  const activeMembership = meQuery.data?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const isManager = activeMembership?.role === 'manager'
  const invitationsQuery = useCompanyInvitations(
    undefined, isManager && !meQuery.isError, activeMembership?.membershipId,
  )
  const createInvitationMutation = useCreateInvitation()
  const revokeInvitationMutation = useRevokeInvitation()
  const {
    control,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
  } = useForm<CreateInvitationFormValues>({
    resolver: zodResolver(createInvitationSchema),
    defaultValues: DEFAULT_FORM_VALUES,
  })
  const selectedRole = useWatch({ control, name: 'role' })
  const isCheckingAccess = Boolean(activeCompanyId) && meQuery.isLoading
  const invitations = (invitationsQuery.data ?? []).filter(({ company }) =>
    (typeof company === 'string' ? company : company?.id) === activeCompanyId,
  )
  // Keep the server's pending status for revocation. The inbox excludes
  // expired records even if the invitation has not been closed yet.
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let next = Infinity
    for (const invitation of invitationsQuery.data ?? []) {
      if (invitation.status !== 'pending') continue
      const expiry = Date.parse(invitation.expiresAt)
      if (expiry > now && expiry < next) next = expiry
    }
    if (!Number.isFinite(next)) return
    const delay = Math.min(2_147_483_647, Math.max(0, next - Date.now()))
    const timer = window.setTimeout(() => setNow(Date.now()), delay)
    return () => window.clearTimeout(timer)
  }, [invitationsQuery.data, now])
  const createError = getErrorMessage(createInvitationMutation.error)
  const revokeError = getErrorMessage(revokeInvitationMutation.error)
  const isCreating = isSubmitting || createInvitationMutation.isPending

  const onSubmit = handleSubmit(async (values) => {
    if (revokeInvitationMutation.isPending) return
    revokeInvitationMutation.reset()
    try {
      await createInvitationMutation.mutateAsync(
        toCreateInvitationPayload(values),
      )
      reset(DEFAULT_FORM_VALUES)
    } catch {
      return
    }
  })

  async function handleRevokeInvitation(invitation: CompanyInvitation) {
    if (isCreating) return
    createInvitationMutation.reset()
    try {
      await revokeInvitationMutation.mutateAsync(invitation.id)
    } catch {
      return
    }
  }

  if (isCheckingAccess) {
    return (
      <StateMessage title="Vérification des accès">
        Vérification de vos droits dans l’entreprise.
      </StateMessage>
    )
  }

  if (meQuery.isError) {
    return (
      <StateMessage title="Impossible de vérifier vos droits">
        {getErrorMessage(meQuery.error) ?? 'Actualisez la page et réessayez.'}
      </StateMessage>
    )
  }

  if (!activeCompanyId) {
    return (
      <StateMessage title="Aucune entreprise sélectionnée">
        Sélectionnez une entreprise pour gérer les invitations.
      </StateMessage>
    )
  }

  if (!isManager) {
    return (
      <StateMessage title="Seuls les gestionnaires peuvent gérer les invitations.">
        Votre rôle ne permet pas d’envoyer ou de révoquer une invitation.
      </StateMessage>
    )
  }

  const readFailure = invitationsQuery.isError && (
    <ReadFailure
      label="Invitations indisponibles"
      error={invitationsQuery.error}
      busy={invitationsQuery.isFetching}
      retry={() => invitationsQuery.refetch()}
      fallback={invitationReadError(invitationsQuery.error)}
    />
  )
  if (invitationsQuery.error instanceof AppApiError && [401, 403].includes(invitationsQuery.error.statusCode)) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-semibold text-slate-950">Invitations de l’entreprise</h1>
        {readFailure}
      </section>
    )
  }

  return (
    <section className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-950">
          Invitations de l’entreprise
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600">
          Invitez des partenaires et des employés à rejoindre votre entreprise.
        </p>
      </div>

      <form
        className="rounded border border-slate-200 bg-white p-4 shadow-sm"
        onSubmit={onSubmit}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <FormField
            error={errors.email?.message}
            label="Adresse e-mail"
            registration={register('email')}
            type="email"
          />

          <div>
            <label
              className="block text-sm font-medium text-slate-700"
              htmlFor="role"
            >
              Rôle
            </label>
            <select
              className="mt-1 h-10 w-full rounded border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
              id="role"
              {...register('role')}
            >
              {INVITATION_ROLES.map((role) => (
                <option key={role} value={role}>
                  {formatRole(role)}
                </option>
              ))}
            </select>
            {errors.role ? (
              <p className="mt-1 text-sm text-red-600">
                {errors.role.message}
              </p>
            ) : null}
          </div>

          {selectedRole === 'partner' ? (
            <>
              <div>
                <label
                  className="block text-sm font-medium text-slate-700"
                  htmlFor="currency"
                >
                  Devise
                </label>
                <select
                  className="mt-1 h-10 w-full rounded border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
                  id="currency"
                  {...register('currency')}
                >
                  {CURRENCIES.map((currency) => (
                    <option key={currency} value={currency}>
                      {currency}
                    </option>
                  ))}
                </select>
                {errors.currency ? (
                  <p className="mt-1 text-sm text-red-600">
                    {errors.currency.message}
                  </p>
                ) : null}
              </div>

              <FormField
                error={errors.startingBalance?.message}
                label="Solde initial"
                registration={register('startingBalance', {
                  setValueAs: toOptionalNumber,
                })}
                type="number"
              />
            </>
          ) : null}
        </div>

        {createInvitationMutation.isSuccess ? (
          <p role="status" className="mt-4 text-sm font-medium text-slate-900">
            Invitation créée. {DELIVERY_LABELS[createInvitationMutation.data.deliveryStatus ?? 'unknown']}.
          </p>
        ) : null}

        {createError ? (
          <p className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {createError}
          </p>
        ) : null}

        <button
          className="mt-6 h-10 rounded bg-slate-950 px-4 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          disabled={isCreating || revokeInvitationMutation.isPending}
          type="submit"
        >
          {isCreating ? 'Envoi…' : 'Envoyer l’invitation'}
        </button>
      </form>

      <div className="overflow-hidden rounded border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-950">
            Suivi des invitations
          </h2>
          {!invitationsQuery.isError && (
            <button
              type="button"
              className="rounded border border-slate-300 px-3 py-2 text-sm font-medium text-slate-900 hover:bg-slate-50"
              disabled={invitationsQuery.isFetching || invitationsQuery.isPaused}
              onClick={() => void invitationsQuery.refetch()}
            >
              {invitationsQuery.isFetching ? 'Actualisation…' : 'Actualiser'}
            </button>
          )}
        </div>

        {revokeError ? (
          <p role="alert" className="m-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {revokeError}
          </p>
        ) : null}

        {invitationsQuery.isPaused ? (
          <TableState title="Hors connexion">
            La vérification des adhésions reprendra à la reconnexion.
          </TableState>
        ) : invitationsQuery.isError ? (
          readFailure
        ) : invitationsQuery.isLoading || !invitationsQuery.isFetchedAfterMount ? (
          <TableState title="Chargement des invitations">
            Recherche des invitations envoyées.
          </TableState>
        ) : invitations.length === 0 ? (
          <TableState title="Aucune invitation">
            Vos invitations apparaîtront ici avec leur statut.
          </TableState>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full divide-y divide-slate-200 text-left text-sm max-md:block">
              <thead className="bg-slate-50 text-xs font-semibold text-slate-700 max-md:sr-only">
                <tr>
                  <th scope="col" className="px-4 py-3">Destinataire et rôle</th>
                  <th scope="col" className="px-4 py-3">Invitation</th>
                  <th scope="col" className="px-4 py-3">Courriel</th>
                  <th scope="col" className="px-4 py-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white text-slate-700 max-md:block">
                {invitations.map((invitation) => (
                  <InvitationRow
                    key={[activeMembership.membershipId, activeCompanyId, invitation.id, invitation.member?.reference].join('/')}
                    invitation={invitation}
                    now={now}
                    isRevoking={revokeInvitationMutation.isPending && revokeInvitationMutation.variables === invitation.id}
                    disabled={isCreating || revokeInvitationMutation.isPending || invitationsQuery.isFetching}
                    onRevoke={() => void handleRevokeInvitation(invitation)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

function invitationReadError(error: unknown) {
  if (error instanceof AppApiError) {
    if (error.statusCode === 401) return 'Vérifiez votre session avant de consulter les invitations.'
    if (error.statusCode === 403) return 'Vos droits ne permettent pas de consulter les invitations de cette entreprise.'
  }
  return 'Impossible de vérifier les invitations. Vérifiez votre connexion et réessayez.'
}

// Only the server can establish the link. Never infer a member from an address or a name.
function linkedMember(invitation: CompanyInvitation) {
  const { member, membershipStatus, company, status, role } = invitation
  if (status !== 'accepted' || !member || typeof company === 'string' || !company?.name) return null
  if (member.role !== role || member.status !== membershipStatus ||
      (member.status !== 'active' && member.status !== 'suspended')) return null
  const prefix = role === 'partner' ? 'PT-' : 'EM-'
  if (!INVITATION_ROLES.includes(role) || !member.reference?.startsWith(prefix) ||
      !/^(EM|PT)(-[0-9A-F]{4}){4}$/.test(member.reference)) return null
  return { ...member, companyName: company.name }
}

type InvitationRowProps = {
  invitation: CompanyInvitation
  now: number
  isRevoking: boolean
  disabled: boolean
  onRevoke: () => void
}

function InvitationRow({ invitation, now, isRevoking, disabled, onRevoke }: InvitationRowProps) {
  const cardId = useId()
  const [expanded, setExpanded] = useState(false)
  const pending = invitation.status === 'pending'
  const isExpired = pending && Date.parse(invitation.expiresAt) <= now
  const delivery = invitation.deliveryStatus ?? 'unknown'
  const member = linkedMember(invitation)
  const action = expanded ? 'Fermer la fiche' : 'Voir le membre'

  return (
    <>
      <tr className="hover:bg-slate-50 max-md:grid max-md:gap-2 max-md:p-4">
        <th scope="row" className="font-medium text-slate-950 md:min-w-44 md:px-4 md:py-3">
          <span className="break-all">{invitation.email}</span>
          <div className="font-normal text-slate-700">
            {formatRole(invitation.role)}
            {pending && invitation.role === 'partner' && invitation.startingBalance != null
              ? ' · Solde initial ' + formatAmount(invitation.startingBalance, invitation.currency)
              : null}
          </div>
        </th>
        <td className="md:min-w-36 md:px-4 md:py-3">
          <span className="md:hidden" aria-hidden="true">Invitation · </span>
          <strong className="font-semibold">{STATUS_LABELS[isExpired ? 'expired' : invitation.status]}</strong>
          {isExpired ? (
            <div>Révoquez cette invitation avant d’en envoyer une nouvelle.</div>
          ) : pending ? <div>Expire le {formatDate(invitation.expiresAt)}</div> : null}
          {invitation.status === 'accepted' && (
            <div>
              {membershipLabel(member?.status)}
              {!invitation.member && invitation.membershipStatus && invitation.membershipStatus !== 'invited' && (
                <div>Dernier état reçu · {membershipLabel(invitation.membershipStatus)}</div>
              )}
            </div>
          )}
        </td>
        <td className="md:min-w-40 md:px-4 md:py-3">
          <span className="md:hidden" aria-hidden="true">Courriel · </span>
          {DELIVERY_LABELS[delivery]}
          {pending && !isExpired && delivery !== 'submitted' ? (
            <div>Le destinataire peut répondre dans « Invitations reçues » avec le compte invité.</div>
          ) : null}
        </td>
        <td className="md:px-4 md:py-3">
          {pending ? (
            <button
              className="rounded border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={disabled}
              onClick={onRevoke}
              type="button"
            >
              {isRevoking ? 'Révocation…' : 'Révoquer'}
            </button>
          ) : member ? (
            <button
              type="button"
              aria-label={action + ' · ' + member.reference}
              aria-controls={expanded ? cardId : undefined}
              aria-expanded={expanded}
              className="min-h-10 rounded border border-slate-300 px-3 py-2 font-medium text-slate-900 hover:bg-slate-100"
              onClick={() => setExpanded(open => !open)}
            >
              {action}
            </button>
          ) : invitation.status === 'accepted' ? (
            <div>
              <p>Le lien avec le membre n’est pas confirmé.</p>
              <a className="inline-block py-2 font-medium underline underline-offset-2" href="/app/audit-timeline">
                Consulter le journal d’audit
              </a>
            </div>
          ) : '—'}
        </td>
      </tr>
      {member && expanded && (
        <tr className="bg-slate-50 max-md:block">
          <td colSpan={4} className="p-4 max-md:block">
            <section id={cardId} aria-label="Fiche du membre" className="space-y-3 [overflow-wrap:anywhere]">
              <h3 className="font-semibold text-slate-950">Fiche du membre</h3>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div><dt className="text-slate-600">Entreprise</dt><dd>{member.companyName}</dd></div>
                <div><dt className="text-slate-600">Nom</dt><dd>{partnerName(member.name, 'Nom non renseigné')}</dd></div>
                <div><dt className="text-slate-600">Repère</dt><dd className="font-medium">{member.reference}</dd></div>
                <div><dt className="text-slate-600">Rôle actuel</dt><dd>{formatRole(member.role)}</dd></div>
                <div><dt className="text-slate-600">État actuel</dt><dd aria-live="polite">{membershipLabel(member.status)}</dd></div>
                <div>
                  <dt className="text-slate-600">Droits du rôle</dt>
                  <dd>
                    {member.status === 'suspended'
                      ? 'Aucun accès à cette entreprise.'
                      : member.role === 'employee'
                        ? 'Consultation des transactions de l’entreprise dans les modules activés.'
                        : 'Consultation de ses propres transactions dans les modules activés.'}
                  </dd>
                </div>
              </dl>
              <p className="text-slate-600">
                Cette fiche est en lecture seule. La révocation d’une invitation en attente ne retire pas une adhésion.
              </p>
            </section>
          </td>
        </tr>
      )}
    </>
  )
}

type FormFieldProps = {
  error?: string
  label: string
  registration: UseFormRegisterReturn
  type?: 'email' | 'number' | 'text'
}

function FormField({
  error,
  label,
  registration,
  type = 'text',
}: FormFieldProps) {
  const id = registration.name

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <input
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        id={id}
        min={type === 'number' ? '0' : undefined}
        step={type === 'number' ? '0.01' : undefined}
        type={type}
        {...registration}
      />
      {error ? <p className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  )
}

type StateMessageProps = {
  children: ReactNode
  title: string
}

function StateMessage({ children, title }: StateMessageProps) {
  return (
    <div className="rounded border border-slate-200 bg-white px-4 py-12 text-center shadow-sm">
      <h1 className="text-sm font-semibold text-slate-950">{title}</h1>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

function TableState({ children, title }: StateMessageProps) {
  return (
    <div className="px-4 py-12 text-center">
      <h3 className="text-sm font-semibold text-slate-950">{title}</h3>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

function toCreateInvitationPayload(
  values: CreateInvitationFormValues,
): CreateInvitationPayload {
  const email = values.email.trim()

  if (values.role === 'employee') {
    return {
      email,
      role: values.role,
    }
  }

  return {
    email,
    role: values.role,
    currency: values.currency,
    startingBalance: values.startingBalance ?? 0,
  }
}

function toOptionalNumber(value: unknown) {
  if (value === '' || value === null || typeof value === 'undefined') {
    return undefined
  }

  return Number(value)
}

function formatAmount(amount: number, currency?: InvitationCurrency) {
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

function getErrorMessage(error: unknown): string | null {
  if (!error) {
    return null
  }

  if (error instanceof AppApiError) {
    if (error.statusCode === 401) return 'Vérifiez votre session avant de poursuivre.'
    if (error.statusCode === 429) return 'Trop de demandes. Actualisez la liste avant toute nouvelle action.'
    switch (error.errorCode) {
      case 'INVITATION_NOT_FOUND':
        return 'Cette invitation n’est plus disponible. Aucune adhésion n’a été retirée. Consultez le statut de l’invitation.'
      case 'INVITATION_ALREADY_PENDING':
        return 'Une invitation est déjà en attente pour cette adresse. Actualisez la liste pour la retrouver.'
      case 'MEMBERSHIP_ALREADY_EXISTS':
        return 'Ce compte est déjà membre de cette entreprise.'
      case 'INVALID_INVITATION_EMAIL':
        return 'Saisissez une adresse e-mail valide.'
      case 'INVITATION_MANAGER_REQUIRED':
        return 'Seuls les gestionnaires peuvent gérer les invitations.'
    }
  }

  return 'Impossible de confirmer le résultat. Actualisez la liste avant de réessayer.'
}

const STATUS_LABELS = {
  pending: 'En attente',
  accepted: 'Acceptée',
  rejected: 'Refusée',
  expired: 'Expirée',
  revoked: 'Révoquée',
}

const DELIVERY_LABELS = {
  unknown: 'Envoi non confirmé',
  failed: 'Échec de l’envoi',
  not_sent: 'Courriel non envoyé',
  submitted: 'Transmis au service d’envoi',
}

function membershipLabel(status: CompanyInvitation['membershipStatus']) {
  if (status === 'active') return 'Adhésion active'
  if (status === 'suspended') return 'Adhésion suspendue'
  return 'Adhésion à vérifier'
}
