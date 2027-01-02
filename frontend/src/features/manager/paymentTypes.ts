export type TransferStatus =
  | 'pending'
  | 'partial'
  | 'paid'
  | 'suspended'
  | 'verify'
  | 'cancelled'
  | 'incident'
export type DecisionKind = 'name' | 'replace' | 'amount' | 'cancel' | 'hold'
export type Decision = {
  kind: DecisionKind
  reason: string
  at: string
  actor: string
  beneficiary?: string
  total?: number
}
export type History = {
  at: string
  actor: string
  label: string
  reason?: string
  proofs?: string[]
}
export type Transfer = {
  id: string
  mobileId?: string
  ref: string
  beneficiary: string
  correspondentId: string
  client: string
  at: string
  total: number
  initial: number
  paid: number
  status: TransferStatus
  rate: number
  advance: boolean
  code?: string
  externalRef?: string
  held: number
  companyShare: number
  history: History[]
  previous: number
  request?: Decision
  legacyId?: string
  shareable?: boolean
  installments?: {
    at: string
    amount: number
    actor: string
    reference: string
    proof: string
    verified?: boolean
  }[]
}
export type Receipt = {
  id: string
  ref: string
  transferId: string
  at: string
  amount: number
  cumulative: number
  remaining: number
  beneficiary: string
  kind: 'payment' | 'refund'
  currency: string
}
export type Payment = {
  id: string
  ref: string
  transferId: string
  at: string
  actor: string
  cashId: string
  amount: number
  rate: number
  cost: number
  margin: number
  before: number
  after: number
  identityChecked: boolean
  agreement: boolean
  documentNumber?: string
  documentType?: string
  remaining: number
}
export type Advance = {
  id: string
  transferId: string
  correspondentId: string
  client: string
  at: string
  due: number
  unrecoverable?: boolean
}
export type Incident = {
  id: string
  transferId: string
  ref: string
  at: string
  amount: number
  remaining: number
  recovered: number
  loss: number
  closedAt?: string
}
export type Refund = {
  id: string
  transferId: string
  correspondentId: string
  amount: number
  at: string
  paid: number
  receipt?: string
}
