import type { SignupResponse } from '../auth/types'
import { auditDate, auditLabels } from './auditLabels'
import type { ManagerState } from './types'

export type SearchResult = {
  kind: string
  title: string
  detail: string
  page: string
  selected?: string
}

export function managerForSearch(profile: SignupResponse | undefined, companyId: string) {
  const membership = profile?.memberships.find((m) => m.companyId === companyId)
  if (!profile?.user.isVerified || membership?.status !== 'active' || membership.role !== 'manager')
    return
  const c = membership.company
  const workflows = c?.transferWorkflows ?? membership.companyTransferWorkflows
  const modules = c?.enabledModules ?? membership.companyEnabledModules
  if (
    (!c || c.id === companyId) &&
    (c?.businessType ?? membership.companyBusinessType) === 'transfer' &&
    workflows?.length === 1 &&
    workflows[0] === 'correspondent_collection' &&
    modules?.includes('correspondent_collections')
  )
    return profile.user.id
}

export function canSearchRegister(state: ManagerState, companyId: string, userId: string) {
  // GET /manager/:companyId also serves a restricted, non-manager response with HTTP 200.
  return (
    !!companyId &&
    !!userId &&
    state?.companyId === companyId &&
    !state.legacy &&
    Array.isArray(state.members) &&
    state.members.some((m) => m.userId === userId && m.role === 'manager' && m.status === 'active')
  )
}

const pages: [string, string, string?, string?][] = [
  ['Accueil', 'home', undefined, 'tableau de bord'],
  ['Transactions', 'transactions', undefined, 'transferts historique'],
  ['Dossiers à vérifier', 'transactions', 'verify', 'justificatifs'],
  ['Paiements', 'payments', undefined, 'versements'],
  ['Mobile Money', 'mobileMoney', undefined, 'Orange Money Wave dépôt retrait'],
  ['Payer un transfert', 'pay'],
  ['Avances et créances', 'advances'],
  ['Incidents', 'incidents', undefined, 'trop-versés'],
  ['Équipe', 'team', undefined, 'annuaire membres employés correspondants'],
  ['Invitations envoyées', 'team', 'invitations'],
  ['Caisses et disponibilité', 'cash', undefined, 'trésorerie journal de caisse dépôt'],
  ['Fonds en transit', 'transit', undefined, 'trésorerie remises'],
  ['Change partenaire', 'exchange', undefined, 'trésorerie acheteurs accords'],
  ['Ordres de retrait', 'orders', undefined, 'trésorerie'],
  ['Réservations et priorités', 'reservations', undefined, 'engagements'],
  ['Résultats', 'results', undefined, 'marge bénéfices coûts régularisations'],
  ['Journal d’activité', 'audit', undefined, 'audit contrôles'],
  ['Rapprochement', 'audit', 'checks', 'contrôles écarts'],
  ['Paramètres', 'settings'],
  ['Profil de l’entreprise', 'settings', 'company'],
  ['Taux et règles de paiement', 'rates'],
  [
    'Mon profil',
    'profile',
    undefined,
    'mon compte photo nom d’usage téléphone adresse e-mail identité',
  ],
  ['Notifications', 'profile', 'notifications', 'préférences du profil rappels cloche'],
  ['Apparence', 'appearance', undefined, 'mon compte préférences thème clair sombre système'],
  [
    'Sécurité du compte',
    'profile',
    'security',
    'connexion PIN déconnexion changer le mot de passe',
  ],
  ['PIN de transaction', 'security', undefined, 'sécurité'],
  ['Mes entreprises', 'settings', 'companies'],
  ['Invitations reçues', 'settings', 'received'],
  ['Reprise d’entreprise', 'settings', 'recovery'],
]
const roles = { manager: 'Gestionnaire', employee: 'Employé', correspondent: 'Correspondant' }
const fold = (value: string) => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim()
const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' · ')

// Only fields actually available in the manager views. Never search serialized objects,
// withdrawal/invitation codes, amounts, identity documents, evidence or free-form notes.
export function searchRegister(s: ManagerState, companyId: string, userId: string, query: string) {
  if (!canSearchRegister(s, companyId, userId)) throw new Error('Registre indisponible.')
  const term = fold(query)
  if (!term) return []
  const words = term.split(/\s+/)
  const matches: { rank: number; item: SearchResult }[] = []
  function add(
    kind: string,
    title: string,
    detail: string,
    page: string,
    selected?: string,
    ...aliases: (string | undefined)[]
  ) {
    const fields = [title, kind, ...detail.split(' · '), ...aliases].map((v) => fold(v || ''))
    if (!words.every((part) => fields.some((field) => field.includes(part)))) return
    const rank =
      fields[0] === term ? 0 : fields.includes(term) ? 1 : fields[0].startsWith(term) ? 2 : 3
    matches.push({ rank, item: { kind, title, detail, page, selected } })
  }
  for (const [label, page, selected, aliases] of pages)
    add('Page', label, '', page, selected, aliases, selected === 'company' ? s.companyName : '')

  const people = new Map<string, string>()
  for (const op of s.mobileMoney?.operations ?? [])
    add(
      'Mobile Money',
      op.ref,
      join(op.phone, op.operatorRef),
      'mobileMoney',
      op.id,
      op.client,
      op.transferRef,
    )
  for (const m of s.members) {
    if (m.role === 'buyer') continue
    people.set(m.id, m.name)
    const invite = m.status === 'invited' || m.status === 'revoked'
    const role = roles[m.role]
    add(
      invite ? 'Invitation' : 'Membre',
      m.name,
      join(role, invite ? m.email : m.id.slice(-8).toUpperCase()),
      'team',
      m.id,
      m.email,
      m.id,
      'équipe',
      invite ? (m.status === 'revoked' ? 'révoquée' : 'envoyée') : '',
    )
  }
  const transfers = new Map(s.transfers.map((t) => [t.id, t]))
  for (const t of s.transfers) {
    const detail = join(t.ref, t.externalRef, t.client)
    add('Transfert', t.beneficiary, detail, 'transactions', t.id, people.get(t.correspondentId))
    for (const row of t.installments ?? [])
      add(
        'Versement repris',
        row.reference,
        join(t.beneficiary, t.ref, row.actor),
        'transactions',
        t.id,
      )
  }
  for (const a of s.advances) {
    const t = transfers.get(a.transferId)
    if (t)
      add(
        'Avance',
        t.client,
        join(t.ref, t.externalRef, t.beneficiary),
        'advances',
        t.id,
        people.get(a.correspondentId),
        'créance',
      )
  }
  for (const i of s.incidents) {
    const t = transfers.get(i.transferId)
    if (t) add('Incident', i.ref, join(t.ref, t.beneficiary), 'incidents', t.id, 'trop-versé')
  }
  const receipts = new Set<string>()
  for (const r of s.receipts) {
    const t = transfers.get(r.transferId)
    if (!t) continue
    receipts.add(r.transferId + '/' + r.ref)
    const payment = r.kind === 'payment'
    add(
      payment ? 'Reçu de versement' : 'Reçu de remboursement',
      r.ref,
      join(r.beneficiary, t.ref),
      payment ? 'payments' : 'transactions',
      t.id,
      payment ? 'paiement' : 'restitution',
    )
  }
  for (const p of s.payments) {
    const t = transfers.get(p.transferId)
    if (t && !receipts.has(t.id + '/' + p.ref))
      add('Versement', p.ref, join(t.beneficiary, t.ref, p.actor), 'payments', t.id, 'paiement')
  }
  const refunds = new Map(s.refunds.map((r) => [r.id, transfers.get(r.transferId)]))
  for (const r of s.refunds) {
    const t = refunds.get(r.id)
    if (t && !receipts.has(t.id + '/' + r.receipt))
      add('Remboursement', t.client, join(t.ref, t.beneficiary), 'transactions', t.id)
  }

  const buyers = new Map(s.buyers.map((b) => [b.id, b.name]))
  for (const b of s.buyers) add('Acheteur', b.name, b.ref, 'exchange', 'buyer:' + b.id)
  const exchanges = new Map(s.exchanges.map((e) => [e.id, e.ref]))
  for (const e of s.exchanges)
    add('Change', e.ref, buyers.get(e.buyerId) || 'Change partenaire', 'exchange', e.id, 'accord')
  for (const o of s.orders)
    add(
      'Ordre de retrait',
      o.ref,
      join(o.recipient, people.get(o.correspondentId)),
      'orders',
      o.id,
      exchanges.get(o.exchangeId || ''),
    )
  for (const t of s.transits)
    add(
      'Remise',
      t.ref,
      join(people.get(t.employeeId), t.sourceRef, exchanges.get(t.exchangeId || '')),
      'transit',
      t.id,
      'fonds en transit',
    )
  const cashName = (key: string) => (key === 'main' ? 'Caisse principale' : people.get(key))
  for (const key of Object.keys(s.cash)) {
    const name = cashName(key)
    if (name) add('Caisse', name, 'Journal de caisse', 'cash', 'account:' + key)
  }
  for (const m of s.movements)
    if (Object.hasOwn(s.cash, m.cashId))
      add(
        'Mouvement',
        m.ref,
        join(m.kind, cashName(m.cashId), m.actor),
        'cash',
        'movement:' + m.id,
        'caisse',
      )
  for (const e of s.reserves.entries) {
    const ref = e.type === 'exchange' ? exchanges.get(e.id) : refunds.get(e.id)?.ref
    if (ref)
      add(
        'Réservation',
        ref,
        e.type === 'exchange' ? 'Change' : 'Remboursement',
        'reservations',
        e.id,
        'priorités engagement',
      )
  }
  for (const a of s.adjustments)
    add(
      'Régularisation',
      a.source || 'Coût du stock',
      join(auditDate(a.at), a.actor),
      'results',
      'adjustment:' + a.id,
    )

  // Audit references can be internal IDs. Only match references from accessible records.
  const refs = new Set<string>()
  for (const list of [
    s.transfers,
    s.payments,
    s.receipts,
    s.incidents,
    s.buyers,
    s.orders,
    s.transits,
    s.exchanges,
  ])
    for (const row of list) refs.add(row.ref)
  for (const m of s.movements) if (Object.hasOwn(s.cash, m.cashId)) refs.add(m.ref)
  for (const a of s.audit) {
    const ref = refs.has(a.ref) ? a.ref : ''
    add(
      'Journal',
      auditLabels[a.action] || a.action,
      join(ref, a.actor, auditDate(a.at)),
      'audit',
      'event:' + a.id,
      'activité audit',
    )
  }
  for (const c of s.checks)
    add(
      'Rapprochement',
      auditDate(c.at),
      c.actor,
      'audit',
      'check:' + c.id,
      'contrôle',
      ...c.issues.flatMap((i) => (refs.has(i.ref) ? [i.label, i.ref] : [i.label])),
    )
  return matches.sort((a, b) => a.rank - b.rank).map((m) => m.item)
}
