import type { CompanyInvitation } from './types.ts'

export const INVITATION_ROLES = ['partner', 'employee'] as const

// Only the server can establish the link. Never infer a member from an address or a name.
export function linkedMember(invitation: CompanyInvitation) {
  const { member, membershipStatus, company, status, role } = invitation
  if (status !== 'accepted' || !member || typeof company === 'string' || !company?.name) return null
  if (member.role !== role || member.status !== membershipStatus ||
      (member.status !== 'active' && member.status !== 'suspended' && member.status !== 'left')) return null
  const prefix = role === 'partner' ? 'PT-' : 'EM-'
  if (!INVITATION_ROLES.includes(role) || !member.reference?.startsWith(prefix) ||
      !/^(EM|PT)(-[0-9A-F]{4}){4}$/.test(member.reference)) return null
  return { ...member, companyName: company.name }
}

export const STATUS_LABELS = {
  pending: 'En attente',
  accepted: 'Acceptée',
  rejected: 'Refusée',
  expired: 'Expirée',
  revoked: 'Révoquée',
}

export const DELIVERY_LABELS = {
  unknown: 'Envoi non confirmé',
  failed: 'Échec de l’envoi',
  not_sent: 'Courriel non envoyé',
  submitted: 'Transmis au service d’envoi',
}

export function membershipLabel(status: CompanyInvitation['membershipStatus']) {
  if (status === 'active') return 'Adhésion active'
  if (status === 'suspended') return 'Adhésion suspendue'
  if (status === 'left') return 'Départ enregistré'
  return 'Adhésion à vérifier'
}
