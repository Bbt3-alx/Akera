import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import {
  AuthField,
  AuthHeader,
  AuthNotice,
  AuthPage,
  BrandMark,
  PrimaryButton,
} from '../../shared/components/AuthUI'
import { useMe } from '../auth/hooks'
import { logout } from '../auth/api'
import { clearCompanyQueries } from '../companies/hooks'
import { useCompaniesStore } from '../companies/store'
import { joinUrl, labels, localApi, spacePath, type Space, type useLocalSpaces } from './accessData'

function useEnterSpace() {
  const navigate = useNavigate()
  const client = useQueryClient()
  return (space: Space) => {
    clearCompanyQueries(client)
    useCompaniesStore.getState().clearActiveCompanyId()
    navigate(spacePath(space))
  }
}

export function AccessList({ spaces }: { spaces: ReturnType<typeof useLocalSpaces> }) {
  const enter = useEnterSpace()
  return (
    <section className="mt-6 w-full max-w-xl" aria-label="Mes établissements">
      {spaces.isLoading ? (
        <p role="status">Recherche de vos établissements…</p>
      ) : spaces.isError || spaces.isPaused ? (
        <p role="alert" className="text-sm text-red-800">
          Établissements indisponibles.{' '}
          <button type="button" className="underline" onClick={() => void spaces.refetch()}>
            Réessayer
          </button>
        </p>
      ) : spaces.data?.length ? (
        <>
          <h2 className="mb-2 text-lg font-semibold">Mes établissements</h2>
          {spaces.data.map((space) => (
            <button
              type="button"
              key={spacePath(space)}
              onClick={() => enter(space)}
              className="flex min-h-14 w-full items-center justify-between gap-3 border-b border-slate-300 py-3 text-left hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-700"
            >
              <span className="min-w-0 break-words">
                <strong className="block font-semibold">{space.companyName}</strong>
                <span className="text-sm text-slate-600">
                  Établissement de {space.ownerName} · Collaborateur
                </span>
              </span>
              <ArrowRight aria-hidden size={18} className="shrink-0" />
            </button>
          ))}
        </>
      ) : null}
      <Link
        className="inline-flex min-h-11 items-center text-sm font-medium text-indigo-800 underline underline-offset-4"
        to={joinUrl}
      >
        Rejoindre un établissement
      </Link>
    </section>
  )
}

export default function JoinEstablishment() {
  const me = useMe()
  const [preview, setPreview] = useState<Space>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const code = useRef('')
  const pending = useRef(false)
  const enter = useEnterSpace()
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const form = event.currentTarget
    pending.current = true
    setBusy(true)
    setError('')
    try {
      if (!preview) code.current = String(new FormData(form).get('invitationCode') ?? '').trim()
      const response = await http.post<unknown, Space>(
        localApi + (preview ? '/accept' : '/preview'),
        { invitationCode: code.current, preview },
        { timeout: 15000 },
      )
      if (!form.isConnected) return
      if (preview) {
        if (response.companyId !== preview.companyId || response.memberId !== preview.memberId)
          throw Error()
        enter(response)
      } else {
        setPreview(response)
      }
    } catch (e) {
      if (!form.isConnected) return
      setPreview(undefined)
      code.current = ''
      setError(
        e instanceof AppApiError && e.statusCode === 409
          ? 'Les conditions ont changé. Vérifiez à nouveau l’invitation.'
          : e instanceof AppApiError && e.statusCode === 429
            ? 'Trop de tentatives. Patientez avant de réessayer.'
            : preview && (!(e instanceof AppApiError) || !e.statusCode || e.statusCode >= 500)
              ? 'Acceptation à vérifier. Consultez vos espaces avant de réessayer.'
              : 'Invitation indisponible. Vérifiez votre adresse et le code ou demandez une nouvelle invitation.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return (
    <AuthPage>
      <BrandMark showIcon={false} />
      <AuthHeader title="Rejoindre un établissement" subtitle={me.data?.user.email} />
      <form
        key={preview ? 'confirm' : 'code'}
        className="auth-form"
        onSubmit={submit}
        aria-busy={busy}
      >
        {error && <AuthNotice>{error}</AuthNotice>}
        {preview ? (
          <div className="break-words">
            <h2
              className="text-lg font-semibold"
              tabIndex={-1}
              ref={(node) => {
                if (node) node.focus()
              }}
            >
              {preview.companyName}
            </h2>
            <p className="mt-1">Établissement de {preview.ownerName}</p>
            <h3 className="mt-5 text-sm font-medium">Mes autorisations</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {preview.permissions.map((key) => (
                <li key={key}>{labels[key]}</li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <AuthField
              id="local-invite"
              label="Code d’invitation"
              type="text"
              name="invitationCode"
              autoComplete="off"
              required
              maxLength={100}
              spellCheck={false}
              autoCapitalize="none"
              autoFocus
              readOnly={busy}
            />
            <p className="text-sm text-slate-600">
              Utilisez le code reçu du correspondant et l’adresse e-mail invitée.
            </p>
          </>
        )}
        <PrimaryButton disabled={busy}>
          {preview
            ? busy
              ? 'Acceptation…'
              : 'Accepter l’invitation'
            : busy
              ? 'Vérification…'
              : 'Vérifier l’invitation'}
        </PrimaryButton>
        {preview && (
          <button
            type="button"
            className="auth-secondary-link"
            disabled={busy}
            onClick={() => {
              code.current = ''
              setPreview(undefined)
            }}
          >
            Saisir un autre code
          </button>
        )}
      </form>
      <div className="auth-footer flex flex-wrap justify-between gap-4">
        <Link className="auth-secondary-link" to="/select-company">
          Mes espaces
        </Link>
        <button
          type="button"
          className="auth-secondary-link"
          onClick={() => void logout()}
          disabled={busy}
        >
          Se déconnecter
        </button>
      </div>
    </AuthPage>
  )
}
