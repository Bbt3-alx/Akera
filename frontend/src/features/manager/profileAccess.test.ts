import { describe, expect, it } from 'vitest'
import { emptyRegister } from './managerFixture'
import { personalChanges, reminders, validProfile, type Profile } from './profileAccess'
import type { ManagerState } from './types'

const account: Profile = {
  userId: 'user',
  companyId: 'kalo',
  preferredName: '',
  phone: '',
  avatar: '',
  theme: null,
  notifications: { transfers: true, team: true, checks: true, treasury: true },
  lastLogin: null,
  revision: 0,
}
describe('profil personnel', () => {
  it('ne transmet que les changements de contact normalisés', () => {
    const fields = {
      ...account,
      preferredName: '   Awa   Ke\u0301ita ',
      phone: '+000 (12) 34-56 78',
      revision: 7,
      companyId: 'autre',
    }
    expect(personalChanges(account, fields)).toEqual({
      preferredName: 'Awa Kéita',
      phone: '+00012345678',
    })
    expect(personalChanges(account, { ...account, phone: '  ' })).toEqual({})
    expect(
      personalChanges({ ...account, phone: 'ancien format', avatar: 'X'.repeat(9216) }, account),
    ).toEqual({ phone: '', avatar: '' })
    const old = { ...account, phone: 'ancien format' }
    expect(personalChanges(old, { ...old, preferredName: 'N’Diaye' })).toEqual({
      preferredName: 'N’Diaye',
    })
  })
  it.each(['<nom>', '---', 'A'.repeat(41), 'A\u202eB'])('refuse le nom %s', (preferredName) => {
    expect(() => personalChanges(account, { ...account, preferredName })).toThrow(/nom d’usage/)
  })
  it.each(['12345', '++00012345678', '+000-1234567890123', 'A000234567', '()'])(
    'refuse le numéro %s',
    (phone) => {
      expect(() => personalChanges(account, { ...account, phone })).toThrow(/téléphone/)
    },
  )
  it('réserve les données du profil au gestionnaire et au contexte prévus', () => {
    expect(validProfile(account, 'kalo', 'user')).toBe(true)
    expect(validProfile(account, 'beta', 'user')).toBe(false)
    expect(validProfile(account, 'kalo', 'peer')).toBe(false)
    for (const data of [
      { avatar: 'https://example.test/photo.jpg' },
      { revision: -1 },
      { lastLogin: 'date' },
      { notifications: {} },
      { theme: 'alien' },
    ])
      expect(validProfile({ ...account, ...data } as Profile, 'kalo', 'user')).toBe(false)
  })
})
describe('rappels de l’entreprise en cours', () => {
  const now = Date.parse('2026-12-30T12:00:00Z')
  const data = {
    ...emptyRegister,
    transfers: [{ status: 'verify' }, { status: 'partial' }],
    incidents: [{ id: 'open' }, { id: 'done', closedAt: '2026-01-21' }],
    transits: [{ status: 'blocked' }, { status: 'pending' }],
    members: [
      { role: 'correspondent', status: 'invited', expiresAt: '2027-01-01' },
      { role: 'buyer', status: 'invited' },
      { role: 'employee', status: 'invited', expiresAt: '2026-12-30' },
      { role: 'employee', status: 'left', returnRequested: true, name: 'Awa', id: 'm1' },
    ],
    checks: [
      { id: 'last', issues: [{ label: 'X' }, { label: 'Y', reason: 'Traité' }] },
      { id: 'old', issues: [{ label: 'Z' }] },
    ],
  } as ManagerState
  it('ouvre les vues correspondantes et ne compte que les rappels actuels', () => {
    const active = reminders(data, account.notifications, now)
    expect(active.map(({ count, page, selected }) => [count, page, selected])).toEqual([
      [1, 'transactions', 'verify'],
      [1, 'incidents', undefined],
      [1, 'transit', 'blocked'],
      [1, 'team', 'invitations'],
      [1, 'team', 'm1'],
      [1, 'audit', 'check:last'],
    ])
    expect(reminders(emptyRegister, account.notifications, now)).toEqual([])
  })
  it('désactive uniquement les rappels choisis sans modifier le registre', () => {
    const before = structuredClone(data)
    expect(
      reminders(data, { transfers: false, checks: false, team: false, treasury: true }, now),
    ).toEqual([{ label: 'Remises bloquées', page: 'transit', selected: 'blocked', count: 1 }])
    expect(data).toEqual(before)
  })
})
