import type { Props } from './types'

export type TransferRow = Props['state']['transfers'][number]
export type ClientRow = Props['state']['finance']['clients'][number]
export type ReceiptRow = Props['state']['finance']['receipts'][number]

export const clean = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Mark}/gu, '')
    .trim()
    .toLocaleLowerCase('fr-FR')
export const dateTime = (value: string) =>
  new Date(value).toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'UTC',
  })
export const formatRate = (n: number) => String(n).replace('.', ',')
export const rateNumber = (raw: string) =>
  /^\d+(?:[,.]\d+)?$/.test(raw.trim()) ? Number(raw.trim().replace(',', '.')) : NaN
export function integer(raw: string) {
  const value = raw.replace(/\s/g, '')
  return /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : NaN
}
export const digits = (value: number) =>
  Number.isSafeInteger(value) ? value.toLocaleString('fr-FR') : ''
export const isPayable = (row: TransferRow) =>
  ['pending', 'partial'].includes(row.status) && row.paid < row.total
export function advancesFor(state: Props['state'], clientId: string) {
  return state.transfers
    .filter((row) => row.advance && state.finance.privateTerms[row.id]?.clientId === clientId)
    .reverse()
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}
export function matchingClients(rows: ClientRow[], text: string) {
  const query = clean(text)
  return rows.filter(
    (client) =>
      clean(client.name).includes(query) ||
      client.phone.replace(/\s/g, '').includes(query.replace(/\s/g, '')),
  )
}
export const receiptNames = {
  cash: 'Reçu de transfert',
  advance: 'Attestation d’avance',
  repayment: 'Reçu de remboursement d’avance',
  refund: 'Reçu de restitution',
}
