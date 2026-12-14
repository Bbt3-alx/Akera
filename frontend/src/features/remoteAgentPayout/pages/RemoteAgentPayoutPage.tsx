import { ArrowDownToLine, ArrowUpRight, Banknote, CheckCircle2, Clock3, History, LayoutGrid, LockKeyhole, Search, Users, Wallet } from 'lucide-react'
import './agents.css'
import { useAgentSubmission } from './useAgentSubmission.tsx'
import { isDefiniteRejection } from '../submission.ts'
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import {
  useForm,
  useWatch,
  type UseFormRegisterReturn,
} from 'react-hook-form'
import { Link, useSearchParams } from 'react-router-dom'
import { z } from 'zod'

import { AppApiError } from '../../../shared/api/types.ts'
import { createIdempotencyKey } from '../../../shared/utils/idempotency.ts'
import { useMe } from '../../auth/hooks.ts'
import { useCompaniesStore } from '../../companies/store.ts'
import { TransactionPinSetupCard } from '../../security/components/TransactionPinSetupCard.tsx'
import { useTransactionPinStatus } from '../../security/hooks.ts'
import {
  getTransactionPinRequiredContent,
  isTransactionPinNotConfiguredError,
} from '../../security/viewModel.ts'
import {
  useAddRemoteAgentGroupMember,
  useCancelRemoteAgentPayout,
  useCreateRemoteAgentGroup,
  useCreateRemoteAgentPayout,
  useEligibleRemoteAgents,
  useLookupRemoteAgentPayout,
  useMyRemoteAgentGroups,
  usePayRemoteAgentPayout,
  useRecordRemoteAgentGroupDeposit,
  useRemoteAgentGroups,
  useRemoteAgentOperations,
  useRemoteAgentPayouts,
  useUpdateRemoteAgentGroup,
  useUpdateRemoteAgentGroupMember,
} from '../hooks.ts'
import type {
  RemoteEligibleAgent,
  RemoteAgentGroup,
  RemoteAgentGroupMember,
  RemoteAgentOperation,
  RemoteAgentPayout,
  RemotePayoutPermission,
  RemotePayoutStatus,
} from '../types.ts'
import {
  buildRemoteAgentMemberNameMap,
  buildRemoteAgentOperationDisplayRow,
  buildRemoteAgentMemberPayload,
  buildCreatePayoutResult,
  getActiveAgentGroups,
  canSubmitBeneficiaryPayment,
  FCFA_INTEGER_AMOUNT_MESSAGE,
  formatFcfaAmount,
  formatPermissionLabel,
  getActiveRemoteAgentGroups,
  getAgentCapabilities,
  getAutoSelectedRemoteAgentGroupId,
  getEligibleAgentGroupStatusLabel,
  getEligibleAgentVisibleIdentity,
  getGenericLookupErrorMessage,
  getManualMembershipFallbackLabel,
  getMemberDisplayName,
  getRemoteAgentPayoutErrorMessage,
  getRemoteAgentPayoutPaidByLabel,
  parseFcfaAmountInput,
  resolveRemoteAgentTab,
  type RemoteAgentEmployeeSection,
  type RemoteAgentManagerSection,
  type RemoteAgentModuleSection,
} from '../viewModel.ts'

const PIN_PATTERN = /^\d{6}$/
const LIST_PARAMS = { page: 1, limit: 50 } as const
const REMOTE_PAYOUT_PERMISSIONS = [
  'remote_payout:view',
  'remote_payout:deposit',
  'remote_payout:pay',
  'remote_payout:manage_group',
] as const satisfies readonly RemotePayoutPermission[]
const MEMBER_ROLES = ['agent', 'supervisor'] as const
const MEMBER_STATUSES = ['active', 'inactive'] as const
const GROUP_STATUSES = ['active', 'inactive'] as const
const DEPOSIT_METHODS = ['cash', 'bank', 'mobile_money', 'other'] as const
const EMPTY_GROUPS: RemoteAgentGroup[] = []
const EMPTY_PAYOUTS: RemoteAgentPayout[] = []

const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Le nom du groupe est requis'),
  transactionPin: z.string().regex(PIN_PATTERN, 'PIN de transaction invalide'),
})

const updateGroupSchema = z.object({
  name: z.string().trim().min(2, 'Le nom du groupe est requis'),
  status: z.enum(GROUP_STATUSES),
  transactionPin: z.string().regex(PIN_PATTERN, 'PIN de transaction invalide'),
})

const addMemberSchema = z.object({
  selectedMembershipId: z.string().trim().optional(),
  manualMembershipId: z.string().trim().optional(),
  role: z.enum(MEMBER_ROLES),
  permissions: z.array(z.enum(REMOTE_PAYOUT_PERMISSIONS)).min(1),
  transactionPin: z.string().regex(PIN_PATTERN, 'PIN de transaction invalide'),
})

const fcfaAmountSchema = z.string().superRefine((value, context) => {
  const parsed = parseFcfaAmountInput(value)

  if (parsed.error) {
    context.addIssue({
      code: 'custom',
      message: FCFA_INTEGER_AMOUNT_MESSAGE,
    })
  }
})

const updateMemberSchema = z.object({
  role: z.enum(MEMBER_ROLES),
  permissions: z.array(z.enum(REMOTE_PAYOUT_PERMISSIONS)).min(1),
  status: z.enum(MEMBER_STATUSES),
  transactionPin: z.string().regex(PIN_PATTERN, 'PIN de transaction invalide'),
})

const createPayoutSchema = z.object({
  assignedAgentGroupId: z.string().trim().min(1, 'Groupe requis'),
  amount: fcfaAmountSchema,
  beneficiaryName: z.string().trim().min(2, 'Nom bénéficiaire requis'),
  beneficiaryPhone: z.string().trim().max(40).optional(),
  note: z.string().trim().max(300).optional(),
  transactionPin: z.string().regex(PIN_PATTERN, 'PIN de transaction invalide'),
})

const depositSchema = z.object({
  groupId: z.string().trim().min(1, 'Groupe requis'),
  amount: fcfaAmountSchema,
  method: z.enum(DEPOSIT_METHODS),
  reference: z.string().trim().max(100).optional(),
  note: z.string().trim().max(300).optional(),
  transactionPin: z.string().regex(PIN_PATTERN, 'PIN de transaction invalide'),
})

const lookupSchema = z.object({
  beneficiaryCode: z.string().trim().min(4, 'Code bénéficiaire requis'),
})

const paySchema = z.object({
  transactionPin: z.string().regex(PIN_PATTERN, 'PIN de transaction invalide'),
})

const cancelPayoutSchema = z.object({
  reason: z.string().trim().max(300).optional(),
  transactionPin: z.string().regex(PIN_PATTERN, 'PIN de transaction invalide'),
})

type CreateGroupFormValues = z.infer<typeof createGroupSchema>
type UpdateGroupFormValues = z.infer<typeof updateGroupSchema>
type AddMemberFormValues = z.infer<typeof addMemberSchema>
type UpdateMemberFormValues = z.infer<typeof updateMemberSchema>
type CreatePayoutFormValues = z.infer<typeof createPayoutSchema>
type DepositFormValues = z.infer<typeof depositSchema>
type LookupFormValues = z.infer<typeof lookupSchema>
type PayFormValues = z.infer<typeof paySchema>
type CancelPayoutFormValues = z.infer<typeof cancelPayoutSchema>
export function RemoteAgentPayoutPage() {
  const [isPinSetupOpen, setIsPinSetupOpen] = useState(false)
  const [searchParams, setSearchParams] = useSearchParams()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)
  const meQuery = useMe()
  const activeMembership = meQuery.data?.memberships.find(
    (membership) =>
      membership.companyId === activeCompanyId &&
      membership.status === 'active',
  )
  const isManager = activeMembership?.role === 'manager'
  const isEmployee = activeMembership?.role === 'employee'
  const transactionPinStatusQuery = useTransactionPinStatus(
    Boolean(activeCompanyId && activeMembership && (isManager || isEmployee)),
  )
  const managerGroupsQuery = useRemoteAgentGroups(
    undefined,
    Boolean(isManager),
    true,
  )
  const myGroupsQuery = useMyRemoteAgentGroups(Boolean(isEmployee))
  const operationsQuery = useRemoteAgentOperations(
    LIST_PARAMS,
    isManager && searchParams.get('tab') === 'activity',
  )
  const managerGroups = managerGroupsQuery.data?.data ?? EMPTY_GROUPS
  const agentGroups = myGroupsQuery.data?.data ?? EMPTY_GROUPS
  const visibleGroups = useMemo(
    () => getActiveAgentGroups(agentGroups, activeMembership?.membershipId),
    [activeMembership?.membershipId, agentGroups],
  )
  const capabilities = useMemo(
    () => getAgentCapabilities(agentGroups, activeMembership?.membershipId),
    [activeMembership?.membershipId, agentGroups],
  )
  const isCheckingAccess = Boolean(activeCompanyId) && meQuery.isLoading
  const requestedTab = searchParams.get('tab')
  const managerTab = resolveRemoteAgentTab(
    'manager',
    requestedTab,
  ) as RemoteAgentManagerSection
  const agentTab = resolveRemoteAgentTab(
    'employee',
    requestedTab,
  ) as RemoteAgentEmployeeSection
  const handleTabChange = (tab: RemoteAgentModuleSection) => {
    const nextSearchParams = new URLSearchParams(searchParams)
    nextSearchParams.set('tab', tab)
    setSearchParams(nextSearchParams)
  }

  if (isCheckingAccess) {
    return (
      <StateMessage title="Vérification de l'accès">
        Vérification de vos droits dans l’entreprise.
      </StateMessage>
    )
  }

  if (meQuery.isError) {
    return (
      <StateMessage title="Accès impossible">
        {getErrorMessage(meQuery.error)}
      </StateMessage>
    )
  }

  if (!activeCompanyId || !activeMembership) {
    return (
      <StateMessage title="Aucune entreprise sélectionnée">
        Sélectionnez une entreprise pour accéder aux agents distants.
      </StateMessage>
    )
  }

  if (!isManager && !isEmployee) {
    return (
      <StateMessage title="Module des agents distants indisponible">
        Ce module est réservé aux gestionnaires et aux employés autorisés.
      </StateMessage>
    )
  }

  const submissionScope = `${activeCompanyId}.${activeMembership.membershipId}`
  return (
    <section className="ra space-y-6" key={submissionScope}>
      <header className="ra-heading">
        <div>
          <h1>Agents distants</h1>
          <p>{activeMembership.companyName} · {isManager ? 'Gestion des caisses et des ordres' : 'Espace agent'}</p>
        </div>
        <Link to="/app/operations"><History size={16} />Historique des agents</Link>
      </header>

      {transactionPinStatusQuery.data?.configured === false ? (
        <TransactionPinRequiredCard
          onConfigure={() => setIsPinSetupOpen(true)}
        />
      ) : null}

      {isPinSetupOpen ? (
        <TransactionPinSetupCard
          onCancel={() => setIsPinSetupOpen(false)}
          onConfigured={() => {
            setIsPinSetupOpen(false)
            void transactionPinStatusQuery.refetch()
          }}
        />
      ) : null}

      {isManager ? (
        <ManagerView
          submissionScope={submissionScope}
          activeTab={managerTab}
          groups={managerGroups}
          groupsError={managerGroupsQuery.error}
          isGroupsLoading={managerGroupsQuery.isLoading}
          onRefreshGroups={() => void managerGroupsQuery.refetch()}
          onRefreshOperations={() => void operationsQuery.refetch()}
          operations={operationsQuery.data?.data ?? []}
          operationsError={operationsQuery.error}
          isOperationsLoading={operationsQuery.isLoading}
          onTabChange={handleTabChange}
        />
      ) : null}

      {isEmployee ? (
        <AgentView
          submissionScope={submissionScope}
          activeMembershipId={activeMembership.membershipId}
          activeTab={agentTab}
          capabilities={capabilities}
          groupFetchError={myGroupsQuery.error}
          groups={visibleGroups}
          isGroupsLoading={myGroupsQuery.isLoading}
          onRefreshGroups={() => void myGroupsQuery.refetch()}
          onTabChange={handleTabChange}
        />
      ) : null}
    </section>
  )
}

function TransactionPinRequiredCard({
  onConfigure,
}: {
  onConfigure: () => void
}) {
  const content = getTransactionPinRequiredContent()

  return (
    <section className="rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold">{content.title}</h2>
          <p className="mt-1">{content.description}</p>
        </div>
        <button
          className="h-9 rounded bg-amber-900 px-3 text-sm font-medium text-white transition hover:bg-amber-800"
          onClick={onConfigure}
          type="button"
        >
          {content.actionLabel}
        </button>
      </div>
    </section>
  )
}

type ManagerViewProps = {
  submissionScope: string
  activeTab: RemoteAgentManagerSection
  groups: RemoteAgentGroup[]
  groupsError: unknown
  isGroupsLoading: boolean
  isOperationsLoading: boolean
  onRefreshGroups: () => void
  onRefreshOperations: () => void
  onTabChange: (tab: RemoteAgentManagerSection) => void
  operations: RemoteAgentOperation[]
  operationsError: unknown
}

function ManagerView({
  submissionScope,
  activeTab,
  groups,
  groupsError,
  isGroupsLoading,
  isOperationsLoading,
  onRefreshGroups,
  onRefreshOperations,
  onTabChange,
  operations,
  operationsError,
}: ManagerViewProps) {
  return (
    <div className="space-y-4">
      <TabList
        activeTab={activeTab}
        onTabChange={(tab) => onTabChange(tab as RemoteAgentManagerSection)}
        tabs={[
          { label: 'Vue d’ensemble', value: 'overview' },
          { label: 'Groupes d’agents', value: 'groups' },
          { label: 'Créer un ordre de paiement', value: 'create-payout' },
          { label: 'Ordres', value: 'payouts' },
          { label: 'Activité récente', value: 'activity' },
        ]}
      />

      {activeTab === 'overview' ? (
        <OverviewSection
          error={groupsError}
          isLoading={isGroupsLoading}
          groups={groups}
        />
      ) : null}

      {activeTab === 'groups' ? (
        <ManagerGroupsSection
          error={groupsError}
          groups={groups}
          isLoading={isGroupsLoading}
          onRefresh={onRefreshGroups}
        />
      ) : null}

      {activeTab === 'create-payout' ? (
        isGroupsLoading ? <StateMessage title="Chargement">Chargement des caisses…</StateMessage>
          : groupsError ? <AgentGroupsUnavailable error={groupsError} />
          : <CreatePayoutSection submissionScope={submissionScope} groups={groups} />
      ) : null}

      {activeTab === 'payouts' ? (
        <PayoutsSection
          groups={groups}
          managerMode
        />
      ) : null}

      {activeTab === 'activity' ? (
        <RemoteAgentActivitySection
          error={operationsError}
          isLoading={isOperationsLoading}
          onRefresh={onRefreshOperations}
          operations={operations}
        />
      ) : null}
    </div>
  )
}

type AgentViewProps = {
  submissionScope: string
  activeMembershipId: string
  activeTab: RemoteAgentEmployeeSection
  capabilities: ReturnType<typeof getAgentCapabilities>
  groupFetchError: unknown
  groups: RemoteAgentGroup[]
  isGroupsLoading: boolean
  onRefreshGroups: () => void
  onTabChange: (tab: RemoteAgentEmployeeSection) => void
}

function AgentView({
  submissionScope,
  activeMembershipId,
  activeTab,
  capabilities,
  groupFetchError,
  groups,
  isGroupsLoading,
  onRefreshGroups,
  onTabChange,
}: AgentViewProps) {
  return (
    <div className="space-y-4">
      <TabList
        activeTab={activeTab}
        onTabChange={(tab) => onTabChange(tab as RemoteAgentEmployeeSection)}
        tabs={[
          { label: 'Mes groupes', value: 'my-groups' },
          { label: 'Enregistrer un dépôt', value: 'record-deposit' },
          { label: 'Payer un bénéficiaire', value: 'pay-beneficiary' },
          { label: 'Mes paiements', value: 'history' },
        ]}
      />

      {activeTab === 'my-groups' && !groupFetchError && !isGroupsLoading ? (
        <div className="ra-metrics">
          <MetricCard label="Mes groupes actifs" value={String(groups.length)} />
          <MetricCard label="Groupes avec droit de dépôt" value={String(capabilities.depositGroups.length)} />
          <MetricCard label="Groupes avec droit de paiement" value={String(capabilities.payableGroups.length)} />
        </div>
      ) : null}
      {activeTab === 'my-groups' ? (
        <AgentGroupsSection
          activeMembershipId={activeMembershipId}
          error={groupFetchError}
          groups={groups}
          isLoading={isGroupsLoading}
          onRefresh={onRefreshGroups}
        />
      ) : null}

      {activeTab === 'record-deposit' ? (
        <RecordDepositSection
          submissionScope={submissionScope}
          capabilities={capabilities}
          groupFetchError={groupFetchError}
          groups={groups}
          isGroupsLoading={isGroupsLoading}
        />
      ) : null}

      {activeTab === 'pay-beneficiary' ? (
        <PayBeneficiarySection
          capabilities={capabilities}
          groupFetchError={groupFetchError}
          groups={groups}
          isGroupsLoading={isGroupsLoading}
        />
      ) : null}

      {activeTab === 'history' ? (
        <PayoutsSection
          groups={groups}
          managerMode={false}
        />
      ) : null}
    </div>
  )
}

function OverviewSection({ groups, isLoading, error }: {
  groups: RemoteAgentGroup[]
  isLoading: boolean
  error: unknown
}) {
  // Read the server totals without downloading every historical payment.
  const pending = useRemoteAgentPayouts({ page: 1, limit: 1, status: 'pending' })
  const paid = useRemoteAgentPayouts({ page: 1, limit: 1, status: 'paid' })
  const canceled = useRemoteAgentPayouts({ page: 1, limit: 1, status: 'canceled' })
  const active = getActiveRemoteAgentGroups(groups)
  const activeCount = active.length
  const balance = active.reduce((total, group) => total + group.balance, 0)
  const failure = error ?? pending.error ?? paid.error ?? canceled.error
  if (failure) return <StateMessage title="Synthèse indisponible">{getErrorMessage(failure)}</StateMessage>
  if (isLoading || pending.isLoading || paid.isLoading || canceled.isLoading) {
    return <StateMessage title="Chargement">Calcul des soldes et des ordres…</StateMessage>
  }
  return (
    <>
      <div className="ra-metrics">
        <MetricCard label="Solde des caisses actives" value={formatMoney(balance)} icon={<Wallet />} />
        <MetricCard label="Ordres en attente" value={String(pending.data?.pagination?.total ?? '—')} icon={<Clock3 />} />
        <MetricCard label="Ordres payés" value={String(paid.data?.pagination?.total ?? '—')} icon={<CheckCircle2 />} />
      </div>
      <Panel title="Caisses des groupes" action={<Link to="?tab=groups">Gérer les groupes</Link>}>
        <div className="ra-split">
          <p>{activeCount} {activeCount === 1 ? 'groupe actif' : 'groupes actifs'}</p>
          <p>Ordres annulés · {canceled.data?.pagination?.total ?? '—'}</p>
        </div>
        {active.map(group => (
          <div className="ra-balance" key={group.id}>
            <Users size={18} /><strong>{group.name}</strong>
            <span>{formatMoney(group.balance)}</span>
          </div>
        ))}
        {active.length === 0 && <p>Créez ou activez un groupe pour émettre un ordre.</p>}
      </Panel>
    </>
  )
}

type ManagerGroupsSectionProps = {
  error: unknown
  groups: RemoteAgentGroup[]
  isLoading: boolean
  onRefresh: () => void
}

function ManagerGroupsSection({
  error,
  groups,
  isLoading,
  onRefresh,
}: ManagerGroupsSectionProps) {
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null)
  const selectedGroup =
    groups.find((group) => group.id === selectedGroupId) ?? groups[0] ?? null

  return (
    <div className="ra-groups">
      <div className="space-y-4">
        <Panel
          action={
            <button
              className="h-9 rounded border border-slate-300 px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
              disabled={isLoading}
              onClick={onRefresh}
              type="button"
            >
              Actualiser
            </button>
          }
          title="Groupes d’agents"
        >
          {isLoading ? (
            <InlineState title="Chargement">
              Chargement des groupes d'agents.
            </InlineState>
          ) : null}

          {error ? (
            <InlineState title="Chargement impossible">
              {getErrorMessage(error)}
            </InlineState>
          ) : null}

          {!isLoading && !error && groups.length === 0 ? (
            <InlineState title="Aucun groupe">
              Créez un premier groupe pour démarrer la caisse agent.
            </InlineState>
          ) : null}

          {!isLoading && !error && groups.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="ra-group-table">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Groupe</th>
                    <th className="px-4 py-3">Caisse du groupe</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3">Membres</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {groups.map((group) => (
                    <tr key={group.id} className="hover:bg-slate-50">
                      <td data-label="Groupe" className="whitespace-nowrap px-4 py-3 font-medium text-slate-950">
                        {group.name}
                      </td>
                      <td data-label="Solde" className="whitespace-nowrap px-4 py-3 text-slate-700">
                        {formatMoney(group.balance, group.currency)}
                      </td>
                      <td data-label="Statut" className="whitespace-nowrap px-4 py-3">
                        <StatusBadge status={group.status} />
                      </td>
                      <td data-label="Membres" className="whitespace-nowrap px-4 py-3 text-slate-700">
                        {group.members.length}
                      </td>
                      <td data-label="Action" className="whitespace-nowrap px-4 py-3">
                        <button
                          className="h-8 rounded border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
                          aria-pressed={selectedGroup?.id === group.id}
                          onClick={() => {
                            setSelectedGroupId(group.id)
                            document.getElementById('agent-group-detail')?.focus()
                          }}
                          type="button"
                        >
                          Gérer le groupe
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </Panel>

        <CreateGroupForm />
      </div>

      <div id="agent-group-detail" tabIndex={-1}>
        <GroupDetailPanel key={selectedGroup?.id} group={selectedGroup} />
      </div>
    </div>
  )
}

function CreateGroupForm() {
  const createGroup = useCreateRemoteAgentGroup()
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<CreateGroupFormValues>({
    resolver: zodResolver(createGroupSchema),
    defaultValues: {
      name: '',
      transactionPin: '',
    },
  })
  const isSaving = isSubmitting || createGroup.isPending

  const onSubmit = handleSubmit(async (values) => {
    setSuccessMessage(null)
    createGroup.reset()

    try {
      const group = await createGroup.mutateAsync({
        name: values.name.trim(),
        transactionPin: values.transactionPin,
      })

      setSuccessMessage(`Groupe ${group.name} créé.`)
      reset({ name: '', transactionPin: '' })
    } catch {
      return
    } finally {
      setValue('transactionPin', '')
    }
  })

  return (
    <Panel title="Créer un groupe">
      <form className="space-y-4" onSubmit={onSubmit}>
        <FormField
          error={errors.name?.message}
          label="Nom du groupe"
          registration={register('name')}
        />
        <InfoBox>
          Créez le groupe, puis utilisez Ajouter un agent pour rechercher les
          employés éligibles et attribuer leurs permissions.
        </InfoBox>
        <FormField
          autoComplete="off"
          error={errors.transactionPin?.message}
          inputMode="numeric"
          label="PIN de transaction"
          registration={register('transactionPin')}
          type="password"
        />
        <MutationMessage error={createGroup.error} success={successMessage} />
        <PrimaryButton disabled={isSaving}>
          {isSaving ? 'Création' : 'Créer le groupe'}
        </PrimaryButton>
      </form>
    </Panel>
  )
}

function GroupDetailPanel({ group }: { group: RemoteAgentGroup | null }) {
  const [isAddingMember, setIsAddingMember] = useState(false)
  const [editingMember, setEditingMember] =
    useState<RemoteAgentGroupMember | null>(null)

  if (!group) {
    return (
      <Panel title="Détails du groupe">
        <InlineState title="Aucun groupe sélectionné">
          Sélectionnez un groupe pour voir ses membres.
        </InlineState>
      </Panel>
    )
  }

  return (
    <div className="space-y-4">
      <Panel title={group.name}>
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Detail label="Caisse du groupe" value={formatMoney(group.balance)} />
          <Detail label="Statut" value={formatStatus(group.status)} />
        </dl>
      </Panel>

      <details className="ra-edit">
        <summary>Modifier le groupe</summary>
        <UpdateGroupForm group={group} key={group.id} />
      </details>
      {isAddingMember ? (
        <AddMemberForm
          groupId={group.id}
          key={`${group.id}-add-member`}
          onCancel={() => setIsAddingMember(false)}
        />
      ) : null}

      <Panel
        action={
          <button
            className="h-8 rounded border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
            onClick={() => {
              if (!isAddingMember) setEditingMember(null)
              setIsAddingMember((current) => !current)
            }}
            type="button"
          >
            {isAddingMember ? 'Fermer' : 'Ajouter un agent'}
          </button>
        }
        title="Membres"
      >
        {group.members.length === 0 ? (
          <InlineState title="Aucun membre">
            Ajoutez un employé autorisé à ce groupe.
          </InlineState>
        ) : (
          <div className="space-y-3">
            {group.members.map((member) => (
              <div
                className="rounded border border-slate-200 bg-slate-50 p-3"
                key={member.membership}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="font-medium text-slate-950">
                      {getMemberDisplayName(member)}
                    </p>
                    <p className="text-sm text-slate-600">
                      {member.agentEmail ?? 'Email non disponible'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Ajouté le {formatDate(member.joinedAt)}
                    </p>
                  </div>
                  <button
                    className="h-8 rounded border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-white"
                    onClick={() => {
                      setIsAddingMember(false)
                      setEditingMember(member)
                      requestAnimationFrame(() => document.getElementById('edit-agent')?.focus())
                    }}
                    type="button"
                  >
                    Modifier
                  </button>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge>{formatRole(member.role)}</Badge>
                  <StatusBadge status={member.status} />
                  {member.permissions.map((permission) => (
                    <Badge key={permission}>
                      {formatPermissionLabel(permission)}
                    </Badge>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {editingMember ? (
        <div id="edit-agent" tabIndex={-1}>
          <UpdateMemberForm
            groupId={group.id}
            key={`${group.id}-${editingMember.membership}`}
            member={editingMember}
            onClose={() => setEditingMember(null)}
          />
        </div>
      ) : null}
    </div>
  )
}

function UpdateGroupForm({ group }: { group: RemoteAgentGroup }) {
  const updateGroup = useUpdateRemoteAgentGroup()
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<UpdateGroupFormValues>({
    resolver: zodResolver(updateGroupSchema),
    defaultValues: {
      name: group.name,
      status: group.status,
      transactionPin: '',
    },
  })
  const isSaving = isSubmitting || updateGroup.isPending

  const onSubmit = handleSubmit(async (values) => {
    setSuccessMessage(null)
    updateGroup.reset()

    try {
      await updateGroup.mutateAsync({
        groupId: group.id,
        payload: {
          name: values.name.trim(),
          status: values.status,
          transactionPin: values.transactionPin,
        },
      })

      setSuccessMessage('Groupe mis à jour.')
      reset({ ...values, transactionPin: '' })
    } catch {
      return
    } finally {
      setValue('transactionPin', '')
    }
  })

  return (
    <Panel title="Modifier le groupe">
      <form className="space-y-4" onSubmit={onSubmit}>
        <FormField
          error={errors.name?.message}
          label="Nom du groupe"
          registration={register('name')}
        />
        <SelectField
          error={errors.status?.message}
          label="Statut"
          options={GROUP_STATUSES}
          registration={register('status')}
        />
        <FormField
          autoComplete="off"
          error={errors.transactionPin?.message}
          inputMode="numeric"
          label="PIN de transaction"
          registration={register('transactionPin')}
          type="password"
        />
        <MutationMessage error={updateGroup.error} success={successMessage} />
        <PrimaryButton disabled={isSaving}>
          {isSaving ? 'Mise à jour' : 'Mettre à jour'}
        </PrimaryButton>
      </form>
    </Panel>
  )
}

function AddMemberForm({
  groupId,
  onCancel,
}: {
  groupId: string
  onCancel: () => void
}) {
  const addMember = useAddRemoteAgentGroupMember()
  const [search, setSearch] = useState('')
  const [selectedAgent, setSelectedAgent] = useState<RemoteEligibleAgent | null>(
    null,
  )
  const [useManualMembershipId, setUseManualMembershipId] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const eligibleAgentsQuery = useEligibleRemoteAgents(groupId, search, 20, true)
  const eligibleAgents = eligibleAgentsQuery.data ?? []
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<AddMemberFormValues>({
    resolver: zodResolver(addMemberSchema),
    defaultValues: {
      selectedMembershipId: '',
      manualMembershipId: '',
      role: 'agent',
      permissions: ['remote_payout:view'],
      transactionPin: '',
    },
  })
  const isSaving = isSubmitting || addMember.isPending

  const onSubmit = handleSubmit(async (values) => {
    const useManual =
      useManualMembershipId && Boolean(values.manualMembershipId?.trim())
    const payload = buildRemoteAgentMemberPayload({
      manualMembershipId: values.manualMembershipId ?? '',
      permissions: values.permissions,
      role: values.role,
      selectedAgent,
      transactionPin: values.transactionPin,
      useManualMembershipId: useManual,
    })

    setSuccessMessage(null)
    setFormError(null)
    addMember.reset()

    if (!payload) {
      setFormError(
        useManualMembershipId
          ? 'Saisissez une référence membre interne valide ou sélectionnez un employé.'
          : 'Sélectionnez un employé éligible.',
      )
      setValue('transactionPin', '')

      return
    }

    if (!useManual && selectedAgent?.isAlreadyInGroup) {
      setFormError('Cet employé est déjà membre actif du groupe.')
      setValue('transactionPin', '')

      return
    }

    try {
      await addMember.mutateAsync({
        groupId,
        payload,
      })

      setSuccessMessage('Agent ajouté au groupe.')
      setSelectedAgent(null)
      setSearch('')
      reset({
        selectedMembershipId: '',
        manualMembershipId: '',
        role: 'agent',
        permissions: ['remote_payout:view'],
        transactionPin: '',
      })
    } catch {
      return
    } finally {
      setValue('transactionPin', '')
    }
  })

  return (
    <Panel
      action={
        <button
          className="h-8 rounded border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
          onClick={onCancel}
          type="button"
        >
          Fermer
        </button>
      }
      title="Ajouter un agent existant"
    >
      <form className="space-y-4" onSubmit={onSubmit}>
        <input type="hidden" {...register('selectedMembershipId')} />
        <div>
          <label
            className="block text-sm font-medium text-slate-700"
            htmlFor="eligible-agent-search"
          >
            Rechercher un employé
          </label>
          <input
            className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
            id="eligible-agent-search"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Nom ou adresse e-mail"
            type="search"
            value={search}
          />
        </div>

        <EligibleAgentSelector
          agents={eligibleAgents}
          error={eligibleAgentsQuery.error}
          isLoading={eligibleAgentsQuery.isLoading}
          onSelect={(agent) => {
            setSelectedAgent(agent)
            setFormError(null)
            setValue('selectedMembershipId', agent.membershipId, {
              shouldDirty: true,
              shouldValidate: true,
            })
          }}
          selectedAgent={selectedAgent}
        />

        <SelectField
          error={errors.role?.message}
          label="Rôle"
          options={MEMBER_ROLES}
          registration={register('role')}
        />
        <PermissionCheckboxes
          error={errors.permissions?.message}
          registration={register('permissions')}
        />
        <details
          className="rounded border border-slate-200 bg-slate-50 p-3"
          onToggle={(event) =>
            setUseManualMembershipId(event.currentTarget.open)
          }
        >
          <summary className="cursor-pointer text-sm font-medium text-slate-700">
            {getManualMembershipFallbackLabel()}
          </summary>
          <div className="mt-3 space-y-3">
            <InfoBox>
              Option réservée au support : utilisez cette saisie uniquement si
              un administrateur vous fournit la référence membre interne.
            </InfoBox>
            <FormField
              error={errors.manualMembershipId?.message}
              label="Référence membre interne"
              registration={register('manualMembershipId')}
            />
          </div>
        </details>
        <FormField
          autoComplete="off"
          error={errors.transactionPin?.message}
          inputMode="numeric"
          label="PIN de transaction"
          registration={register('transactionPin')}
          type="password"
        />
        {formError ? (
          <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        ) : null}
        <MutationMessage error={addMember.error} success={successMessage} />
        <PrimaryButton disabled={isSaving}>
          {isSaving ? 'Ajout' : 'Ajouter au groupe'}
        </PrimaryButton>
      </form>
    </Panel>
  )
}

function EligibleAgentSelector({
  agents,
  error,
  isLoading,
  onSelect,
  selectedAgent,
}: {
  agents: RemoteEligibleAgent[]
  error: unknown
  isLoading: boolean
  onSelect: (agent: RemoteEligibleAgent) => void
  selectedAgent: RemoteEligibleAgent | null
}) {
  if (isLoading) {
    return (
      <InlineState title="Recherche">
        Chargement des employés éligibles.
      </InlineState>
    )
  }

  if (error) {
    return (
      <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
        {getErrorMessage(error)}
      </p>
    )
  }

  if (agents.length === 0) {
    return <EligibleAgentEmptyState />
  }

  return (
    <div className="space-y-2">
      {agents.map((agent) => {
        const identity = getEligibleAgentVisibleIdentity(agent)
        const groupStatusLabel = getEligibleAgentGroupStatusLabel(agent)
        const isSelected =
          selectedAgent?.membershipId === agent.membershipId
        const isDisabled = agent.groupMemberStatus === 'active'

        return (
          <button
            className={[
              'w-full rounded border px-3 py-3 text-left transition',
              isSelected
                ? 'border-slate-950 bg-slate-100'
                : 'border-slate-200 bg-white hover:bg-slate-50',
              isDisabled ? 'cursor-not-allowed opacity-60' : '',
            ].join(' ')}
            disabled={isDisabled}
            key={agent.membershipId}
            onClick={() => onSelect(agent)}
            type="button"
          >
            <span className="block text-sm font-medium text-slate-950">
              {identity.primary}
            </span>
            {identity.secondary ? (
              <span className="mt-0.5 block text-sm text-slate-600">
                {identity.secondary}
              </span>
            ) : null}
            <span className="mt-2 flex flex-wrap gap-2 text-xs text-slate-500">
              <Badge>{formatStatus(agent.status)}</Badge>
              <Badge>{agent.currency}</Badge>
              {groupStatusLabel ? <Badge>{groupStatusLabel}</Badge> : null}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function EligibleAgentEmptyState() {
  return (
    <div className="rounded border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
      <p className="font-medium text-slate-950">
        Aucun employé éligible trouvé.
      </p>
      <div className="mt-3">
        <Link
          className="inline-flex h-9 items-center rounded border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
          to="/app/company/invitations"
        >
          Inviter un nouvel agent
        </Link>
      </div>
      <p className="mt-3 text-slate-600">
        Invitez l’employé à rejoindre l’entreprise, puis ajoutez-le au groupe.
      </p>
    </div>
  )
}

type UpdateMemberFormProps = {
  groupId: string
  member: RemoteAgentGroupMember
  onClose: () => void
}

function UpdateMemberForm({ groupId, member, onClose }: UpdateMemberFormProps) {
  const updateMember = useUpdateRemoteAgentGroupMember()
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<UpdateMemberFormValues>({
    resolver: zodResolver(updateMemberSchema),
    defaultValues: {
      role: member.role,
      permissions: member.permissions,
      status: member.status,
      transactionPin: '',
    },
  })
  const isSaving = isSubmitting || updateMember.isPending

  const onSubmit = handleSubmit(async (values) => {
    setSuccessMessage(null)
    updateMember.reset()

    try {
      await updateMember.mutateAsync({
        groupId,
        membershipId: member.membership,
        payload: {
          role: values.role,
          permissions: values.permissions,
          status: values.status,
          transactionPin: values.transactionPin,
        },
      })

      setSuccessMessage('Membre mis à jour.')
      reset({ ...values, transactionPin: '' })
    } catch {
      return
    } finally {
      setValue('transactionPin', '')
    }
  })

  return (
    <Panel
      action={
        <button
          className="h-8 rounded border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
          onClick={onClose}
          type="button"
        >
          Fermer
        </button>
      }
      title={`Modifier ${getMemberDisplayName(member)}`}
    >
      <form className="space-y-4" onSubmit={onSubmit}>
        <SelectField
          error={errors.role?.message}
          label="Rôle"
          options={MEMBER_ROLES}
          registration={register('role')}
        />
        <SelectField
          error={errors.status?.message}
          label="Statut"
          options={MEMBER_STATUSES}
          registration={register('status')}
        />
        <PermissionCheckboxes
          error={errors.permissions?.message}
          registration={register('permissions')}
        />
        <FormField
          autoComplete="off"
          error={errors.transactionPin?.message}
          inputMode="numeric"
          label="PIN de transaction"
          registration={register('transactionPin')}
          type="password"
        />
        <MutationMessage error={updateMember.error} success={successMessage} />
        <PrimaryButton disabled={isSaving}>
          {isSaving ? 'Mise à jour' : 'Mettre à jour le membre'}
        </PrimaryButton>
      </form>
    </Panel>
  )
}

function AmountPreview({ amount, balance }: { amount: string; balance?: number }) {
  const value = parseFcfaAmountInput(amount).amount
  if (!value) return null
  const exceeds = balance !== undefined && value > balance
  return (
    <p className="ra-amount-preview" data-over={exceeds} role="status">
      {formatMoney(value)}{exceeds && ' · Montant supérieur au solde affiché.'}
    </p>
  )
}

function CashContext({ groups, selectedId, deposit = false }: {
  groups: RemoteAgentGroup[]
  selectedId: string
  deposit?: boolean
}) {
  const group = groups.find(item => item.id === selectedId)
  return (
    <div className="ra-context">
      <div className="ra-metric">
        <h2><span><Wallet /></span>{group?.name ?? 'Caisse du groupe'}</h2>
        <strong>{group ? formatMoney(group.balance) : '—'}</strong>
      </div>
      <p>{deposit
        ? 'Vérifiez le groupe et le montant du dépôt avant de créditer la caisse.'
        : 'La création d’un ordre ne bloque pas les fonds. Le solde est vérifié à la création et au paiement.'}</p>
    </div>
  )
}

function CreatePayoutSection({ groups, submissionScope }: {
  groups: RemoteAgentGroup[]
  submissionScope: string
}) {
  const submission = useAgentSubmission(submissionScope, 'remote-payout')
  const createPayout = useCreateRemoteAgentPayout()
  const [recovered, setRecovered] = useState<RemoteAgentPayout | null>(null)
  const [secureResult, setSecureResult] = useState<ReturnType<
    typeof buildCreatePayoutResult
  > | null>(null)
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  const {
    control,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<CreatePayoutFormValues>({
    resolver: zodResolver(createPayoutSchema),
    defaultValues: {
      assignedAgentGroupId: '',
      amount: '',
      beneficiaryName: '',
      beneficiaryPhone: '',
      note: '',
      transactionPin: '',
    },
  })
  const orderAmount = useWatch({ control, name: 'amount' })
  const selectedGroupId =
    useWatch({ control, name: 'assignedAgentGroupId' }) ?? ''
  const activeGroups = useMemo(() => getActiveRemoteAgentGroups(groups), [groups])
  const selectedGroup = activeGroups.find(group => group.id === selectedGroupId)
  const isSaving = isSubmitting || createPayout.isPending

  useEffect(() => {
    const nextGroupId = getAutoSelectedRemoteAgentGroupId({
      groups: activeGroups,
      selectedGroupId,
    })

    if (nextGroupId !== selectedGroupId) {
      setValue('assignedAgentGroupId', nextGroupId, {
        shouldDirty: false,
        shouldValidate: Boolean(selectedGroupId),
      })
    }
  }, [activeGroups, selectedGroupId, setValue])

  const onSubmit = handleSubmit(async (values) => {
    setSecureResult(null)
    setRecovered(null)
    setCopied(false)
    setCopyFailed(false)
    createPayout.reset()

    try {
      const parsedAmount = parseFcfaAmountInput(values.amount)

      if (parsedAmount.amount === null) {
        return
      }

      const details = {
        assignedAgentGroupId: values.assignedAgentGroupId,
        amount: parsedAmount.amount,
        currency: 'FCFA' as const,
        beneficiaryName: values.beneficiaryName.trim(),
        beneficiaryPhone: toOptionalString(values.beneficiaryPhone),
        note: toOptionalString(values.note),
      }
      const response = await submission.run(details, idempotencyKey =>
        createPayout.mutateAsync({ ...details, transactionPin: values.transactionPin, idempotencyKey }),
      )
      if (!response) return
      if (response.beneficiaryCode) setSecureResult(buildCreatePayoutResult(response))
      else setRecovered(response.payout)
      reset({
        assignedAgentGroupId: getAutoSelectedRemoteAgentGroupId({
          groups: activeGroups,
          selectedGroupId: '',
        }),
        amount: '',
        beneficiaryName: '',
        beneficiaryPhone: '',
        note: '',
        transactionPin: '',
      })
    } finally {
      setValue('transactionPin', '')
    }
  })

  async function handleCopyCode() {
    if (!secureResult?.beneficiaryCode) {
      return
    }

    try {
      await navigator.clipboard.writeText(secureResult.beneficiaryCode)
      setCopied(true)
      setCopyFailed(false)
    } catch {
      setCopied(false)
      setCopyFailed(true)
    }
  }

  return (
    <Panel title="Créer un ordre de paiement">
      <CashContext groups={activeGroups} selectedId={selectedGroupId} />
      {activeGroups.length === 0 && <p>Créez ou activez un groupe avant de saisir un ordre.</p>}
      <form className="ra-money-form" onSubmit={onSubmit}>
        <SelectField
          error={errors.assignedAgentGroupId?.message}
          label="Groupe d’agents"
          options={activeGroups.map((group) => ({
            label: group.name,
            value: group.id,
          }))}
          placeholder="Sélectionner un groupe"
          registration={register('assignedAgentGroupId')}
        />
        <div>
          <FormField
            error={errors.amount?.message}
            inputMode="numeric"
            label="Montant en FCFA"
            registration={register('amount')}
          />
          <AmountPreview amount={orderAmount} balance={selectedGroup?.balance} />
        </div>
        <FormField
          error={errors.beneficiaryName?.message}
          label="Nom du bénéficiaire"
          registration={register('beneficiaryName')}
        />
        <FormField
          error={errors.beneficiaryPhone?.message}
          label="Téléphone du bénéficiaire (facultatif)"
          registration={register('beneficiaryPhone')}
        />
        <TextAreaField
          error={errors.note?.message}
          label="Note (facultative)"
          registration={register('note')}
        />
        <FormField
          autoComplete="off"
          error={errors.transactionPin?.message}
          inputMode="numeric"
          label="PIN de transaction"
          registration={register('transactionPin')}
          type="password"
        />
        {submission.notice(isSaving)}
        {isDefiniteRejection(createPayout.error) && <MutationMessage error={createPayout.error} />}
        {recovered && (
          <div role="status" className="ra-retry bg-amber-50">
            <p><strong>Ordre retrouvé · {recovered.payoutCode}</strong> <StatusBadge status={recovered.status} /></p>
            <p>{recovered.beneficiaryName} · {formatMoney(recovered.amount)}</p>
            <p>Le code bénéficiaire est affiché uniquement à la création.</p>
            {recovered.status === 'pending' && (
              <p>Si le code a été perdu, vérifiez cet ordre et annulez-le avant d’en créer un autre.</p>
            )}
            <Link to="/app/remote-agent-payout?tab=payouts">Consulter les ordres</Link>
          </div>
        )}
        {secureResult ? (
          <div role="status" className="ra-code rounded border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="font-semibold">
              Référence du paiement : {secureResult.payoutCode}
            </p>
            <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Code bénéficiaire
            </p>
            <div className="mt-1 flex flex-col gap-3 sm:flex-row sm:items-center">
              <code className="rounded bg-white px-3 py-2 text-lg font-semibold text-slate-950 ring-1 ring-emerald-200">
                {secureResult.beneficiaryCode}
              </code>
              <button
                className="h-9 rounded bg-emerald-700 px-3 text-sm font-medium text-white transition hover:bg-emerald-800"
                onClick={() => void handleCopyCode()}
                type="button"
              >
                {copied ? 'Copié' : 'Copier'}
              </button>
              <button
                className="h-9 rounded border border-emerald-300 px-3 text-sm font-medium text-emerald-800 transition hover:bg-emerald-100"
                onClick={() => setSecureResult(null)}
                type="button"
              >
                J'ai partagé ce code
              </button>
            </div>
            {copyFailed && <p role="alert">Copie indisponible. Sélectionnez le code pour le copier manuellement.</p>}
            <p className="mt-3 font-medium">
              Le solde du groupe sera vérifié à nouveau et débité lors du paiement.{' '}
              {secureResult.warning} Partagez-le avec le bénéficiaire de façon
              sécurisée.
            </p>
          </div>
        ) : null}
        <PrimaryButton disabled={isSaving || activeGroups.length === 0}>
          {isSaving ? 'Envoi…' : submission.retrying ? 'Reprendre l’ordre' : 'Créer l’ordre'}
        </PrimaryButton>
      </form>
    </Panel>
  )
}

function PayoutsSection({ groups, managerMode }: {
  groups: RemoteAgentGroup[]
  managerMode: boolean
}) {
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<RemotePayoutStatus | ''>('')
  const { data, isLoading, error, refetch } = useRemoteAgentPayouts({
    page, limit: 12, status: status || undefined,
  })
  const payouts = data?.data ?? EMPTY_PAYOUTS
  const pages = data?.pagination?.pages ?? Math.ceil((data?.pagination?.total ?? 0) / 12)
  const onRefresh = () => void refetch()
  const [cancelingPayoutCode, setCancelingPayoutCode] = useState<string | null>(
    null,
  )
  function changePage(next: number) {
    setCancelingPayoutCode(null)
    setPage(next)
  }
  const groupNames = useMemo(
    () => new Map(groups.map((group) => [group.id, group.name])),
    [groups],
  )
  const memberNames = useMemo(
    () => buildRemoteAgentMemberNameMap(groups),
    [groups],
  )

  return (
    <Panel
      action={
        <button
          className="h-9 rounded border border-slate-300 px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
          disabled={isLoading}
          onClick={onRefresh}
          type="button"
        >
          Actualiser
        </button>
      }
      title={managerMode ? 'Ordres de paiement' : 'Mes paiements'}
    >
      <div className="ra-split ra-filter">
        <select aria-label="Statut des ordres" value={status}
          onChange={event => {
            setStatus(event.target.value as RemotePayoutStatus | '')
            changePage(1)
          }}>
          <option value="">Tous les statuts</option>
          <option value="pending">En attente</option>
          <option value="paid">Payés</option>
          <option value="canceled">Annulés</option>
        </select>
        {(page > 1 || pages > 1) && <div className="ra-pager">
          <button type="button" disabled={page <= 1} onClick={() => changePage(page - 1)}>Précédent</button>
          <span>{page <= pages ? `${page} / ${pages}` : `Page ${page}`}</span>
          <button type="button" disabled={page >= pages} onClick={() => changePage(page + 1)}>Suivant</button>
        </div>}
      </div>
      {isLoading ? (
        <InlineState title="Chargement">
          Chargement des paiements des agents.
        </InlineState>
      ) : null}

      {error ? (
        <InlineState title="Historique indisponible">
          {isAccessDenied(error)
            ? "Vous n'avez pas accès à cet historique."
            : getErrorMessage(error)}
        </InlineState>
      ) : null}

      {!isLoading && !error && payouts.length === 0 ? (
        <InlineState title="Aucun ordre">
          {page > 1 ? 'Revenez à la page précédente.' : 'Aucun ordre ne correspond à cette sélection.'}
        </InlineState>
      ) : null}

      {!isLoading && !error && payouts.length > 0 ? (
        <div className="ra-orders">
          {payouts.map((payout) => (
            <article
              className="rounded border border-slate-200 bg-white p-4 text-sm shadow-sm"
              key={payout.id}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-slate-950">{payout.payoutCode}</p>
                  <p className="text-slate-600">{payout.beneficiaryName}</p>
                </div>
                <StatusBadge status={payout.status} />
              </div>
              <dl className="mt-3 grid gap-2">
                <Detail label="Montant" value={formatMoney(payout.amount, payout.currency)} />
                <Detail
                  label="Groupe"
                  value={groupNames.get(payout.assignedAgentGroup) ?? 'Groupe non chargé'}
                />
                <Detail label="Code" value={`****${payout.beneficiaryCodeLast4}`} />
                <Detail
                  label="Payé par"
                  value={getRemoteAgentPayoutPaidByLabel(payout, memberNames)}
                />
                <Detail label="Créé le" value={formatDate(payout.createdAt)} />
                {payout.paidAt && <Detail label="Payé le" value={formatDate(payout.paidAt)} />}
                {payout.canceledAt && <Detail label="Annulé le" value={formatDate(payout.canceledAt)} />}
              </dl>
              {managerMode && payout.status === 'pending' ? (
                <div className="mt-3">
                  {cancelingPayoutCode === payout.payoutCode ? (
                    <CancelPayoutForm
                      onCancel={() => setCancelingPayoutCode(null)}
                      payoutCode={payout.payoutCode}
                    />
                  ) : (
                    <button
                      className="h-8 rounded border border-red-300 px-3 text-xs font-medium text-red-700 transition hover:bg-red-50"
                      onClick={() => setCancelingPayoutCode(payout.payoutCode)}
                      type="button"
                    >
                      Annuler
                    </button>
                  )}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      ) : null}
    </Panel>
  )
}

function RemoteAgentActivitySection({
  error,
  isLoading,
  onRefresh,
  operations,
}: {
  error: unknown
  isLoading: boolean
  onRefresh: () => void
  operations: RemoteAgentOperation[]
}) {
  const rows = operations.map(buildRemoteAgentOperationDisplayRow)

  return (
    <Panel
      action={
        <button
          className="h-9 rounded border border-slate-300 px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
          disabled={isLoading}
          onClick={onRefresh}
          type="button"
        >
          Actualiser
        </button>
      }
      title="Activité"
    >
      <p className="mb-4 text-sm text-slate-600">
        Les 50 dernières opérations. <Link to="/app/operations">Consulter tout l’historique</Link>
      </p>
      {isLoading ? (
        <InlineState title="Chargement">
          Chargement de l’activité des groupes d’agents.
        </InlineState>
      ) : null}
      {error ? (
        <InlineState title="Activité indisponible">
          {getErrorMessage(error)}
        </InlineState>
      ) : null}
      {!isLoading && !error && rows.length === 0 ? (
        <InlineState title="Aucune activité">
          Les opérations auditées apparaîtront ici.
        </InlineState>
      ) : null}
      {!isLoading && !error && rows.length > 0 ? (
        <div className="grid gap-3">
          {rows.map((row) => (
            <article
              className="rounded border border-slate-200 bg-white p-4 text-sm shadow-sm"
              key={`${row.referenceLabel}-${row.dateLabel}-${row.typeLabel}`}
            >
              <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
                <div>
                  <p className="font-semibold text-slate-950">{row.typeLabel}</p>
                  <p className="text-slate-600">{row.dateLabel}</p>
                </div>
                <p className="font-semibold text-slate-950">{row.amountLabel}</p>
              </div>
              <dl className="mt-3 grid gap-2 md:grid-cols-3">
                <Detail label="Référence" value={row.referenceLabel} />
                <Detail label="Groupe" value={row.groupLabel} />
                <Detail label="Acteur" value={row.actorLabel} />
                <Detail label="Bénéficiaire" value={row.beneficiaryLabel} />
                <Detail label="Statut" value={row.statusLabel} />
              </dl>
            </article>
          ))}
        </div>
      ) : null}
    </Panel>
  )
}

function CancelPayoutForm({
  onCancel,
  payoutCode,
}: {
  onCancel: () => void
  payoutCode: string
}) {
  const cancelPayout = useCancelRemoteAgentPayout()
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<CancelPayoutFormValues>({
    resolver: zodResolver(cancelPayoutSchema),
    defaultValues: { reason: '', transactionPin: '' },
  })
  const isSaving = isSubmitting || cancelPayout.isPending

  const onSubmit = handleSubmit(async (values) => {
    if (!window.confirm('Confirmer l’annulation de ce paiement ?')) {
      return
    }

    setSuccessMessage(null)
    cancelPayout.reset()

    try {
      await cancelPayout.mutateAsync({
        payoutCode,
        payload: {
          reason: toOptionalString(values.reason),
          transactionPin: values.transactionPin,
        },
      })

      setSuccessMessage('Paiement annulé.')
      reset({ reason: '', transactionPin: '' })
    } catch {
      return
    } finally {
      setValue('transactionPin', '')
    }
  })

  return (
    <form className="ra-cancel space-y-2" onSubmit={onSubmit}>
      <FormField
        error={errors.reason?.message}
        label="Motif"
        registration={register('reason')}
      />
      <FormField
        autoComplete="off"
        error={errors.transactionPin?.message}
        inputMode="numeric"
        label="PIN"
        registration={register('transactionPin')}
        type="password"
      />
      <MutationMessage error={cancelPayout.error} success={successMessage} />
      <div className="flex gap-2">
        <PrimaryButton disabled={isSaving} size="sm">
          {isSaving ? 'Annulation' : 'Confirmer'}
        </PrimaryButton>
        <button
          className="h-8 rounded border border-slate-300 px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-100"
          onClick={onCancel}
          type="button"
        >
          Fermer
        </button>
      </div>
    </form>
  )
}

type AgentGroupsSectionProps = {
  activeMembershipId: string
  error: unknown
  groups: RemoteAgentGroup[]
  isLoading: boolean
  onRefresh: () => void
}

function AgentGroupsSection({
  activeMembershipId,
  error,
  groups,
  isLoading,
  onRefresh,
}: AgentGroupsSectionProps) {
  return (
    <Panel
      action={
        <button
          className="h-9 rounded border border-slate-300 px-3 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
          disabled={isLoading}
          onClick={onRefresh}
          type="button"
        >
          Actualiser
        </button>
      }
      title="Mes groupes"
    >
      {isLoading ? (
        <InlineState title="Chargement">
          Chargement de vos groupes actifs.
        </InlineState>
      ) : null}
      {error ? <AgentGroupsUnavailable error={error} /> : null}
      {!isLoading && !error && groups.length === 0 ? (
        <InlineState title="Aucun groupe actif">
          Vous n'êtes membre d'aucun groupe d'agents actif.
        </InlineState>
      ) : null}
      {!isLoading && !error && groups.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">
          {groups.map((group) => {
            const member = group.members.find(
              (entry) => entry.membership === activeMembershipId,
            )
            const currentRole = member?.role ?? group.currentMemberRole
            const currentPermissions =
              member?.permissions ?? group.currentMemberPermissions ?? []

            return (
              <div
                className="rounded border border-slate-200 bg-slate-50 p-4"
                key={group.id}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-slate-950">
                      {group.name}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Solde du groupe :{' '}
                      {formatMoney(group.balance, group.currency)}
                    </p>
                  </div>
                  <StatusBadge status={group.status} />
                </div>
                {currentRole || currentPermissions.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {currentRole ? <Badge>{formatRole(currentRole)}</Badge> : null}
                    {currentPermissions.map((permission) => (
                      <Badge key={permission}>
                        {formatPermissionLabel(permission)}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </Panel>
  )
}

function RecordDepositSection({
  submissionScope,
  capabilities,
  groupFetchError,
  groups,
  isGroupsLoading,
}: {
  submissionScope: string
  capabilities: ReturnType<typeof getAgentCapabilities>
  groupFetchError: unknown
  groups: RemoteAgentGroup[]
  isGroupsLoading: boolean
}) {
  if (isGroupsLoading) {
    return (
      <StateMessage title="Chargement">
        Vérification des permissions de dépôt.
      </StateMessage>
    )
  }

  if (groupFetchError) {
    return <AgentGroupsUnavailable error={groupFetchError} />
  }

  if (groups.length === 0) {
    return (
      <StateMessage title="Aucun groupe actif">
        Vous n'êtes membre d'aucun groupe d'agents actif.
      </StateMessage>
    )
  }

  if (!capabilities.canDeposit) {
    return (
      <StateMessage title="Dépôt indisponible">
        Vous n'avez pas la permission d'enregistrer un dépôt.
      </StateMessage>
    )
  }

  return <RecordDepositForm submissionScope={submissionScope} groups={capabilities.depositGroups} />
}

function RecordDepositForm({ groups, submissionScope }: {
  groups: RemoteAgentGroup[]
  submissionScope: string
}) {
  const submission = useAgentSubmission(submissionScope, 'agent-deposit')
  const recordDeposit = useRecordRemoteAgentGroupDeposit()
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const {
    control,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    reset,
    setValue,
  } = useForm<DepositFormValues>({
    resolver: zodResolver(depositSchema),
    defaultValues: {
      groupId: '',
      amount: '',
      method: 'cash',
      reference: '',
      note: '',
      transactionPin: '',
    },
  })
  const selectedGroupId = useWatch({ control, name: 'groupId' }) ?? ''
  const depositGroups = useMemo(
    () => getActiveRemoteAgentGroups(groups),
    [groups],
  )
  const isSaving = isSubmitting || recordDeposit.isPending

  useEffect(() => {
    const nextGroupId = getAutoSelectedRemoteAgentGroupId({
      groups: depositGroups,
      selectedGroupId,
    })

    if (nextGroupId !== selectedGroupId) {
      setValue('groupId', nextGroupId, {
        shouldDirty: false,
        shouldValidate: Boolean(selectedGroupId),
      })
    }
  }, [depositGroups, selectedGroupId, setValue])

  const onSubmit = handleSubmit(async (values) => {
    setSuccessMessage(null)
    recordDeposit.reset()

    try {
      const parsedAmount = parseFcfaAmountInput(values.amount)

      if (parsedAmount.amount === null) {
        return
      }

      const details = {
        amount: parsedAmount.amount,
        currency: 'FCFA' as const,
        method: values.method,
        reference: toOptionalString(values.reference),
        note: toOptionalString(values.note),
      }
      const groupId = values.groupId
      const deposit = await submission.run({ groupId, ...details }, idempotencyKey =>
        recordDeposit.mutateAsync({
          groupId,
          payload: { ...details, transactionPin: values.transactionPin, idempotencyKey },
        }),
      )
      if (!deposit) return

      setSuccessMessage(
        `Dépôt enregistré${deposit.operationCode ? ` (${deposit.operationCode})` : ''}.`,
      )
      reset({
        groupId: getAutoSelectedRemoteAgentGroupId({
          groups: depositGroups,
          selectedGroupId: '',
        }),
        amount: '',
        method: 'cash',
        reference: '',
        note: '',
        transactionPin: '',
      })
    } finally {
      setValue('transactionPin', '')
    }
  })

  return (
    <Panel title="Enregistrer un dépôt">
      <CashContext groups={depositGroups} selectedId={selectedGroupId} deposit />
      <form className="ra-money-form" onSubmit={onSubmit}>
        <SelectField
          error={errors.groupId?.message}
          label="Groupe"
          options={depositGroups.map((group) => ({
            label: group.name,
            value: group.id,
          }))}
          placeholder="Sélectionner un groupe"
          registration={register('groupId')}
        />
        <FormField
          error={errors.amount?.message}
          inputMode="numeric"
          label="Montant en FCFA"
          registration={register('amount')}
        />
        <SelectField
          error={errors.method?.message}
          label="Méthode"
          options={DEPOSIT_METHODS}
          registration={register('method')}
        />
        <FormField
          error={errors.reference?.message}
          label="Référence (facultative)"
          registration={register('reference')}
        />
        <TextAreaField
          error={errors.note?.message}
          label="Note (facultative)"
          registration={register('note')}
        />
        <FormField
          autoComplete="off"
          error={errors.transactionPin?.message}
          inputMode="numeric"
          label="PIN de transaction"
          registration={register('transactionPin')}
          type="password"
        />
        {submission.notice(isSaving)}
        <MutationMessage error={isDefiniteRejection(recordDeposit.error) ? recordDeposit.error : null} success={successMessage} />
        <PrimaryButton disabled={isSaving}>
          {isSaving ? 'Envoi…' : submission.retrying ? 'Reprendre le dépôt' : 'Enregistrer le dépôt'}
        </PrimaryButton>
      </form>
    </Panel>
  )
}

function PayBeneficiarySection({
  capabilities,
  groupFetchError,
  groups,
  isGroupsLoading,
}: {
  capabilities: ReturnType<typeof getAgentCapabilities>
  groupFetchError: unknown
  groups: RemoteAgentGroup[]
  isGroupsLoading: boolean
}) {
  if (isGroupsLoading) {
    return (
      <StateMessage title="Chargement">
        Vérification des permissions de paiement.
      </StateMessage>
    )
  }

  if (groupFetchError) {
    return <AgentGroupsUnavailable error={groupFetchError} />
  }

  if (!capabilities.canPay) {
    return (
      <StateMessage title="Paiement indisponible">
        Vous n'avez pas la permission de payer un bénéficiaire.
      </StateMessage>
    )
  }

  return <PayBeneficiaryForm groups={groups} />
}

function PayBeneficiaryForm({
  groups,
}: {
  groups: RemoteAgentGroup[]
}) {
  const lookupPayout = useLookupRemoteAgentPayout()
  const payPayout = usePayRemoteAgentPayout()
  const groupNames = useMemo(
    () => new Map(groups.map((group) => [group.id, group.name])),
    [groups],
  )
  const [beneficiaryCode, setBeneficiaryCode] = useState('')
  const [lookupResult, setLookupResult] = useState<RemoteAgentPayout | null>(
    null,
  )
  const [paymentResult, setPaymentResult] = useState<RemoteAgentPayout | null>(
    null,
  )
  const lookupForm = useForm<LookupFormValues>({
    resolver: zodResolver(lookupSchema),
    defaultValues: { beneficiaryCode: '' },
  })
  const payForm = useForm<PayFormValues>({
    resolver: zodResolver(paySchema),
    defaultValues: { transactionPin: '' },
  })

  const lookingUp = lookupForm.formState.isSubmitting || lookupPayout.isPending
  const paying = payForm.formState.isSubmitting || payPayout.isPending

  function clearReview() {
    setLookupResult(null)
    setPaymentResult(null)
    setBeneficiaryCode('')
    payForm.reset({ transactionPin: '' })
    lookupPayout.reset()
    payPayout.reset()
  }

  const onLookup = lookupForm.handleSubmit(async (values) => {
    if (paying || lookingUp) return
    clearReview()
    setBeneficiaryCode(values.beneficiaryCode.trim())

    try {
      const payout = await lookupPayout.mutateAsync({
        beneficiaryCode: values.beneficiaryCode.trim(),
      })

      setLookupResult(payout)
    } catch {
      return
    }
  })

  const onPay = payForm.handleSubmit(async (values) => {
    const payoutToPay = lookupResult

    if (
      paying || lookingUp ||
      lookupForm.getValues('beneficiaryCode').trim() !== beneficiaryCode ||
      !canSubmitBeneficiaryPayment({
        beneficiaryCode,
        lookupPayout: payoutToPay,
        transactionPin: values.transactionPin,
      }) ||
      !payoutToPay
    ) {
      return
    }

    const summary = formatMoney(payoutToPay.amount, payoutToPay.currency)
    if (!window.confirm(`Confirmer le paiement de ${summary} à ${payoutToPay.beneficiaryName} ?`)) {
      payForm.reset({ transactionPin: '' })
      return
    }

    payPayout.reset()

    try {
      const payout = await payPayout.mutateAsync({
        payoutCode: payoutToPay.payoutCode,
        payload: {
          beneficiaryCode,
          transactionPin: values.transactionPin,
          paymentIdempotencyKey: createIdempotencyKey('agent-pay'),
        },
      })

      setPaymentResult(payout)
      setLookupResult(null)
      setBeneficiaryCode('')
      lookupForm.reset({ beneficiaryCode: '' })
      payForm.reset({ transactionPin: '' })
    } catch {
      return
    } finally {
      payForm.setValue('transactionPin', '')
    }
  })

  return (
    <div className="ra-payment">
      <Panel title="Rechercher un ordre">
        <form className="space-y-4" onSubmit={onLookup}>
          <p className="ra-note">Saisissez le code communiqué par le bénéficiaire.</p>
          <FormField
            autoComplete="off"
            readOnly={lookingUp || paying}
            error={lookupForm.formState.errors.beneficiaryCode?.message}
            label="Code bénéficiaire"
            registration={lookupForm.register('beneficiaryCode', { onChange: clearReview })}
          />
          {lookupPayout.isError && <p role="alert" className="text-red-700">{getGenericLookupErrorMessage()}</p>}
          <PrimaryButton disabled={lookingUp || paying}>
            <Search size={16} />{lookingUp ? 'Recherche…' : 'Rechercher'}
          </PrimaryButton>
        </form>
      </Panel>

      <Panel title={paymentResult ? 'Paiement effectué' : 'Payer un bénéficiaire'}>
        {paymentResult ? (
          <div role="status" className="ra-success">
            <CheckCircle2 size={24} />
            <strong>{formatMoney(paymentResult.amount)} · {paymentResult.beneficiaryName}</strong>
            <p>Référence du paiement · {paymentResult.payoutCode}</p>
          </div>
        ) : lookupResult ? (
          <form className="space-y-4" onSubmit={onPay}>
            <div className="ra-metric">
              <h2><span><Banknote /></span>Montant à payer</h2>
              <strong>{formatMoney(lookupResult.amount, lookupResult.currency)}</strong>
            </div>
            <dl>
              <Detail label="Bénéficiaire" value={lookupResult.beneficiaryName} />
              <Detail label="Référence" value={lookupResult.payoutCode} />
              <Detail label="Groupe" value={groupNames.get(lookupResult.assignedAgentGroup) ?? 'Groupe autorisé'} />
            </dl>
            <InfoBox>Attendez la confirmation du paiement avant de remettre les fonds.</InfoBox>
            {lookupResult.status === 'pending' ? (
              <>
                <FormField
                  autoComplete="off"
                  error={payForm.formState.errors.transactionPin?.message}
                  inputMode="numeric"
                  label="PIN de transaction"
                  registration={payForm.register('transactionPin')}
                  type="password"
                />
                <MutationMessage error={payPayout.error} />
                <PrimaryButton disabled={lookingUp || paying}>
                  <LockKeyhole size={16} />{paying ? 'Paiement…' : 'Confirmer le paiement'}
                </PrimaryButton>
              </>
            ) : <StatusBadge status={lookupResult.status} />}
          </form>
        ) : (
          <div className="ra-empty">
            <LockKeyhole size={24} />
            <strong>En attente du code</strong>
            <p>Vérifiez le montant, le groupe et le bénéficiaire avant de saisir votre PIN.</p>
          </div>
        )}
      </Panel>
    </div>
  )
}

function AgentGroupsUnavailable({ error }: { error: unknown }) {
  return (
    <StateMessage title="Groupes indisponibles">
      {getErrorMessage(error)}
    </StateMessage>
  )
}

type TabListProps = {
  activeTab: string
  onTabChange: (tab: string) => void
  tabs: Array<{ label: string; value: string }>
}

function TabList({ activeTab, onTabChange, tabs }: TabListProps) {
  return (
    <nav className="ra-tabs" aria-label="Actions des agents">
      {tabs.map(({ value, label }) => {
        const Icon = {
          overview: LayoutGrid, groups: Users, 'my-groups': Users,
          'create-payout': ArrowUpRight, 'record-deposit': ArrowDownToLine,
          'pay-beneficiary': Banknote, payouts: Banknote, activity: History, history: History,
        }[value] ?? Banknote
        return (
          <button key={value} aria-pressed={activeTab === value}
            onClick={() => onTabChange(value)} type="button">
            <Icon size={16} />{label}
          </button>
        )
      })}
    </nav>
  )
}

function Panel({
  action,
  children,
  title,
}: {
  action?: ReactNode
  children: ReactNode
  title: string
}) {
  return (
    <section className="ra-panel rounded border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <h2 className="font-semibold text-slate-950">{title}</h2>
        {action}
      </div>
      <div className="p-4">{children}</div>
    </section>
  )
}

function MetricCard({ label, value, icon }: { label: string; value: string; icon?: ReactNode }) {
  return (
    <div className="ra-metric">
      <h2>{icon && <span>{icon}</span>}{label}</h2>
      <strong>{value}</strong>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 py-1">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-950">{value}</dd>
    </div>
  )
}

function FormField({
  readOnly,
  autoComplete,
  error,
  inputMode,
  label,
  registration,
  type = 'text',
}: {
  readOnly?: boolean
  autoComplete?: string
  error?: string
  inputMode?: 'decimal' | 'numeric'
  label: string
  registration: UseFormRegisterReturn
  type?: 'number' | 'password' | 'text'
}) {
  const id = useId()

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <input
        readOnly={readOnly}
        autoComplete={autoComplete}
        className="mt-1 h-10 w-full rounded border border-slate-300 px-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? id + '-error' : undefined}
        id={id}
        inputMode={inputMode}
        min={type === 'number' ? '0' : undefined}
        step={type === 'number' ? '0.01' : undefined}
        type={type}
        {...registration}
      />
      {error ? <p id={id + '-error'} className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  )
}

function SelectField<T extends string>({
  error,
  label,
  options,
  placeholder,
  registration,
}: {
  error?: string
  label: string
  options: readonly (T | { label: string; value: T })[]
  placeholder?: string
  registration: UseFormRegisterReturn
}) {
  const id = useId()

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <select
        className="mt-1 h-10 w-full rounded border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-sm outline-none transition focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? id + '-error' : undefined}
        id={id}
        {...registration}
      >
        {placeholder ? <option value="">{placeholder}</option> : null}
        {options.map((option) => {
          const value = typeof option === 'string' ? option : option.value
          const optionLabel =
            typeof option === 'string' ? formatOptionLabel(option) : option.label

          return (
            <option key={value} value={value}>
              {optionLabel}
            </option>
          )
        })}
      </select>
      {error ? <p id={id + '-error'} className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  )
}

function TextAreaField({
  error,
  label,
  registration,
}: {
  error?: string
  label: string
  registration: UseFormRegisterReturn
}) {
  const id = useId()

  return (
    <div>
      <label className="block text-sm font-medium text-slate-700" htmlFor={id}>
        {label}
      </label>
      <textarea
        className="mt-1 min-h-24 w-full rounded border border-slate-300 px-3 py-2 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-slate-950 focus:ring-2 focus:ring-slate-950/10"
        aria-invalid={Boolean(error)}
        aria-describedby={error ? id + '-error' : undefined}
        id={id}
        {...registration}
      />
      {error ? <p id={id + '-error'} className="mt-1 text-sm text-red-600">{error}</p> : null}
    </div>
  )
}

function PermissionCheckboxes({
  error,
  registration,
}: {
  error?: string
  registration: UseFormRegisterReturn
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium text-slate-700">Permissions</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {REMOTE_PAYOUT_PERMISSIONS.map((permission) => (
          <label
            className="flex items-center gap-2 rounded border border-slate-200 px-3 py-2 text-sm text-slate-700"
            key={permission}
          >
            <input
              className="h-4 w-4 rounded border-slate-300"
              type="checkbox"
              value={permission}
              {...registration}
            />
            {formatPermissionLabel(permission)}
          </label>
        ))}
      </div>
      {error ? <p className="mt-1 text-sm text-red-600">{error}</p> : null}
    </fieldset>
  )
}

function PrimaryButton({
  children,
  disabled,
  size = 'md',
}: {
  children: ReactNode
  disabled?: boolean
  size?: 'md' | 'sm'
}) {
  return (
    <button
      className={[
        'ra-primary rounded bg-slate-950 font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60',
        size === 'sm' ? 'h-8 px-3 text-xs' : 'h-10 px-4 text-sm',
      ].join(' ')}
      disabled={disabled}
      type="submit"
    >
      {children}
    </button>
  )
}

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex rounded bg-white px-2 py-1 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-200">
      {children}
    </span>
  )
}

function StatusBadge({
  status,
}: {
  status: RemoteAgentGroup['status'] | RemotePayoutStatus
}) {
  const styles: Record<string, string> = {
    active: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    inactive: 'bg-slate-100 text-slate-700 ring-slate-200',
    pending: 'bg-amber-50 text-amber-700 ring-amber-200',
    paid: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    canceled: 'bg-rose-50 text-rose-700 ring-rose-200',
  }

  return (
    <span
      className={[
        'ra-badge inline-flex rounded px-2 py-1 text-xs font-medium ring-1 ring-inset',
        styles[status],
      ].join(' ')}
    >
      {formatStatus(status)}
    </span>
  )
}

function InfoBox({ children }: { children: ReactNode }) {
  return (
    <p className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
      {children}
    </p>
  )
}

function MutationMessage({
  error,
  success,
}: {
  error?: unknown
  success?: string | null
}) {
  if (error) {
    const pinNotConfigured = isTransactionPinNotConfiguredError(error)

    return (
      <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
        {pinNotConfigured
          ? 'Vous devez configurer votre PIN de transaction avant de continuer.'
          : getErrorMessage(error)}
        {pinNotConfigured ? (
          <>
            {' '}
            <Link
              className="font-medium underline decoration-red-400 underline-offset-2 hover:text-red-900"
              to="/app/security/transaction-pin"
            >
              Configurer mon PIN
            </Link>
          </>
        ) : null}
      </p>
    )
  }

  if (success) {
    return (
      <p role="status" className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
        {success}
      </p>
    )
  }

  return null
}

function StateMessage({ children, title }: { children: ReactNode; title: string }) {
  return (
    <div className="rounded border border-slate-200 bg-white px-4 py-12 text-center shadow-sm">
      <h2 className="text-sm font-semibold text-slate-950">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

function InlineState({ children, title }: { children: ReactNode; title: string }) {
  return (
    <div className="px-4 py-8 text-center">
      <h3 className="text-sm font-semibold text-slate-950">{title}</h3>
      <p className="mt-2 text-sm text-slate-600">{children}</p>
    </div>
  )
}

function toOptionalString(value: string | undefined) {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

function formatMoney(amount: number, currency: 'FCFA' = 'FCFA') {
  if (currency === 'FCFA') {
    return formatFcfaAmount(amount)
  }

  return `${new Intl.NumberFormat('fr-FR', {
    maximumFractionDigits: 2,
  }).format(amount)} ${currency}`
}

function formatDate(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function formatStatus(status: string) {
  const labels: Record<string, string> = {
    active: 'Actif',
    inactive: 'Inactif',
    pending: 'En attente',
    paid: 'Payé',
    canceled: 'Annulé',
  }

  return labels[status] ?? status
}

function formatRole(role: string) {
  const labels: Record<string, string> = {
    agent: 'Agent',
    supervisor: 'Superviseur',
  }

  return labels[role] ?? role
}

function formatOptionLabel(value: string) {
  const labels: Record<string, string> = {
    active: 'Actif',
    inactive: 'Inactif',
    agent: 'Agent',
    supervisor: 'Superviseur',
    cash: 'Espèces',
    bank: 'Banque',
    mobile_money: 'Mobile money',
    other: 'Autre',
  }

  return labels[value] ?? value
}

function isAccessDenied(error: unknown) {
  return (
    error instanceof AppApiError &&
    (error.statusCode === 403 ||
      error.errorCode === 'REMOTE_AGENT_PAYOUT_ACCESS_DENIED')
  )
}

function getErrorMessage(error: unknown) {
  return getRemoteAgentPayoutErrorMessage(error)
}
