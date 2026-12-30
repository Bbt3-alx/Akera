type Entry = { id: string; ref: string; at: string; actor: string; opening?: boolean }
type Acquisition = { stock: number; before: number; unitCost: number; cost: number }
export type Buyer = Entry & { name: string; memberId?: string }
export type Exchange = Entry & {
  buyerId: string
  gnf: number
  fcfa: number
  delivered: number
  received: number
  overdraft?: boolean
}
export type Transit = Entry & {
  amount: number
  employeeId: string
  direction: 'in' | 'out'
  status: 'requested' | 'pending' | 'received' | 'cancelled' | 'blocked'
  counted?: number
  exchangeId?: string
  sourceRef?: string
  requested?: number
  receivedAt?: string
  receiver?: string
  collector?: string
  collectedAt?: string
  acquisition?: Acquisition
  resolution?: {
    operation: string
    reason: string
    actor: string
    confirmedBy?: string
    at: string
    confirmedAt?: string
    value?: number
    remainderRef?: string
  }
}
export type Order = Entry & {
  exchangeId?: string
  amount: number
  sent: number
  cancelled: boolean
  recipient: string
  currency?: string
  correspondentId: string
  reason?: string
  deliveries: { at: string; actor: string; amount: number }[]
}
export type Movement = Entry & {
  cashId: string
  before: number
  after: number
  amount: number
  kind: string
  note?: string
  acquisition?: Acquisition
}
export type Adjustment = Entry & {
  before: number
  cost: number
  delta: number
  reason: string
  paymentId?: string
  source?: string
  sourceAt?: string
  margin?: number
}
export type Priority = { id: string; reason: string; at: string; actor: string }
export type Commitment = {
  id: string
  at: string
  type: 'exchange' | 'refund'
  amount: number
  covered: number
  missing: number
  locked: number
  correspondentId?: string
}
export type Reserves = {
  held: number
  reserved: number
  free: number
  locked: number
  global: number
  entries: Commitment[]
}
