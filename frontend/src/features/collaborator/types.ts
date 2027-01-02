import type { Permission } from '../correspondent/teamTypes'
import type { ClientReceipt } from '../correspondent/finance'
import type { TransferStatus } from '../manager/paymentTypes'
import type { DelegatedOrder } from './Orders'

export type { Permission, ClientReceipt }
export type Client = { id: string; name: string; phone: string; debt: number; unresolved: boolean }
export type Debt = { clientId: string; transferId: string; ref: string; at: string; debt: number }
export type Transfer = {
  mobileId?: string
  id: string
  ref: string
  client: string
  beneficiary: string
  at: string
  total: number
  paid: number
  status: TransferStatus
  advance: boolean
  history: { at: string; label: string; actor: string }[]
  canReveal: boolean
  canCorrect: boolean
  canReport: boolean
  reported: boolean
  rate: number
  gross: number
  repaid: number
  debt: number
  refunded?: boolean
  clientId?: string
  externalRef?: string
}
export type Activity = {
  id: string
  at: string
  ref: string
  kind: 'cash' | 'advance' | 'repayment' | 'order' | 'refund' | 'default' | 'name'
  amount: number
  status: string
  actor: string
  actorKey: string
  name: string
  mine: boolean
  transferId?: string
  receipt?: string
}
export type State = {
  mobileMoney?: import('../mobileMoney/types').MobileData
  companyId: string
  companyName: string
  memberId: string
  name: string
  userId: string
  ownerName: string
  permissions: Permission[]
  revision: number
  privateRevision: number
  offerVersion?: string
  clientRate: number
  settings: { roundGNF: number; roundFCFA: number }
  clients: Client[]
  transfers: Transfer[]
  debts: Debt[]
  receipts: ClientReceipt[]
  orders: DelegatedOrder[]
  activity: Activity[]
}
export type OperationPage = 'transfer' | 'simulate' | 'advance' | 'repay' | 'clients' | 'detail'
export type Page =
  | OperationPage
  | 'mobileMoney'
  | 'home'
  | 'activity'
  | 'reports'
  | 'orders'
  | 'account'
  | 'deliveries'
export type OperationProps = {
  state: State
  page: OperationPage
  selected?: string
  close: () => void
  navigate: (page: Page, selected?: string) => void
  run: (action: string, payload: Record<string, unknown>) => Promise<Record<string, unknown>>
  receipt: (ref: string) => Promise<void>
  hidden: boolean
  pending: boolean
  refresh: () => Promise<State>
}
