import { useRef, useState, useSyncExternalStore } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import { getStorageItem } from '../../shared/lib/storage'
import { lockSession } from '../auth/session'
import { useAuthStore } from '../auth/store'
import { useCompaniesStore } from '../companies/store'
import { validProfileImage } from './profileImage'
import type { ManagerState } from './types'

export type Theme = 'light' | 'dark' | 'system'
export const categories = ['transfers', 'treasury', 'team', 'checks'] as const
export type Category = (typeof categories)[number]
export type Notifications = Record<Category, boolean>
export type PersonalFields = { preferredName: string; phone: string; avatar: string }
export type Profile = PersonalFields & {
  userId: string
  companyId: string
  revision: number
  lastLogin: string | null
  theme: Theme | null
  notifications: Notifications
}
type Patch = Partial<PersonalFields & { theme: Theme; notifications: Notifications }>
export type EmailChallenge = { challengeId: string; expiresAt: string; delivery: 'console' | 'email' }
export type PasswordChange = {
  currentPassword: string
  newPassword: string
  confirmPassword: string
}
const unavailable = 'Profil indisponible. Vérifiez votre accès et réessayez.'
export const conflict =
  'Ce profil a été modifié ailleurs. Rechargez-le avant de reprendre vos modifications.'

export function validProfile(p: Profile, companyId: string, userId: string) {
  return (
    p?.companyId === companyId &&
    p.userId === userId &&
    Number.isSafeInteger(p.revision) &&
    p.revision >= 0 &&
    typeof p.phone === 'string' &&
    typeof p.preferredName === 'string' &&
    typeof p.avatar === 'string' &&
    (!p.avatar || validProfileImage(p.avatar)) &&
    (p.lastLogin === null ||
      (typeof p.lastLogin === 'string' && Number.isFinite(Date.parse(p.lastLogin)))) &&
    (p.theme === null || ['dark', 'light', 'system'].includes(p.theme)) &&
    categories.every((key) => typeof p.notifications?.[key] === 'boolean')
  )
}

export function personalChanges(base: PersonalFields, next: PersonalFields): Partial<PersonalFields> {
  const patch: Partial<PersonalFields> = {}
  if (next.preferredName !== base.preferredName) {
    const name = next.preferredName
      .normalize('NFC')
      .replace(/\p{Zs}+/gu, ' ')
      .trim()
    if (
      name &&
      ([...name].length > 40 || !/\p{L}/u.test(name) || /[^\p{L}\p{M}\p{Nd}\p{Pd} '’.]/u.test(name))
    )
      throw Error(
        'Le nom d’usage doit contenir une lettre et compter au maximum 40 caractères. Seuls les chiffres, espaces, points, tirets et apostrophes sont aussi acceptés.',
      )
    if (name !== base.preferredName) patch.preferredName = name
  }
  if (next.phone !== base.phone) {
    const phone = next.phone.replace(/[\p{Zs}()-]/gu, '')
    if (next.phone.trim() && !/^\+?\d{8,15}$/.test(phone))
      throw Error('Le téléphone doit contenir de 8 à 15 chiffres, avec un signe + facultatif au début.')
    if (phone !== base.phone) patch.phone = phone
  }
  if (next.avatar !== base.avatar) {
    if (next.avatar && !validProfileImage(next.avatar)) throw Error('Photo invalide.')
    patch.avatar = next.avatar
  }
  return patch
}

function observeAppearance(onChange: () => void) {
  const media = window.matchMedia?.('(prefers-color-scheme: dark)')
  media?.addEventListener('change', onChange)
  return () => media?.removeEventListener('change', onChange)
}
const systemDark = () => !!window.matchMedia?.('(prefers-color-scheme: dark)').matches

// Profile data belongs to the authenticated person. It is not part of the company book.
export function useManagerProfile(companyId: string, userId?: string, counter = false, localMemberId?: string) {
  const client = useQueryClient()
  const company = useCompaniesStore((s) => s.activeCompanyId)
  const session = useAuthStore((s) => s.accessToken)
  const [initialSession] = useState(session)
  const enabled = !!session && session === initialSession && !!userId && (!!localMemberId || companyId === company)
  const queryKey = localMemberId
    ? ['localProfile', companyId, localMemberId, userId]
    : [counter ? 'counterProfile' : 'managerProfile', companyId, userId]
  const url = localMemberId
    ? '/manager/collaborator/' + companyId + '/' + encodeURIComponent(localMemberId) + '/profile'
    : '/manager/' + companyId + (counter ? '/correspondent' : '') + '/profile'
  const current = () =>
    enabled &&
    (!!localMemberId || useCompaniesStore.getState().activeCompanyId === companyId) &&
    useAuthStore.getState().accessToken === session
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)
  const [denied, setDenied] = useState(false)
  const query = useQuery({
    queryKey,
    enabled,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: !saving,
    queryFn: async ({ signal }) => {
      if (!current()) throw Error(unavailable)
      const profile = await http.get<Profile, Profile>(url, { signal, timeout: 12000 })
      if (!current() || !userId || !validProfile(profile, companyId, userId)) throw Error(unavailable)
      return profile
    },
  })
  const profile = enabled && !denied && !query.isError && !query.isPaused ? query.data : undefined
  async function refresh() {
    if (!current() || busy.current) return
    await query.refetch()
    setDenied(false)
  }
  // Keep credentials out of the profile, query cache and retry queues.
  async function credentialRequest<T>(path: string, values: object) {
    if (!session || !current() || !profile || busy.current) throw Error(unavailable)
    busy.current = true
    setSaving(true)
    try {
      const result = await http.post<unknown, T>(url + path, values, { timeout: 15000 })
      if (!current()) throw Error(unavailable)
      return result
    } catch (error) {
      if (error instanceof AppApiError && [401, 403].includes(error.statusCode)) setDenied(true)
      throw error
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  async function changePassword(values: PasswordChange) {
    const result = await credentialRequest<{ message: string }>('/password', values)
    if (!session || !result?.message || typeof result.message !== 'string') throw Error(unavailable)
    lockSession(session, 'passwordChanged')
  }
  async function requestEmailChange(newEmail: string, currentPassword: string) {
    const result = await credentialRequest<EmailChallenge>('/email/request', { newEmail, currentPassword })
    if (!result || typeof result.challengeId !== 'string' || !result.challengeId ||
        !Number.isFinite(Date.parse(result.expiresAt)) || !['console', 'email'].includes(result.delivery))
      throw Error(unavailable)
    return result
  }
  async function confirmEmailChange(challengeId: string, verificationCode: string) {
    const result = await credentialRequest<{ message: string }>('/email/confirm', { challengeId, verificationCode })
    if (!session || !result?.message || typeof result.message !== 'string') throw Error(unavailable)
    lockSession(session, 'emailChanged')
  }
  async function save(changes: Patch) {
    if (!current() || !profile || !userId || busy.current) throw Error(unavailable)
    busy.current = true
    setSaving(true)
    try {
      await client.cancelQueries({ queryKey, exact: true })
      if (!current() || client.getQueryData<Profile>(queryKey)?.revision !== profile.revision)
        throw Error(conflict)
      const updated = await http.patch<Profile, Profile>(
        url,
        { revision: profile.revision, ...changes },
        { timeout: 15000 },
      )
      if (
        !current() ||
        !validProfile(updated, companyId, userId) ||
        updated.revision !== profile.revision + 1
      )
        throw Error(unavailable)
      client.setQueryData(queryKey, updated)
    } catch (e) {
      if (e instanceof AppApiError) {
        if (e.statusCode === 409) throw Error(conflict, { cause: e })
        if (e.statusCode === 401 || e.statusCode === 403) {
          setDenied(true)
          throw Error(unavailable, { cause: e })
        }
        if (e.statusCode === 400 || e.statusCode === 413)
          throw Error('Vérifiez les champs du profil et le format de la photo.', { cause: e })
      }
      if (e instanceof Error && e.message === conflict) throw e
      throw Error('Enregistrement non confirmé. Rechargez le profil pour vérifier les modifications.', {
        cause: e,
      })
    } finally {
      busy.current = false
      setSaving(false)
    }
  }
  const [fallback] = useState<Theme>(() =>
    getStorageItem('akera.manager.theme') === 'light' ? 'light' : 'dark',
  )
  const selectedTheme = profile?.theme ?? fallback
  const prefersDark = useSyncExternalStore(observeAppearance, systemDark)
  const theme = selectedTheme === 'system' ? (prefersDark ? 'dark' : 'light') : selectedTheme
  return {
    profile,
    saving,
    save,
    changePassword,
    requestEmailChange,
    confirmEmailChange,
    refresh,
    loading: enabled && query.isLoading,
    refreshing: query.isFetching,
    theme,
    selectedTheme,
  }
}
export type ProfileAccess = ReturnType<typeof useManagerProfile>

export const noticeLabels: Record<Category, [string, string]> = {
  transfers: ['Transferts', 'Dossiers à vérifier et incidents ouverts'],
  treasury: ['Trésorerie', 'Remises bloquées'],
  team: ['Équipe', 'Invitations en attente et demandes de retour'],
  checks: ['Rapprochement', 'Écarts non traités du dernier contrôle'],
}

export function reminders(s: ManagerState, prefs: Notifications, now = Date.now()) {
  const rows: { label: string; count: number; page: string; selected?: string }[] = []
  function add(label: string, count: number, page: string, selected?: string) {
    if (count > 0) rows.push({ label, count, page, selected })
  }
  if (prefs.transfers) {
      add(
        'Dépôts Mobile Money en attente',
        s.mobileMoney?.operations.filter((op) => op.status === 'pending').length ?? 0,
        'mobileMoney',
      )
    add(
      'Dossiers à vérifier',
      s.transfers.filter((t) => t.status === 'verify').length,
      'transactions',
      'verify',
    )
    add('Incidents ouverts', s.incidents.filter((i) => !i.closedAt).length, 'incidents')
  }
  if (prefs.treasury)
    add(
      'Remises bloquées',
      s.transits.filter((t) => t.status === 'blocked').length,
      'transit',
      'blocked',
    )
  if (prefs.team) {
    const pending = s.members.filter(
      (m) =>
        m.role !== 'buyer' && m.status === 'invited' && (!m.expiresAt || Date.parse(m.expiresAt) > now),
    )
    add('Invitations en attente', pending.length, 'team', 'invitations')
    for (const m of s.members)
      if (m.role !== 'buyer' && m.status === 'left' && m.returnRequested)
        add('Retour demandé · ' + m.name, 1, 'team', m.id)
  }
  if (prefs.checks) {
    const last = s.checks[0]
    if (last)
      add('Écarts à examiner', last.issues.filter((i) => !i.reason).length, 'audit', 'check:' + last.id)
  }
  return rows
}
