export type Permission = 'transfer' | 'rate' | 'advance' | 'repay' | 'order' | 'reports'

export type LocalMember = {
  id: string
  name: string
  email: string
  status: 'invited' | 'expired' | 'revoked' | 'active' | 'suspended'
  permissions: Permission[]
  invitedAt: string
  updatedAt: string
  acceptedAt?: string
  expiresAt?: string
  invitationCode?: string
  reason?: string
}

export type TeamView = { members: LocalMember[] }
