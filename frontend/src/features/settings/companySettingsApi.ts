import { http } from '../../shared/api/http.ts'
import { AppApiError, type ApiResponse } from '../../shared/api/types.ts'
import type { AuthRole, Membership } from '../auth/types.ts'
import type { CompanyBusinessType, CompanyCurrency } from '../companies/types.ts'
import type { CompanyInvitation, CreateInvitationPayload, InvitationRole } from '../invitations/types.ts'

export type CompanyScope = Pick<Membership, 'companyName' | 'companyId' | 'membershipId'> & { userId: string }

export type Member = {
  id: string
  name: string
  reference: string
  role: AuthRole
  status: 'active' | 'suspended' | 'left'
  version: number
  groups: { name: string; role: 'agent' | 'supervisor'; permissions: string[] }[]
  permissions: string[]
  lastPayerGroups: string[]
  returnRequest?: {
    id: string
    status: 'pending' | 'approved' | 'refused' | 'cancelled'
    role: InvitationRole
    createdAt: string
  }
}

export type Directory = {
  companyId: string
  members: Member[]
  groupsWithoutPayer: string[]
}

export type CompanyProfile = {
  id: string
  version: number
  code: string
  name: string
  contact: string
  address: string
  businessType: CompanyBusinessType
  baseCurrency: CompanyCurrency
}

export type Invite = CompanyInvitation & { commandId?: string }
export type MemberAction = 'suspend' | 'reactivate' | 'approve-return' | 'refuse-return'

function unwrap<T>(response: ApiResponse<T>): T {
  if (response.success) return response.data
  throw new AppApiError({ ...response, statusCode: response.code ?? 0 })
}

function assertCompany(id: string, expected: string) {
  if (id !== expected) throw new AppApiError({
    statusCode: 403, message: 'Entreprise différente. Vérifiez votre sélection.',
  })
}

export async function getDirectory(companyId: string) {
  const data = unwrap(await http.get<never, ApiResponse<Directory>>('/memberships'))
  assertCompany(data.companyId, companyId)
  return data
}

export async function getProfile(companyId: string) {
  const data = unwrap(await http.get<never, ApiResponse<CompanyProfile>>('/memberships/company'))
  assertCompany(data.id, companyId)
  return data
}

export async function saveProfile(values: Pick<CompanyProfile, 'version' | 'name' | 'contact' | 'address'> & { commandId: string }, companyId: string) {
  const data = unwrap(await http.patch<never, ApiResponse<CompanyProfile>>('/memberships/company', values))
  assertCompany(data.id, companyId)
  return data
}

export async function sendInvitation(values: CreateInvitationPayload & { commandId: string }, companyId: string) {
  const data = unwrap(await http.post<never, ApiResponse<Invite>>('/company-invitations', values))
  assertCompany(typeof data.company === 'string' ? data.company : data.company.id, companyId)
  return data
}

export async function changeMember(member: Member, action: MemberAction, reason: string) {
  const commandId = crypto.randomUUID()
  const body = { commandId, version: member.version }
  const decision = action === 'suspend' ? { reason, lastPayerGroups: member.lastPayerGroups }
    : action === 'reactivate' ? { reason, acceptScope: true }
    : action === 'approve-return' ? { requestId: member.returnRequest?.id, acceptScope: true, role: member.returnRequest?.role }
    : { requestId: member.returnRequest?.id, reason }
  const result = unwrap(await http.post<never, ApiResponse<Pick<Member, 'id' | 'status' | 'version'> & { commandId: string }>>(
    '/memberships/' + encodeURIComponent(member.id) + '/' + action, { ...body, ...decision },
  ))
  if (result.id !== member.id || result.commandId !== commandId) {
    throw new AppApiError({ statusCode: 0, message: 'Réponse à vérifier.' })
  }
  return result
}

export function needsVerification(error: unknown) {
  return error instanceof Error && (!(error instanceof AppApiError) ||
    (error.statusCode === 0 && error.errorCode !== 'COMPANY_OPERATION_OFFLINE' &&
      error.errorCode !== 'COMPANY_CONTEXT_CHANGED') || error.statusCode === 408 || error.statusCode >= 500)
}

export function actionMessage(error: Error) {
  if (needsVerification(error)) return 'Résultat à vérifier. La réponse du serveur manque. Vérifiez l’état avant toute nouvelle tentative.'
  if (error instanceof AppApiError) {
    switch (error.errorCode) {
      case 'COMPANY_OPERATION_OFFLINE':
      case 'COMPANY_CONTEXT_CHANGED': return error.message
      case 'REASON_REQUIRED': return 'Indiquez un motif sans donnée confidentielle ni retour à la ligne.'
      case 'INVITATION_COMMAND_CONFLICT': return 'La demande précédente portait sur une autre invitation. Vérifiez les invitations.'
      case 'ACCESS_CHANGED': return 'Les droits ou les données ont changé. Vérifiez la situation avant de poursuivre.'
      case 'INVITATION_NOT_FOUND': return 'L’invitation n’est plus disponible. Actualisez la liste.'
      case 'MEMBERSHIP_ALREADY_EXISTS': return 'Ce compte possède déjà une adhésion. Utilisez la rubrique Membres.'
      case 'INVITATION_ALREADY_PENDING': return 'Une invitation est déjà en attente pour cette adresse.'
      case 'INVALID_INVITATION_EMAIL': return 'Saisissez une adresse e-mail valide.'
    }
    if (error.statusCode === 401) return 'Votre session doit être vérifiée. Reconnectez-vous.'
    if (error.statusCode === 403) return 'Vos droits ne permettent pas cette action.'
    if (error.statusCode === 404 || error.statusCode === 409) return 'Cette demande est en conflit avec les données actuelles. Vérifiez la liste avant de réessayer.'
    if (error.statusCode === 429) return 'Trop de demandes. Veuillez patienter avant de réessayer.'
  }
  return 'Vérifiez les informations saisies avant de réessayer.'
}
