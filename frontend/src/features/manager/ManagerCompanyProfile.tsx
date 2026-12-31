import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { AppApiError } from '../../shared/api/types'
import { useReadQuery } from '../../shared/api/useReadQuery'
import { AUTH_ME_QUERY_KEY, useMe } from '../auth/hooks'
import { useAuthStore } from '../auth/store'
import { getGoldAvailability } from '../companies/companyModules'
import { useCompaniesStore } from '../companies/store'
import { CommandFeedback, Reading } from '../settings/CompanyControls'
import {
  getProfile,
  needsVerification,
  saveProfile,
  type CompanyProfile,
  type CompanyScope,
} from '../settings/companySettingsApi'
import { settingsKey, useCommand } from '../settings/companySettingsHooks'
import type { CompanyLogoAccess } from './companyLogoAccess'
import { managerForSearch } from './managerSearch'
import { CompanyLogoEditor, CompanyMark, EditLink, ProfileDialog } from './ProfileEditors'

type Props = { companyId: string; logo: CompanyLogoAccess }
const activities = { mixed: 'Mixte', gold_trading: 'Or', transfer: 'Transferts' }
const fields = [
  { id: 'name', label: 'Nom de l’entreprise', title: 'Modifier le nom de l’entreprise', max: 120 },
  { id: 'contact', label: 'Contact', title: 'Modifier le contact', max: 80 },
  { id: 'address', label: 'Adresse', title: 'Modifier l’adresse', max: 240 },
] as const
type Field = (typeof fields)[number]
type Editor = { field: Field; initial: CompanyProfile }

export default function ManagerCompanyProfile({ companyId, logo }: Props) {
  const active = useCompaniesStore((state) => state.activeCompanyId)
  const session = useAuthStore((state) => state.accessToken)
  const [initialSession] = useState(session)
  const { data, isError } = useMe()
  const manager = data?.memberships.find((item) => item.companyId === companyId)
  const userId = managerForSearch(data, companyId)
  if (
    !manager || !userId || isError || companyId !== active || !session || session !== initialSession ||
    (logo.data && (logo.data.companyId !== companyId || logo.data.userId !== userId))
  ) {
    return <p role="status">L’accès aux paramètres de cette entreprise doit être vérifié.</p>
  }
  const scope = { companyId, companyName: manager.companyName, membershipId: manager.membershipId, userId }
  return (
    <CompanyDetails
      key={[userId, companyId, manager.membershipId].join('/')}
      scope={scope}
      logo={logo}
      notice={getGoldAvailability(manager)}
    />
  )
}

function CompanyDetails({
  scope, logo, notice,
}: {
  scope: CompanyScope
  logo: CompanyLogoAccess
  notice: string | null
}) {
  const client = useQueryClient()
  const [editor, setEditor] = useState<Editor>()
  const [saved, setSaved] = useState(false)
  const [denied, setDenied] = useState(false)
  const key = settingsKey(scope, 'profile')
  const query = useReadQuery({
    queryKey: key,
    queryFn: () => getProfile(scope.companyId),
    refetchOnMount: 'always',
    enabled: !denied,
  })
  const profile = query.data
  if (denied || (profile && profile.id !== scope.companyId))
    return <p role="alert">Accès au profil de l’entreprise refusé.</p>
  if (query.error || query.isPaused || !profile || !query.isFetchedAfterMount)
    return <Reading query={query} label="Profil de l’entreprise" />

  const row = (field: Field) => {
    const value = profile[field.id]
    return (
      <div className="personal-row" key={field.id}>
        <span>{field.label}</span>
        <div className="personal-contact">
          {value ? <strong>{value}</strong> : (
            <span className="muted">{field.id === 'address' ? 'Non renseignée' : 'Non renseigné'}</span>
          )}
          <EditLink
            label={field.title}
            onClick={() => {
              setSaved(false)
              setEditor({ field, initial: profile })
            }}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="akm-personal personal-company">
      <div className="personal-heading" role="group" aria-label="Profil de l’entreprise">
        <CompanyMark logo={logo.data?.logo} />
        <div className="personal-name">
          <h1>{profile.name}</h1>
        </div>
      </div>
      <div>
        {saved && <p className="personal-status" role="status">Modifications enregistrées.</p>}
        {row(fields[0])}
        <div className="personal-row">
          <span>Logo de l’entreprise</span>
          <CompanyLogoEditor access={logo} name={profile.name} />
        </div>
        {row(fields[1])}
        {row(fields[2])}
        <div className="personal-row">
          <span>Code de l’entreprise</span>
          <strong>{profile.code}</strong>
        </div>
        <div className="personal-row">
          <span>Activité</span>
          <div>
            <strong>{activities[profile.businessType]}</strong>
            {notice && <small>{notice}</small>}
          </div>
        </div>
        <div className="personal-row">
          <span>Devise de référence</span>
          <strong>{profile.baseCurrency}</strong>
        </div>
      </div>
      {editor && (
        <EditCompanyField
          {...editor}
          scope={scope}
          changed={profile.version !== editor.initial.version}
          deny={() => setDenied(true)}
          close={(verify) => {
            setEditor(undefined)
            if (verify) void query.refetch()
          }}
          done={(updated) => {
            setEditor(undefined)
            setSaved(true)
            client.setQueryData(key, updated)
            void client.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY })
          }}
        />
      )}
    </div>
  )
}

function EditCompanyField({
  field, initial, scope, changed, deny, close, done,
}: Editor & {
  scope: CompanyScope
  changed: boolean
  deny: () => void
  close: (verify: boolean) => void
  done: (updated: CompanyProfile) => void
}) {
  const [value, setValue] = useState(initial[field.id] ?? '')
  // The API requires the complete versioned identity, even for a single edit.
  const values = {
    name: initial.name ?? '',
    contact: initial.contact ?? '',
    address: initial.address ?? '',
    [field.id]: value.trim(),
  }
  const command = useCommand(scope, async () => {
    try {
      return await saveProfile(
        { ...values, version: initial.version, commandId: crypto.randomUUID() },
        scope.companyId,
      )
    } catch (error) {
      if (error instanceof AppApiError && [401, 403].includes(error.statusCode)) deny()
      throw error
    }
  })
  const error = command.error instanceof AppApiError ? command.error : null
  const details = error?.details
  const duplicate = error?.errorCode === 'COMPANY_ALREADY_EXISTS' &&
    details != null && typeof details === 'object' && 'fields' in details &&
    Array.isArray(details.fields) && details.fields.includes(field.id)
  const verify = changed || needsVerification(command.error) || (error?.statusCode === 409 && !duplicate)
  const missing = fields.find(({ id }) => id !== field.id && !values[id].trim())
  const blocked = verify || command.pending || command.wait > 0 || duplicate ||
    !value.trim() || value.trim() === initial[field.id] || !!missing
  return (
    <ProfileDialog title={field.title} busy={command.pending} onClose={() => close(verify)}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          if (!blocked) command.run(done)
        }}
      >
        <label htmlFor="company-field">{field.label}</label>
        <input
          id="company-field"
          name={field.id}
          value={value}
          maxLength={field.max}
          required
          disabled={command.pending || verify}
          aria-invalid={Boolean(duplicate)}
          aria-describedby={duplicate ? 'company-conflict' : undefined}
          onChange={(event) => {
            setValue(event.target.value)
            if (duplicate) command.reset()
          }}
        />
        {missing && <p role="alert">Complétez d’abord le champ « {missing.label} ».</p>}
        {duplicate && (
          <p className="red" role="alert" id="company-conflict">
            {field.id === 'contact'
              ? 'Ce contact est déjà utilisé. Indiquez un autre contact.'
              : 'Ce nom est déjà utilisé. Choisissez un autre nom.'}
          </p>
        )}
        {changed ? (
          <p role="alert">Le profil a changé. Consultez la dernière version avant de continuer.</p>
        ) : !duplicate && <CommandFeedback error={command.error} wait={command.wait} />}
        <div className="personal-dialog-actions">
          <button type="button" className="btn" disabled={command.pending} onClick={() => close(verify)}>
            {verify ? 'Vérifier le profil' : 'Annuler'}
          </button>
          <button type="submit" className="btn primary" disabled={blocked}>
            {command.pending ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </div>
      </form>
    </ProfileDialog>
  )
}
