// Older records can contain an email in the display-name field.
export function partnerName(name?: string | null, fallback = 'Partenaire sans nom') {
  const text = name?.trim()
  if (!text || text === 'Unknown partner' || /@|\b[a-f0-9]{24}\b/i.test(text)) return fallback
  return text
}

export function partnerLabel(account: {
  partner?: { name?: string | null } | null
  partnerReference?: string | null
  partnerCurrency?: string
}) {
  return [partnerName(account.partner?.name), account.partnerReference, account.partnerCurrency]
    .filter(Boolean).join(' · ')
}
