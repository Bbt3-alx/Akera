import type { ReactNode } from 'react'
import type { Transfer, Receipt, Advance, Incident, Refund, Payment } from './paymentTypes'
import type {
  Buyer,
  Exchange,
  Transit,
  Order,
  Movement,
  Adjustment,
  Priority,
  Reserves,
} from './treasuryTypes'

export type ManagerMember = {
  id: string
  userId?: string
  name: string
  email: string
  role: 'manager' | 'employee' | 'correspondent' | 'buyer'
  permissions: string[]
  status: 'active' | 'invited' | 'suspended' | 'left' | 'revoked'
  gnf: number
  rate?: number
  returnRequested?: boolean
  expiresAt?: string
  invitationCode?: string
}
export type Rules = { rate: number; roundGNF: number; roundFCFA: number; threshold: number }
export type AuditEntry = {
  id: string
  at: string
  actor: string
  userId: string
  action: string
  ref: string
  reason?: string
  changes?: Array<{ account: string; before: number; after: number; currency: string }>
}
export type ManagerState = {
  mobileMoney?: import('../mobileMoney/types').MobileData
  companyId: string
  companyName: string
  revision: number
  settings: Rules
  members: ManagerMember[]
  cash: Record<string, number>
  openingCash: Record<string, number>
  cost: number
  estimated: boolean
  transfers: Transfer[]
  receipts: Receipt[]
  advances: Advance[]
  incidents: Incident[]
  refunds: Refund[]
  payments: Payment[]
  exchanges: Exchange[]
  orders: Order[]
  transits: Transit[]
  movements: Movement[]
  buyers: Buyer[]
  adjustments: Adjustment[]
  priorities: Priority[]
  reserves: Reserves
  audit: AuditEntry[]
  checks: {
    at: string
    id: string
    actor: string
    issues: { label: string; ref: string; reason?: string }[]
  }[]
  openedAt?: string
  legacy?: boolean
}
export type ManagerProps = {
  state: ManagerState
  page: string
  selected?: string
  go: (page: string, selected?: string) => void
  goBack: () => void
  run: (action: string, payload: object) => Promise<Record<string, unknown>>
  pending: boolean
  hidden: boolean
  toggleHidden: () => void
  children?: ReactNode
}
export type OpeningProps = {
  step: number
  value: Record<string, unknown>
  onChange: (patch: Record<string, unknown>) => void
  members: ManagerMember[]
}
