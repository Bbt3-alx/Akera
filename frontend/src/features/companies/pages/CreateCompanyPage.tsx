import { zodResolver } from '@hookform/resolvers/zod'
import { Building2, Gem, Network, UsersRound, X } from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
import { useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { useQueryClient } from '@tanstack/react-query'

import {
  AuthField,
  AuthNotice,
  PrimaryButton,
} from '../../../shared/components/AuthUI.tsx'
import { AppApiError } from '../../../shared/api/types.ts'
import { getFrenchErrorMessage } from '../../../shared/utils/frenchError.ts'
import { AUTH_ME_QUERY_KEY } from '../../auth/hooks.ts'
import { useCreateCompany } from '../hooks.ts'
import { toCreateCompanyPayload } from '../onboarding.ts'
import { CompanyAuthPage } from './CompanyAuthPage.tsx'
import { useCompaniesStore } from '../store.ts'

const schema = z.object({
  name: z.string().trim().min(1, 'Le nom de l’entreprise est requis.'),
  address: z.string().trim().min(1, 'L’adresse est requise.'),
  contact: z.string().trim().min(1, 'Le contact est requis.'),
  baseCurrency: z.enum(['FCFA', 'GNF']),
  activity: z.enum(['correspondents', 'agents', 'gold', 'mixed']),
})
type Values = z.infer<typeof schema>

const activities = [
  {
    value: 'correspondents',
    title: 'Correspondants / transferts',
    description: 'Gestion des flux financiers',
    icon: UsersRound,
  },
  {
    value: 'agents',
    title: 'Agents distants',
    description: 'Réseau de distribution',
    icon: Network,
  },
  {
    value: 'gold',
    title: 'Or',
    description: 'Caisse de l’entreprise. Négoce d’or indisponible.',
    icon: Gem,
  },
  {
    value: 'mixed',
    title: 'Mixte',
    description: 'Correspondants et agents distants. Négoce d’or indisponible.',
    icon: Building2,
  },
] as const

export function CreateCompanyPage({
  variant = 'standalone',
}: {
  variant?: 'standalone' | 'embedded'
}) {
  const embedded = variant === 'embedded'
  const initial = useLocation().state?.initial
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const mutation = useCreateCompany()
  const setCompany = useCompaniesStore((state) => state.setActiveCompanyId)
  const {
    control,
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
    setError,
    setFocus,
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: initial?.name ?? '',
      address: initial?.address ?? '',
      contact: initial?.contact ?? '',
      baseCurrency: initial?.baseCurrency ?? 'FCFA',
      activity: 'correspondents',
    },
  })
  const conflictId = errors.root?.conflict ? 'company-conflict' : undefined
  const activity = useWatch({ control, name: 'activity' })

  const submit = handleSubmit((values) => {
    if (values.activity === 'correspondents') {
      navigate('/ouvrir-correspondants', { state: { initial: values, embedded } })
      return
    }
    const businessType =
      values.activity === 'gold'
        ? 'gold_trading'
        : values.activity === 'mixed'
          ? 'mixed'
          : 'transfer'
    mutation.mutate(
      toCreateCompanyPayload({
        name: values.name,
        address: values.address,
        contact: values.contact,
        baseCurrency: values.baseCurrency,
        businessType,
        // Mixed companies always include both workflows on the server.
        transferWorkflowSelection: values.activity === 'agents'
          ? 'remote_agent_payout'
          : 'correspondent_collection',
      }),
      {
        onError(error) {
          if (error instanceof AppApiError && error.statusCode === 409 && error.errorCode === 'COMPANY_ALREADY_EXISTS') {
            const details = error.details
            const fields = details && typeof details === 'object' && 'fields' in details && Array.isArray(details.fields)
              ? details.fields
              : []
            const name = fields.includes('name')
            const contact = fields.includes('contact')
            if (name) {
              setError('name', { message: 'Ce nom est déjà utilisé. Choisissez un autre nom.' })
            }
            if (contact) {
              setError('contact', { message: 'Ce contact est déjà utilisé. Indiquez un autre contact.' })
            }
            if (!name && !contact) {
              // Older APIs do not identify which of the two fields conflicts.
              setError('root.conflict', { message: 'Le nom ou le contact est déjà utilisé. Vérifiez ces deux champs.' })
            }
            setFocus(contact && !name ? 'contact' : 'name')
            return
          }
          setError('root.server', { message: getFrenchErrorMessage(error) ?? undefined })
        },
        async onSuccess(response) {
          const id = response.membership.companyId
          setCompany(id)
          await queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY })
          if (useCompaniesStore.getState().activeCompanyId === id) {
            navigate(embedded ? '/app/dashboard' : '/onboarding/ready', { replace: true })
          }
        },
      },
    )
  })

  const content = (
    <section className={embedded ? 'company-creation w-full max-w-3xl' : 'company-creation'}>
      <div className="mb-7 flex items-start justify-between border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-4xl font-bold tracking-tight">Créer une entreprise</h1>
          <p className="mt-3 text-slate-600">Choisissez les services utiles à votre entreprise.</p>
        </div>
        {!embedded ? (
          <button aria-label="Fermer" className="p-2" onClick={() => navigate('/welcome')} type="button">
            <X size={25} />
          </button>
        ) : null}
      </div>
      <form className="auth-form" onSubmit={submit}>
        <fieldset className="min-w-0">
          <legend className="auth-label mb-3">Type d’activité</legend>
          <div className="auth-choice-grid">
            {activities.map(({ description, icon: Icon, title, value }) => (
              <label className="auth-choice" key={value}>
                <input type="radio" value={value} {...register('activity')} />
                <Icon aria-hidden="true" className="shrink-0" size={22} />
                <span>
                  <strong>{title}</strong>
                  <span>{description}</span>
                </span>
              </label>
            ))}
          </div>
          <p className="mt-3 text-sm text-slate-700" role="status">
            {activity === 'gold' || activity === 'mixed'
              ? 'Les achats, ventes, expéditions et règlements d’or sont indisponibles dans Akera.'
              : null}
          </p>
        </fieldset>
        {errors.root?.conflict ? (
          <p className="auth-field__error" id={conflictId} role="alert">
            {errors.root.conflict.message}
          </p>
        ) : null}
        <AuthField
          aria-describedby={conflictId}
          error={errors.name?.message}
          id="company-name"
          label="Nom de l’entreprise"
          placeholder="Ex. Akera Holding"
          {...register('name')}
        />
        <div className="auth-form-row">
          <AuthField
            error={errors.address?.message}
            id="company-address"
            label="Adresse"
            placeholder="Bamako, Mali"
            {...register('address')}
          />
          <AuthField
            aria-describedby={conflictId}
            error={errors.contact?.message}
            id="company-contact"
            label="Contact"
            placeholder="+223 70 00 00 00"
            {...register('contact')}
          />
        </div>
        <div>
          <label className="auth-label" htmlFor="base-currency">Devise principale</label>
          <select className="auth-select" id="base-currency" {...register('baseCurrency')}>
            <option value="FCFA">FCFA</option>
            <option value="GNF">GNF</option>
          </select>
        </div>
        {errors.root?.server ? (
          <AuthNotice>{errors.root.server.message}</AuthNotice>
        ) : null}
        {activity === 'correspondents' && <button className="auth-ghost" type="button"
          onClick={() => navigate('/ouvrir-correspondants', { state: { embedded } })}>
          Retrouver mes brouillons d’ouverture
        </button>}
        <div className="auth-actions">
          <button className="auth-ghost" onClick={() => navigate(embedded ? '/app/dashboard' : '/welcome')} type="button">
            Annuler
          </button>
          <PrimaryButton disabled={isSubmitting || mutation.isPending || mutation.isSuccess}>
            {mutation.isPending ? 'Création…' : activity === 'correspondents' ? 'Préparer l’ouverture' : 'Créer l’entreprise'}
          </PrimaryButton>
        </div>
      </form>
    </section>
  )

  return embedded ? content : <CompanyAuthPage wide>{content}</CompanyAuthPage>
}
