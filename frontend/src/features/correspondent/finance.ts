export type Client = {
  id: string
  name: string
  phone: string
  address: string
  notes: string
  debt: number
  unresolved: string[]
}

export type Allocation = { transferId: string; ref: string; amount: number }
export type ClientReceipt = {
  id: string
  ref: string
  kind: 'cash' | 'advance' | 'repayment' | 'refund'
  at: string
  transferId: string
  transferRef: string
  client: string
  beneficiary: string
  total: number
  gross: number
  amount: number
  balance: number
  allocations: (Allocation & { balance: number })[]
}

export type PrivateTerms = {
  clientId?: string
  fixed: number
  currency: 'GNF' | 'FCFA'
  rate: number
  gross: number
  repaid: number
  loss: number
  debt: number
  refund: number
  potential: number
  earned: number
  available: number
  pending: number
  withdrawn: number
  allocated: number
  covered: number
  recovered: number
  incomplete: boolean
}

export type PrivateMovement = {
  id: string
  at: string
  ref: string
  kind: 'withdrawal' | 'coverage' | 'loss' | 'recovery'
  transferId?: string
  amount: number
  profit: number
  contribution: number
  allocations: Allocation[]
}

export type FinanceView = {
  clients: Client[]
  receipts: ClientReceipt[]
  privateTerms: Record<string, PrivateTerms>
  movements: PrivateMovement[]
  available: number
  pending: number
  physical: number
  privateCash: number
  debt: number
  incomplete: number
}

// Same decimal arithmetic as paymentsBook.convert. Avoid rounding a binary
// floating point approximation up to the next cash denomination.
function convert(value: number, rate: number, fromFCFA: boolean, step: number) {
  const [mantissa, exponent = '0'] = String(rate).split('e')
  const [units, fraction = ''] = mantissa.split('.')
  const scale = fraction.length - Number(exponent)
  const num = BigInt(units + fraction) * 10n ** BigInt(Math.max(0, -scale))
  const den = 10n ** BigInt(Math.max(0, scale))
  const dividend = BigInt(value) * (fromFCFA ? num : den)
  const divisor = BigInt(step) * (fromFCFA ? den : num)
  return Number(((dividend + (fromFCFA ? divisor - 1n : 0n)) / divisor) * BigInt(step))
}

const positiveInteger = (v: number) => Number.isSafeInteger(v) && v > 0

export function quote(
  amount: number,
  currency: 'GNF' | 'FCFA',
  clientRate: number,
  rate: number,
  roundGNF = 1,
  roundFCFA = 1,
) {
  if (
    ![amount, roundGNF, roundFCFA].every(positiveInteger) ||
    ![clientRate, rate].every((v) => Number.isFinite(v) && v > 0 && v <= Number.MAX_SAFE_INTEGER)
  )
    return null
  const total = currency === 'FCFA' ? amount : convert(amount, clientRate, false, roundFCFA)
  const gross = currency === 'GNF' ? amount : convert(amount, clientRate, true, roundGNF)
  const share = convert(total, rate, true, 1)
  if (![total, gross, share].every(positiveInteger)) return null
  return { total, gross, share, margin: gross - share, loss: Math.max(0, share - gross) }
}

export function fifo(rows: { transferId: string; debt: number }[], amount: number) {
  const allocations: { transferId: string; amount: number }[] = []
  for (const row of rows) {
    const paid = Math.min(amount, row.debt)
    if (paid > 0) allocations.push({ transferId: row.transferId, amount: paid })
    amount -= paid
    if (amount <= 0) break
  }
  return allocations
}
