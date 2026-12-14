import { isValidRate } from '../../../../shared/exchange.js'

// Preserve the full numeric quote, even when the payout is a whole currency unit.
export function formatExchangeRate(rate: number | null, locale?: string): string {
  if (!isValidRate(rate)) return '—'
  return new Intl.NumberFormat(locale, { maximumSignificantDigits: 17 }).format(rate)
}
