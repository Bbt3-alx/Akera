import { useReadQuery } from '../../shared/api/useReadQuery.ts'
import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { AppApiError } from '../../shared/api/types.ts'
import { useCompanyMutation } from '../../shared/api/useCompanyMutation.ts'

import { AUTH_ME_QUERY_KEY } from '../auth/hooks.ts'
import { useAuthStore } from '../auth/store.ts'
import { useCompaniesStore } from '../companies/store.ts'
import { invalidateCompanyDashboard } from '../dashboard/hooks.ts'
import {
  acceptInvitation,
  createInvitation,
  listCompanyInvitations,
  listMyInvitations,
  rejectInvitation,
  resolveInvitation,
  revokeInvitation,
} from './api.ts'
import type {
  CreateInvitationPayload,
  InvitationStatus,
} from './types.ts'

type ActiveCompanyId = string | null | undefined

export const invitationKeys = {
  companyAll: (activeCompanyId: ActiveCompanyId) =>
    ['companyInvitations', activeCompanyId] as const,
  companyLists: (activeCompanyId: ActiveCompanyId) =>
    [...invitationKeys.companyAll(activeCompanyId), 'list'] as const,
  companyList: (
    activeCompanyId: ActiveCompanyId,
    status?: InvitationStatus,
  ) => [...invitationKeys.companyLists(activeCompanyId), status ?? 'all'] as const,
  myAll: ['myInvitations'] as const,
  resolved: (credential: string) =>
    ['myInvitations', 'resolved', credential] as const,
}

export function useCompanyInvitations(
  status?: InvitationStatus,
  enabled = true,
  viewerMembershipId?: string,
) {
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useReadQuery({
    queryKey: [
      ...invitationKeys.companyList(activeCompanyId, status),
      ...(viewerMembershipId ? [viewerMembershipId] : []),
    ],
    queryFn: () => listCompanyInvitations(status),
    enabled: Boolean(activeCompanyId && enabled),
    refetchOnWindowFocus: 'always',
    refetchOnMount: 'always',
    refetchOnReconnect: 'always',
  })
}

export function useMyInvitations(refresh = false) {
  const accessToken = useAuthStore((state) => state.accessToken)

  return useReadQuery({
    queryKey: invitationKeys.myAll,
    queryFn: listMyInvitations,
    ...(refresh && { refetchOnWindowFocus: 'always' as const, refetchOnMount: 'always' as const }),
    enabled: Boolean(accessToken),
  })
}

export function useResolvedInvitation(credential: string, enabled = true) {
  return useReadQuery({
    queryKey: invitationKeys.resolved(credential),
    queryFn: () => resolveInvitation(credential),
    enabled: Boolean(credential && enabled),
    retry: false,
  })
}

export function useCreateInvitation() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: (payload: CreateInvitationPayload) => createInvitation(payload),
    onSuccess: async () => {
      await Promise.all([
        invalidateCompanyInvitationLists(queryClient, activeCompanyId),
        invalidateCompanyDashboard(queryClient, activeCompanyId),
      ])
    },
  })
}

function inboxActionOptions(queryClient: QueryClient) {
  return {
    // An acceptance may open a partner account. Never queue it until reconnect.
    networkMode: 'always' as const,
    retry: false,
    onError: async (error: Error) => {
      if (error instanceof AppApiError && error.errorCode === 'INVITATION_NOT_FOUND') {
        await queryClient.invalidateQueries({ queryKey: invitationKeys.myAll, exact: true })
      }
    },
  }
}

export function useAcceptInvitation() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useMutation({
    ...inboxActionOptions(queryClient),
    mutationFn: acceptInvitation,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: invitationKeys.myAll }),
        queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY }),
        invalidateCompanyDashboard(queryClient, activeCompanyId),
      ])
    },
  })
}

export function useRejectInvitation() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useMutation({
    ...inboxActionOptions(queryClient),
    mutationFn: rejectInvitation,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: invitationKeys.myAll }),
        invalidateCompanyDashboard(queryClient, activeCompanyId),
      ])
    },
  })
}

export function useRevokeInvitation() {
  const queryClient = useQueryClient()
  const activeCompanyId = useCompaniesStore((state) => state.activeCompanyId)

  return useCompanyMutation({
    mutationFn: revokeInvitation,
    // A rejection can mean the recipient already processed this invitation.
    // Reconcile on an uncertain response too, without repeating the command.
    onSettled: async () => {
      await Promise.all([
        invalidateCompanyInvitationLists(queryClient, activeCompanyId),
        invalidateCompanyDashboard(queryClient, activeCompanyId),
      ])
    },
  })
}

async function invalidateCompanyInvitationLists(
  queryClient: QueryClient,
  activeCompanyId: ActiveCompanyId,
) {
  if (!activeCompanyId) {
    return
  }

  await queryClient.invalidateQueries({
    queryKey: invitationKeys.companyLists(activeCompanyId),
  })
}
