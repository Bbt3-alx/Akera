export type MobileOperation = {
  id: string
  ref: string
  companyName: string
  source: 'request' | 'counter'
  provider: 'orange' | 'wave'
  kind: 'deposit' | 'withdrawal'
  phone: string
  amount: number
  status: 'pending' | 'confirmed' | 'rejected'
  at: string
  confirmedAt?: string
  operatorRef?: string
  reason?: string
  correspondentName?: string
  client?: string
  transferRef?: string
  transferId?: string
  gross?: number
  refunded?: boolean
  rejectedAt?: string
}

export type MobileData = { operations: MobileOperation[] }

export type MobileProps = {
  initialSelection?: string
  onDismissSelection?: () => void
  cash?: number
  quote?: { clientRate: number; roundGNF: number; expectedRate?: number; offerVersion?: string }
  role: 'manager' | 'partner' | 'collaborator'
  data: MobileData
  hidden: boolean
  pending: boolean
  run: (action: string, payload: Record<string, unknown>) => Promise<unknown>
  proof: (id: string) => void
}
