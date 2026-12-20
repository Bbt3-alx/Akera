import type { AuditOutcome, AuditTimelineEvent, AuditTimelineFilters } from './types.ts'

export const AUDIT_ACTION_OPTIONS = [
  'TRANSACTION_CREATE',
  'TRANSACTION_PAY',
  'TRANSACTION_CANCEL',
  'TRANSACTION_REVERSE',
  'COMPANY_CASH_DEPOSIT',
  'ACCOUNT_OPERATION_WITHDRAWAL_REQUEST',
  'ACCOUNT_OPERATION_CONFIRM',
  'ACCOUNT_OPERATION_REJECT',
  'CORRESPONDENT_COLLECTION_CREATE',
  'CORRESPONDENT_COLLECTION_PAY',
  'CORRESPONDENT_COLLECTION_CONFIRM',
  'CORRESPONDENT_COLLECTION_CANCEL',
  'CORRESPONDENT_DELIVERY_CREATE',
  'CORRESPONDENT_DELIVERY_CONFIRM',
  'CORRESPONDENT_DELIVERY_CANCEL',
  'REMOTE_AGENT_PAYOUT_CREATE',
  'REMOTE_AGENT_PAYOUT_PAY',
  'REMOTE_AGENT_PAYOUT_CANCEL',
  'REMOTE_AGENT_GROUP_CREATE',
  'REMOTE_AGENT_GROUP_UPDATE',
  'REMOTE_AGENT_GROUP_MEMBER_ADD',
  'REMOTE_AGENT_GROUP_MEMBER_UPDATE',
  'SECURITY_TRANSACTION_PIN_SETUP',
  'SECURITY_TRANSACTION_PIN_CHANGE',
  'RECONCILIATION_SCAN',
  'RECONCILIATION_ISSUE_RESOLVE',
] as const

export const AUDIT_COLLECTION_OPTIONS = [
  'Transaction',
  'FinancialIntentClosure',
  'CompanyCashMovement',
  'AccountOperation',
  'CorrespondentCollection',
  'CorrespondentDelivery',
  'RemoteAgentPayout',
  'RemoteAgentGroup',
  'ReconciliationIssue',
  'User',
] as const

const CHIP_KEYS = [
  'status',
  'amount',
  'companyAmount',
  'inputAmount',
  'reason',
  'receiptNumber',
] as const

const AMOUNT_CURRENCY_PAIRS: Array<[amountKey: string, currencyKey: string]> = [
  ['amount', 'currency'],
  ['companyAmount', 'companyCurrency'],
  ['inputAmount', 'inputCurrency'],
  ['partnerAmount', 'partnerCurrency'],
  ['expectedAmount', 'currency'],
  ['actualAmount', 'currency'],
  ['difference', 'currency'],
]

const INTERNAL_REFERENCE_KEYS = new Set([
  'accountoperation',
  'receiptid',
  'correspondentmembership',
  'paidby',
  'paidbymembership',
])

export function normalizeAuditTimelineFilters(
  filters: AuditTimelineFilters,
): AuditTimelineFilters {
  const normalized: AuditTimelineFilters = {}

  for (const [key, value] of Object.entries(filters)) {
    if (typeof value === 'string') {
      const trimmed = value.trim()
      if (trimmed) {
        normalized[key as keyof AuditTimelineFilters] = trimmed as never
      }
      continue
    }

    if (typeof value === 'number') {
      normalized[key as keyof AuditTimelineFilters] = value as never
    }
  }

  return normalized
}

const actionLabels = {
  TRANSACTION_CREATE: 'Transaction créée',
  TRANSACTION_PAY: 'Transaction payée',
  TRANSACTION_CANCEL: 'Transaction annulée',
  TRANSACTION_REVERSE: 'Transaction contrepassée',
  COMPANY_CASH_DEPOSIT: 'Dépôt en caisse',
  ACCOUNT_OPERATION_WITHDRAWAL_REQUEST: 'Retrait sur compte demandé',
  ACCOUNT_OPERATION_CONFIRM: 'Mouvement de compte confirmé',
  ACCOUNT_OPERATION_REJECT: 'Mouvement de compte refusé',
  CORRESPONDENT_COLLECTION_CREATE: 'Transaction de correspondant créée',
  CORRESPONDENT_COLLECTION_PAY: 'Bénéficiaire payé',
  CORRESPONDENT_COLLECTION_CONFIRM: 'Transaction de correspondant confirmée',
  CORRESPONDENT_COLLECTION_CANCEL: 'Transaction de correspondant annulée',
  CORRESPONDENT_DELIVERY_CREATE: 'Retrait demandé au correspondant',
  CORRESPONDENT_DELIVERY_CONFIRM: 'Retrait confirmé par le correspondant',
  CORRESPONDENT_DELIVERY_CANCEL: 'Retrait auprès du correspondant annulé',
  REMOTE_AGENT_PAYOUT_CREATE: 'Ordre de paiement créé',
  REMOTE_AGENT_PAYOUT_PAY: 'Paiement effectué par un agent',
  REMOTE_AGENT_PAYOUT_CANCEL: 'Ordre de paiement annulé',
  REMOTE_AGENT_GROUP_CREATE: 'Groupe d’agents créé',
  REMOTE_AGENT_GROUP_UPDATE: 'Groupe d’agents modifié',
  REMOTE_AGENT_GROUP_MEMBER_ADD: 'Agent ajouté au groupe',
  REMOTE_AGENT_GROUP_MEMBER_UPDATE: 'Accès de l’agent modifié',
  SECURITY_TRANSACTION_PIN_SETUP: 'PIN de transaction configuré',
  SECURITY_TRANSACTION_PIN_CHANGE: 'PIN de transaction modifié',
  RECONCILIATION_SCAN: 'Contrôle de rapprochement',
  RECONCILIATION_ISSUE_RESOLVE: 'Écart résolu',
} satisfies Record<(typeof AUDIT_ACTION_OPTIONS)[number], string>

const fieldLabels = new Map([
  ['FinancialIntentClosure', 'Clôture de tentative'],
  ['CompanyCashMovement', 'Mouvement de caisse'],
  ['AccountOperation', 'Mouvement de compte'],
  ['CorrespondentCollection', 'Transaction de correspondant'],
  ['CorrespondentDelivery', 'Retrait de correspondant'],
  ['RemoteAgentPayout', 'Paiement par agent distant'],
  ['RemoteAgentGroup', 'Groupe d’agents'],
  ['ReconciliationIssue', 'Écart de rapprochement'],
  ['User', 'Utilisateur'],
  ['security', 'Sécurité'],
  ['status', 'Statut'],
  ['amount', 'Montant'],
  ['companyAmount', 'Montant de l’entreprise'],
  ['inputAmount', 'Montant saisi'],
  ['partnerAmount', 'Débit partenaire'],
  ['reason', 'Motif'],
  ['receiptNumber', 'Numéro de reçu'],
  ['currency', 'Devise'],
  ['expectedAmount', 'Montant attendu'],
  ['actualAmount', 'Montant constaté'],
  ['difference', 'Écart'],
])

export function getAuditActionLabel(action: string, fallback?: string): string {
  return Object.hasOwn(actionLabels, action)
    ? actionLabels[action as keyof typeof actionLabels]
    : fallback ?? sentenceCase(action)
}

const operations = new Map([
  ['TRANSACTION_CREATE', 'Création de transaction'],
  ['TRANSACTION_PAY', 'Paiement'],
  ['TRANSACTION_CANCEL', 'Annulation'],
  ['TRANSACTION_REVERSE', 'Contrepassation'],
  ['COMPANY_CASH_DEPOSIT', 'Dépôt en caisse'],
  ['ACCOUNT_OPERATION_COLLECTION_DEPOSIT', 'Dépôt de collecte'],
  ['ACCOUNT_OPERATION_CONFIRM', 'Confirmation du mouvement'],
  ['CORRESPONDENT_COLLECTION_CREATE', 'Collecte'],
  ['CORRESPONDENT_COLLECTION_CONFIRM', 'Confirmation de collecte'],
  ['CORRESPONDENT_COLLECTION_PAY', 'Paiement de collecte'],
  ['CORRESPONDENT_COLLECTION_CANCEL', 'Annulation de collecte'],
  ['CORRESPONDENT_DELIVERY_CONFIRM', 'Confirmation de retrait'],
  ['REMOTE_AGENT_AGENT_DEPOSIT', 'Dépôt auprès d’un agent'],
  ['REMOTE_AGENT_PAYOUT_PAY', 'Paiement par agent'],
])

const posted = new Map([
  ['TRANSACTION_CREATE', 'Opération enregistrée'],
  ['TRANSACTION_PAY', 'Paiement enregistré'],
  ['TRANSACTION_CANCEL', 'Annulation enregistrée'],
  ['TRANSACTION_REVERSE', 'Contrepassation enregistrée'],
])

export const outcomes: Record<AuditOutcome, string> = {
  attempt: 'Tentative',
  recorded: 'Opérations enregistrées',
  replay: 'Rejeu sans nouvel effet financier',
  rejected: 'Refus',
  unknown: 'Résultat à vérifier',
  legacy: 'Effet non documenté',
}

export function eventOutcome(log: AuditTimelineEvent) {
  if (log.collectionName !== 'Transaction' && !log.outcome) return
  if (log.outcome === 'recorded' && !log.entries?.length) return 'unknown'
  return log.outcome ?? 'legacy'
}

export function eventTitle(log: AuditTimelineEvent) {
  if (log.collectionName === 'FinancialIntentClosure') return 'Tentative clôturée sans mouvement'
  const outcome = eventOutcome(log)
  if (!outcome) return getAuditActionLabel(log.action, log.actionLabel)
  const operation = operations.get(log.action) ?? 'Transaction'
  if (outcome === 'recorded') return posted.get(log.action) ?? 'Opération enregistrée'
  return outcomes[outcome] + ' · ' + operation
}

export function getTimelineReference(log: AuditTimelineEvent): string {
  if (log.collectionName === 'FinancialIntentClosure') return 'Sans mouvement'
  if (log.collectionName === 'Transaction') return log.targetCode || 'Sans référence'
  return log.targetCode || log.targetId || 'Sans référence'
}

export function formatTimelineDate(value: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  }).format(new Date(value))
}

export function getActorDisplayName(log: AuditTimelineEvent): string {
  return log.actor.name || log.actor.email || 'Auteur inconnu'
}

export function getDetailEntries(value: unknown): Array<[string, string]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return []
  }

  const record = value as Record<string, unknown>

  return Object.entries(record).flatMap(([key, nestedValue]) => {
    if (
      isPairedCurrencyKey(key, record) ||
      shouldOmitDetailEntry(key, nestedValue)
    ) {
      return []
    }

    return [[getCategoryLabel(key), formatDetailValue(key, nestedValue, record)]]
  })
}

export function getMetadataChips(log: AuditTimelineEvent): string[] {
  if (!log.details || typeof log.details !== 'object' || Array.isArray(log.details)) {
    return []
  }

  const details = log.details as Record<string, unknown>

  return CHIP_KEYS.flatMap((key) => {
    const value = details[key]

    if (value === undefined || value === null || value === '') {
      return []
    }

    return [`${getCategoryLabel(key)}: ${formatDetailValue(key, value, details)}`]
  }).slice(0, 4)
}

export function getCategoryLabel(category: string): string {
  return fieldLabels.get(category) ?? sentenceCase(category)
}

export function stringifyDetailValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '-'
  }

  if (typeof value === 'string' || typeof value === 'number') {
    return String(value)
  }

  if (typeof value === 'boolean') {
    return value ? 'Oui' : 'Non'
  }

  return JSON.stringify(value)
}

const auditStatusLabels = new Map([
  ['pending', 'En attente'],
  ['completed', 'Effectuée'],
  ['paid', 'Payé'],
  ['canceled', 'Annulée'],
  ['confirmed', 'Confirmé'],
  ['reversed', 'Contrepassée'],
  ['resolved', 'Résolu'],
  ['open', 'À traiter'],
])

function formatDetailValue(
  key: string,
  value: unknown,
  record?: Record<string, unknown>,
): string {
  const currencyKey = getCurrencyKeyForAmount(key)

  if (currencyKey) {
    return formatAmount(value, record?.[currencyKey])
  }

  if (isStatusKey(key) && typeof value === 'string') {
    return auditStatusLabels.get(value) ?? sentenceCase(value)
  }

  return stringifyReadableValue(value)
}

function stringifyReadableValue(value: unknown): string {
  if (value === null || value === undefined) {
    return '-'
  }

  if (typeof value === 'boolean') {
    return value ? 'Oui' : 'Non'
  }

  if (typeof value === 'number') {
    return formatNumber(value)
  }

  if (typeof value === 'string') {
    return value
  }

  if (Array.isArray(value)) {
    return value.map((item) => stringifyReadableValue(item)).join(', ')
  }

  const record = value as Record<string, unknown>
  const objectIdHex = getSerializedObjectIdHex(record)

  if (objectIdHex) {
    return objectIdHex
  }

  if (Object.keys(record).length === 0) {
    return '-'
  }

  if (isChangeRecord(record)) {
    return `${stringifyChangeEndpoint(record.from)} -> ${stringifyChangeEndpoint(
      record.to,
    )}`
  }

  const entries = Object.entries(record).flatMap(([key, nestedValue]) => {
    if (isPairedCurrencyKey(key, record)) {
      return []
    }

    return `${getCategoryLabel(key)}: ${formatDetailValue(key, nestedValue, record)}`
  })

  return entries.length > 0 ? entries.join(', ') : JSON.stringify(value)
}

function shouldOmitDetailEntry(key: string, value: unknown): boolean {
  if (isEmptyDetailValue(value)) {
    return true
  }

  return isInternalReferenceKey(key) && isObjectIdReferenceValue(value)
}

function isEmptyDetailValue(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    value === '' ||
    (typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value as Record<string, unknown>).length === 0)
  )
}

function isInternalReferenceKey(key: string): boolean {
  return INTERNAL_REFERENCE_KEYS.has(key.toLowerCase())
}

function isObjectIdReferenceValue(value: unknown): boolean {
  if (typeof value === 'string') {
    return /^[a-f0-9]{24}$/i.test(value)
  }

  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Boolean(getSerializedObjectIdHex(value as Record<string, unknown>))
  )
}

function stringifyChangeEndpoint(value: unknown): string {
  if (typeof value === 'string') {
    return auditStatusLabels.get(value) ?? sentenceCase(value)
  }

  return stringifyReadableValue(value)
}

function formatAmount(value: unknown, currency: unknown): string {
  const formattedValue =
    typeof value === 'number' ? formatNumber(value) : stringifyReadableValue(value)
  const formattedCurrency =
    typeof currency === 'string' && currency.trim() ? ` ${currency.trim()}` : ''

  return `${formattedValue}${formattedCurrency}`
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat('fr-FR').format(value)
}

function getSerializedObjectIdHex(value: Record<string, unknown>): string | null {
  const bufferValue =
    value.buffer ?? (value.type === 'Buffer' ? value.data : null)
  const bytes = getIndexedBytes(bufferValue)

  if (!bytes || bytes.length !== 12) {
    return null
  }

  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function getIndexedBytes(value: unknown): number[] | null {
  if (Array.isArray(value)) {
    return value.every(isByte) ? value : null
  }

  if (!value || typeof value !== 'object') {
    return null
  }

  const entries = Object.entries(value).sort(
    ([left], [right]) => Number(left) - Number(right),
  )

  if (
    entries.length === 0 ||
    !entries.every(
      ([key, byte], index) => Number(key) === index && isByte(byte),
    )
  ) {
    return null
  }

  return entries.map(([, byte]) => byte as number)
}

function isByte(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 255
}

function getCurrencyKeyForAmount(key: string): string | null {
  return (
    AMOUNT_CURRENCY_PAIRS.find(([amountKey]) => amountKey === key)?.[1] ?? null
  )
}

function isPairedCurrencyKey(
  key: string,
  record: Record<string, unknown>,
): boolean {
  return AMOUNT_CURRENCY_PAIRS.some(
    ([amountKey, currencyKey]) =>
      currencyKey === key &&
      record[amountKey] !== undefined &&
      record[amountKey] !== null &&
      record[amountKey] !== '',
  )
}

function isChangeRecord(
  value: Record<string, unknown>,
): value is { from: unknown; to: unknown } {
  return Object.prototype.hasOwnProperty.call(value, 'from') ||
    Object.prototype.hasOwnProperty.call(value, 'to')
}

function isStatusKey(key: string): boolean {
  return key.toLowerCase().includes('status')
}

function sentenceCase(value: string): string {
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()

  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}
