import type { ManagerProps } from '../manager/types'
import type { Transfer as Row, Payment, Refund, Advance } from '../manager/paymentTypes'
import type { Order } from '../manager/treasuryTypes'
import type { TeamView } from './teamTypes'
import type { FinanceView } from './finance'

export type Transfer = Omit<Row, 'code' | 'installments' | 'shareable'> & { canReveal: boolean }
export type State = {
  mobileMoney?: import('../mobileMoney/types').MobileData
  companyId: string
  companyName: string
  memberId: string
  userId: string
  name: string
  revision: number
  privateRevision: number
  settings: { rate: number; roundGNF: number; roundFCFA: number }
  clientRate: number
  fixedRate: boolean
  transfers: Transfer[]
  advances: Advance[]
  refunds: (Refund & { covered: boolean })[]
  payments: Pick<Payment, 'at' | 'amount' | 'ref' | 'transferId' | 'actor' | 'remaining'>[]
  orders: Order[]
  held: number
  available: number
  locked: number
  refund: number
  finance: FinanceView
  team: TeamView
  journal: { id: string; at: string; actor: string; action: string; ref: string; delta?: number }[]
}
export type Props = Omit<ManagerProps, 'state'> & {
  state: State
  refresh: () => Promise<State>
  receipt: (ref: string) => Promise<void>
}
