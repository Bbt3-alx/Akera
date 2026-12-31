import { expect, it } from 'vitest'
import type { Membership, SignupResponse } from '../auth/types'
import { emptyRegister } from './managerFixture'
import { canSearchRegister, managerForSearch, searchRegister } from './managerSearch'
import type { ManagerMember, ManagerState } from './types'

const companyId = 'kalo'
const userId = 'user-0039'
const membership: Membership = {
  membershipId: 'g1',
  companyId,
  companyName: 'Kalo',
  company: null,
  companyBusinessType: 'transfer',
  companyTransferWorkflows: ['correspondent_collection'],
  companyEnabledModules: ['correspondent_collections'],
  role: 'manager',
  status: 'active',
  permissions: [],
}
const profile: SignupResponse = {
  user: { id: userId, email: 'awa@example.test', firstName: 'Awa', lastName: 'Koné', isVerified: true },
  memberships: [
    membership,
    { ...membership, companyId: 'nimba', membershipId: 'g2', role: 'employee' },
  ],
}
const owner: ManagerMember = {
  id: 'g1',
  userId,
  name: 'Awa Koné',
  email: profile.user.email,
  role: 'manager',
  status: 'active',
  permissions: [],
  gnf: 0,
}
const at = '2026-01-02T10:00:00Z'
const entry = { at, actor: owner.name }
const beneficiary = 'Élodie Traoré'
const client = 'Sékou Diop'
const related = { at, transferId: 't1', correspondentId: 'c1' }
const payment = {
  ...entry,
  transferId: 't1',
  ref: 'VR-38',
  id: 'p1',
  cashId: 'main',
  amount: 875321,
  rate: 16,
  cost: 0,
  margin: 1,
  before: 1000000,
  after: 124679,
  remaining: 0,
  identityChecked: true,
  agreement: true,
  documentNumber: 'PIECE-108',
  documentType: 'CNI',
}
const receipt = {
  at,
  transferId: 't1',
  amount: payment.amount,
  cumulative: payment.amount,
  remaining: 0,
  beneficiary,
  currency: 'FCFA',
}
const commitment = { at, amount: 20, covered: 15, locked: 0, missing: 5 }
const register: ManagerState = {
  ...emptyRegister,
  members: [
    owner,
    {
      ...owner,
      id: 'c1',
      userId: 'u2',
      name: 'Moussa Sy',
      email: 'm@example.test',
      role: 'correspondent',
    },
    { ...owner, id: 'e1', userId: 'u3', name: 'André Li', email: 'li@example.test', role: 'employee' },
    {
      ...owner,
      id: 'i1',
      userId: undefined,
      name: 'Kadi',
      email: 'invite@example.test',
      role: 'employee',
      status: 'invited',
      invitationCode: 'INVITE-SECRET',
    },
    {
      ...owner,
      id: 'b1',
      userId: undefined,
      role: 'buyer',
      name: 'Accès privé',
      email: 'hidden@example.test',
    },
  ],
  transfers: [
    {
      id: 't1',
      ref: 'TR-87',
      externalRef: 'MD-824',
      beneficiary,
      client,
      at,
      correspondentId: 'c1',
      total: 2000000,
      initial: 2000000,
      paid: 1850642,
      status: 'partial',
      rate: 16,
      advance: true,
      code: 'RETRAIT-SECRET',
      shareable: true,
      held: 0,
      companyShare: 0,
      previous: 100000,
      history: [{ ...entry, label: 'Reprise', proofs: ['PREUVE-99'], reason: 'MOTIF-99' }],
      installments: [{ ...entry, reference: 'HIST-87', amount: 100000, proof: 'JUSTIF-837' }],
    },
  ],
  advances: [{ ...related, id: 'a1', client, due: 20 }],
  incidents: [
    { ...related, id: 'i2', ref: 'INC-02', amount: 20, remaining: 20, recovered: 0, loss: 0 },
  ],
  payments: [payment, { ...payment, id: 'p2', ref: 'VR-39' }],
  refunds: [{ ...related, id: 'r1', paid: 20, amount: 20, receipt: 'RB-07' }],
  receipts: [
    { ...receipt, id: 'rc1', kind: 'payment', ref: payment.ref },
    { ...receipt, id: 'rc2', kind: 'refund', ref: 'RB-07' },
  ],
  buyers: [{ ...entry, name: 'Comptoir Azur', id: 'b2', ref: 'AC-04', memberId: 'b1' }],
  exchanges: [
    {
      ...entry,
      id: 'x1',
      ref: 'CH-64',
      buyerId: 'b2',
      gnf: 20,
      fcfa: 2,
      delivered: 0,
      received: 0,
    },
  ],
  orders: [
    {
      ...entry,
      id: 'o1',
      ref: 'OR-12',
      recipient: 'Fanta Ba',
      correspondentId: 'c1',
      exchangeId: 'x1',
      amount: 20,
      sent: 0,
      cancelled: false,
      deliveries: [],
    },
  ],
  transits: [
    {
      ...entry,
      id: 'tr1',
      ref: 'RM-12',
      employeeId: 'e1',
      exchangeId: 'x1',
      amount: 20,
      direction: 'in',
      status: 'pending',
    },
  ],
  cash: { main: 0, e1: 50 },
  movements: [
    {
      ...entry,
      id: 'm1',
      ref: 'MV-53',
      kind: 'Dépôt',
      cashId: 'e1',
      amount: 50,
      before: 0,
      after: 50,
      note: 'NOTE-324',
    },
  ],
  reserves: {
    ...emptyRegister.reserves,
    entries: [
      { ...commitment, id: 'x1', type: 'exchange' },
      { ...commitment, id: 'r1', type: 'refund' },
    ],
  },
  adjustments: [
    {
      ...entry,
      id: 'j1',
      ref: 'AJ-39',
      source: 'VR-39',
      before: 1,
      cost: 2,
      delta: 1,
      reason: 'MOTIF-39',
    },
  ],
  audit: [{ ...entry, userId, id: 'ev1', action: 'cashSend', ref: '46817cade9bc438aabdb97ab' }],
  checks: [
    {
      ...entry,
      id: 'ck1',
      issues: [{ ref: 'MV-53', label: 'Incohérence du cumul', reason: 'SECRET-42' }],
    },
  ],
}
const find = (term: string) => searchRegister(register, companyId, userId, term)

it('oriente la recherche du mot de passe vers la sécurité du profil', () => {
  expect(find('mot de passe')).toContainEqual(
    expect.objectContaining({ title: 'Sécurité du compte', page: 'profile', selected: 'security' }),
  )
})

it('oriente la recherche du thème vers le menu Apparence sans passer par le profil', () => {
  expect(find('thème')).toContainEqual(expect.objectContaining({ title: 'Apparence', page: 'appearance' }))
  expect(find('apparence').some((result) => result.page === 'profile')).toBe(false)
})

it.each(['notifications', 'préférences du profil'])('oriente « %s » vers les notifications', (term) => {
  expect(find(term)).toContainEqual(expect.objectContaining({ page: 'profile', selected: 'notifications' }))
})

it('exige la bonne adhésion gestionnaire, le circuit et la vérification du compte', () => {
  expect(managerForSearch(profile, companyId)).toBe(userId)
  expect(managerForSearch(profile, 'nimba')).toBeUndefined()
  expect(managerForSearch(undefined, companyId)).toBeUndefined()
  const unverified = { ...profile, user: { ...profile.user, isVerified: false } }
  expect(managerForSearch(unverified, companyId)).toBeUndefined()
  const refused: Partial<Membership>[] = [
    { role: 'partner' },
    { status: 'suspended' },
    { status: 'invited' },
    { companyBusinessType: 'gold_trading' },
    { companyTransferWorkflows: ['remote_agent_payout'] },
    { companyTransferWorkflows: ['correspondent_collection', 'remote_agent_payout'] },
    { companyEnabledModules: [] },
    {
      company: {
        id: 'nimba',
        name: 'Nimba',
        businessType: 'transfer',
        transferWorkflows: ['correspondent_collection'],
        enabledModules: ['correspondent_collections'],
      },
    },
  ]
  for (const change of refused) {
    const memberships = [{ ...membership, ...change }]
    expect(managerForSearch({ ...profile, memberships }, companyId)).toBeUndefined()
  }
})

it('refuse aussi les pages et les résultats vides hors du périmètre autorisé', () => {
  const denied: [ManagerState, string, string][] = [
    [register, 'nimba', userId],
    [register, companyId, 'u2'],
    [register, companyId, 'u3'],
    [register, companyId, ''],
    [{ ...register, legacy: true }, companyId, userId],
    [{ ...register, members: [{ ...owner, status: 'revoked' }] }, companyId, userId],
    [{ ...register, members: [{ ...owner, status: 'suspended' }] }, companyId, userId],
  ]
  for (const [state, company, actor] of denied) {
    expect(canSearchRegister(state, company, actor)).toBe(false)
    for (const query of ['équipe', 'TR-87', 'absent', ''])
      expect(() => searchRegister(state, company, actor, query)).toThrow('Registre indisponible.')
  }
})

it('isole les deux registres même pour un gestionnaire commun', () => {
  const nimba = { ...emptyRegister, companyId: 'nimba', companyName: 'Nimba', members: [owner] }
  expect(searchRegister(nimba, 'nimba', userId, 'TR-87')).toEqual([])
  expect(searchRegister(nimba, 'nimba', userId, 'Kalo')).toEqual([])
  expect(find('nimba')).toEqual([])
  expect(find('  ')).toEqual([])
})

it.each([
  ['Kalo', 'Page', 'settings', 'company'],
  ['justificatifs', 'Page', 'transactions', 'verify'],
  ['  EQUIPE   Andre  ', 'Membre', 'team', 'e1'],
  ['invite@example.test', 'Invitation', 'team', 'i1'],
  ['TRAORE md-824 moussa', 'Transfert', 'transactions', 't1'],
  ['hist-87', 'Versement repris', 'transactions', 't1'],
  ['creance sekou', 'Avance', 'advances', 't1'],
  ['inc-02', 'Incident', 'incidents', 't1'],
  ['vr-39', 'Versement', 'payments', 't1'],
  ['ac-04', 'Acheteur', 'exchange', 'buyer:b2'],
  ['azur ch-64', 'Change', 'exchange', 'x1'],
  ['fanta moussa', 'Ordre de retrait', 'orders', 'o1'],
  ['rm-12 andre', 'Remise', 'transit', 'tr1'],
  ['caisse principale', 'Caisse', 'cash', 'account:main'],
  ['caisse andre', 'Caisse', 'cash', 'account:e1'],
  ['mv-53', 'Mouvement', 'cash', 'movement:m1'],
  ['priorites ch-64', 'Réservation', 'reservations', 'x1'],
  ['priorites tr-87', 'Réservation', 'reservations', 'r1'],
  ['regularisation vr-39', 'Régularisation', 'results', 'adjustment:j1'],
  ['envoi de fonds', 'Journal', 'audit', 'event:ev1'],
  ['incoherence cumul', 'Rapprochement', 'audit', 'check:ck1'],
])('identifie et cible la vue existante pour « %s »', (query, kind, page, selected) => {
  expect(find(query)).toContainEqual(expect.objectContaining({ kind, page, selected }))
})

it('regroupe versement et reçu par référence et par dossier sans doublon', () => {
  expect(find('vr-38')).toEqual([
    expect.objectContaining({ kind: 'Reçu de versement', page: 'payments', selected: 't1' }),
  ])
  expect(find('rb-07')).toEqual([
    expect.objectContaining({ kind: 'Reçu de remboursement', page: 'transactions', selected: 't1' }),
  ])
  expect(find('remboursement').some((r) => r.kind === 'Remboursement')).toBe(false)
  const other = {
    ...register,
    transfers: [...register.transfers, { ...register.transfers[0], id: 't2', ref: 'TR-99' }],
    payments: [...register.payments, { ...payment, id: 'p3', transferId: 't2' }],
  }
  expect(searchRegister(other, companyId, userId, 'vr-38')).toContainEqual(
    expect.objectContaining({ kind: 'Versement', selected: 't2' }),
  )
})

it('ne recherche ni ne présente les secrets, montants, motifs et données techniques', () => {
  const visible = ['TR-87', 'VR-39', 'équipe', 'MV-53', 'audit', 'contrôle', 'AC-04']
    .flatMap(find)
    .map(({ title, detail }) => title + ' ' + detail)
    .join(' ')
  for (const secret of [
    'RETRAIT-SECRET',
    'INVITE-SECRET',
    'hidden@example.test',
    'Accès privé',
    '875321',
    'PIECE-108',
    'PREUVE-99',
    'MOTIF-99',
    'JUSTIF-837',
    'NOTE-324',
    'MOTIF-39',
    'SECRET-42',
    userId,
    '46817cade9bc438aabdb97ab',
  ]) {
    expect(find(secret)).toEqual([])
    expect(visible).not.toContain(secret)
  }
})
