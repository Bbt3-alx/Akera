import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, ChevronRight, Moon, Sun } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { http } from '../../shared/api/http'
import { AppApiError } from '../../shared/api/types'
import { getStorageItem, setStorageItem } from '../../shared/lib/storage'
import { AUTH_ME_QUERY_KEY, useMe } from '../auth/hooks'
import { clearCompanyQueries } from '../companies/hooks'
import { useCompaniesStore } from '../companies/store'
import { MemberFields, OpeningSummary, RuleFields, type OpeningData } from './OpeningFields'
import OpeningPayments from './OpeningPayments'
import OpeningTreasury from './OpeningTreasury'
import './manager.css'
import './opening.css'

type Draft = { key: string; step: number; revision: number; data: OpeningData; updatedAt: string }
type Index = { drafts: Draft[]; configured: boolean }
const titles = [
  '',
  'Mes brouillons',
  'Entreprise et circuit',
  'Équipe et règles',
  'Espèces et transit',
  'Avoirs et créances',
  'Transferts en cours',
  'Engagements et incidents',
  'Situation d’ouverture',
]
const securityMessage = (e: unknown) => {
  if (e instanceof AppApiError) {
    if (e.errorCode === 'INVALID_TRANSACTION_PIN') return 'PIN incorrect. Vérifiez les six chiffres.'
    if (e.errorCode === 'COMPANY_ALREADY_EXISTS')
      return 'Le nom ou le contact est déjà utilisé. Modifiez les informations de l’entreprise.'
    if (e.statusCode === 401) return 'Vérifiez vos identifiants.'
    if (e.statusCode === 0) return 'Connexion interrompue. Vérifiez vos brouillons avant de réessayer.'
  }
  return e instanceof Error ? e.message : 'Ouverture indisponible.'
}

export default function Opening() {
  const location = useLocation()
  const navigate = useNavigate()
  const client = useQueryClient()
  const user = useMe().data?.user
  const initial = location.state?.initial
  const [step, setStep] = useState(initial ? 2 : 1)
  const [data, setData] = useState<OpeningData>(() => ({
    name: '',
    address: '',
    contact: '',
    baseCurrency: 'FCFA',
    mode: 'new',
    ...initial,
    members: [],
    cash: 0,
    cost: 0,
    estimated: false,
    settings: { rate: 0, threshold: 0, roundFCFA: 1, roundGNF: 1 },
  }))
  const [dark, setDark] = useState(() => getStorageItem('akera.manager.theme') !== 'light')
  const [key, setKey] = useState(() => crypto.randomUUID() as string)
  const revision = useRef(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [configured, setConfigured] = useState(false)
  const index = useQuery({
    queryKey: ['opening', user?.id],
    queryFn: () => http.get<Index, Index>('/manager/drafts'),
    retry: false,
    enabled: !!user,
  })
  const pinReady = configured || index.data?.configured
  const steps = data.mode === 'resume' ? [2, 3, 4, 5, 6, 7, 8] : [2, 3, 8]
  const pos = steps.indexOf(step)
  const form = useRef<HTMLFormElement>(null)
  const headline = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    headline.current?.focus()
  }, [step])
  const back = () =>
    navigate(location.state?.embedded ? '/app/companies/new' : '/create-company', {
      state: { initial: data },
    })
  function update(p: Partial<OpeningData>) {
    setData((d) => ({ ...d, ...p }))
    setSaved(false)
  }
  function show(n: number) {
    setStep(n)
    setError('')
    setSaved(false)
  }
  async function attempt(task: () => Promise<void>) {
    if (pending) return
    setPending(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(securityMessage(e))
    } finally {
      setPending(false)
    }
  }
  async function save(n: number) {
    const response = await http.put<unknown, Draft>('/manager/drafts/' + key, {
      step: n,
      revision: revision.current,
      data,
    })
    revision.current = response.revision
    setSaved(true)
  }
  const choose = (k: string) =>
    attempt(async () => {
      const draft = await http.get<Draft, Draft>('/manager/drafts/' + k)
      setData(draft.data)
      setKey(k)
      revision.current = draft.revision
      show(draft.step)
    })
  async function submit() {
    const fields = new FormData(form.current!)
    if (step === 3 && !pinReady) {
      if (fields.get('pin') !== fields.get('repeat')) throw Error('Les deux PIN doivent être identiques.')
      await http.post('/manager/pin', {
        transactionPin: fields.get('pin'),
        currentPassword: fields.get('password'),
      })
      setConfigured(true)
    }
    if (step === 8) {
      const response = await http.post<unknown, { companyId: string }>(
        '/manager/drafts/' + key + '/open',
        { transactionPin: fields.get('pin'), revision: revision.current },
      )
      clearCompanyQueries(client)
      useCompaniesStore.getState().setActiveCompanyId(response.companyId)
      await client.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY })
      navigate('/app/dashboard?espace=correspondants', { replace: true })
      return
    }
    const next = steps[pos + 1]
    await save(next)
    show(next)
  }
  const sub = { step, value: data, onChange: update, members: data.members }
  return (
    <div className="akm mgr ak-opening" data-theme={dark ? 'dark' : 'light'}>
      <header className="pair open-head">
        <button type="button" className="row" onClick={back}>
          <ArrowLeft size={17} />
          Akera
        </button>
        <div className="row">
          <span className="note">Correspondants / Transferts</span>
          <button
            className="icon"
            type="button"
            aria-label={dark ? 'Mode clair' : 'Mode sombre'}
            onClick={() => {
              setDark(!dark)
              setStorageItem('akera.manager.theme', dark ? 'light' : 'dark')
            }}
          >
            {dark ? <Sun size={17} /> : <Moon size={17} />}
          </button>
        </div>
      </header>
      <div className="open-inner">
        <aside>
          <h2>Ouverture</h2>
          <ol>
            {steps.map((n, i) => (
              <li key={n}>
                <button
                  type="button"
                  className="row"
                  disabled={pending || i >= pos}
                  aria-current={n === step ? 'step' : undefined}
                  onClick={() => show(n)}
                >
                  <span>{i < pos ? <Check size={14} /> : i + 1}</span>
                  {titles[n]}
                </button>
              </li>
            ))}
          </ol>
        </aside>
        <main className="formpage">
          <p className="note">
            {pos < 0 ? 'Ouverture de l’entreprise' : 'Étape ' + (pos + 1) + ' sur ' + steps.length}
          </p>
          <h1 tabIndex={-1} ref={headline}>
            {titles[step]}
          </h1>
          {index.isError ? (
            <div className="stack">
              <p role="alert">Vos brouillons sont indisponibles.</p>
              <button className="btn" onClick={() => void index.refetch()}>
                Réessayer
              </button>
            </div>
          ) : !index.data ? (
            <p role="status">Chargement des brouillons…</p>
          ) : step === 1 ? (
            <div className="stack">
              {!index.data.drafts.length && <p className="note">Aucune ouverture en attente.</p>}
              {index.data.drafts.map((d) => (
                <button disabled={pending} key={d.key} onClick={() => choose(d.key)} className="choice">
                  <span className="grow">
                    {d.data?.name || 'Entreprise sans nom'}
                    <small>
                      {titles[d.step]} · {new Date(d.updatedAt).toLocaleString('fr-FR')}
                    </small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
              <button className="btn primary large" onClick={() => show(2)}>
                Nouvelle entreprise
              </button>
              {error && <p role="alert">{error}</p>}
            </div>
          ) : (
            <form
              ref={form}
              onSubmit={(e) => {
                e.preventDefault()
                void attempt(submit)
              }}
            >
              <fieldset className="stack" disabled={pending} key={step}>
                {step === 2 && (
                  <>
                    <label>
                      Nom de l’entreprise
                      <input
                        required
                        value={data.name}
                        onChange={(e) => update({ name: e.target.value })}
                      />
                    </label>
                    <div className="duo">
                      <label>
                        Contact
                        <input
                          required
                          value={data.contact}
                          onChange={(e) => update({ contact: e.target.value })}
                        />
                      </label>
                      <label>
                        Devise de référence
                        <select
                          value={data.baseCurrency}
                          onChange={(e) => update({ baseCurrency: e.target.value as 'GNF' | 'FCFA' })}
                        >
                          <option>FCFA</option>
                          <option>GNF</option>
                        </select>
                      </label>
                    </div>
                    <label>
                      Adresse
                      <input
                        required
                        value={data.address}
                        onChange={(e) => update({ address: e.target.value })}
                      />
                    </label>
                    <h2>Point de départ</h2>
                    {(['new', 'resume'] as const).map((mode) => (
                      <label key={mode} className="open-mode">
                        <input
                          type="radio"
                          name="mode"
                          checked={data.mode === mode}
                          onChange={() => update({ mode })}
                        />
                        <span>
                          {mode === 'new' ? 'Nouvelle activité' : 'Reprendre une activité'}
                          <small>
                            {mode === 'new'
                              ? 'Ouvrir avec des soldes à zéro.'
                              : 'Reprendre les comptes, les transferts et les engagements en cours.'}
                          </small>
                        </span>
                      </label>
                    ))}
                    <button type="button" className="btn" onClick={back}>
                      Changer de circuit
                    </button>
                  </>
                )}
                {step === 3 && (
                  <>
                    <RuleFields value={data.settings} onChange={(settings) => update({ settings })} />
                    <h2>Équipe de départ</h2>
                    <p className="note">
                      Vous pouvez ouvrir sans attendre les acceptations. Les codes d’invitation seront
                      disponibles dans Équipe.
                    </p>
                    <MemberFields step={step} data={data} update={update} />
                    {!pinReady && (
                      <>
                        <h2>Créer mon PIN de transaction</h2>
                        <label>
                          Mot de passe Akera
                          <input
                            type="password"
                            name="password"
                            autoComplete="current-password"
                            required
                          />
                        </label>
                        <div className="duo">
                          {['pin', 'repeat'].map((name, i) => (
                            <label key={name}>
                              {i ? 'Répéter le PIN' : 'PIN à six chiffres'}
                              <input
                                type="password"
                                autoComplete="new-password"
                                inputMode="numeric"
                                name={name}
                                required
                                maxLength={6}
                                pattern="[0-9]{6}"
                              />
                            </label>
                          ))}
                        </div>
                      </>
                    )}
                  </>
                )}
                {step === 4 && (
                  <>
                    <p className="notice">
                      Comptez les espèces présentes dans chaque caisse. Saisissez les remises en transit
                      séparément.
                    </p>
                    <div className="duo">
                      <label>
                        Caisse principale en FCFA
                        <input
                          type="number"
                          required
                          min={0}
                          value={data.cash}
                          onChange={(e) => update({ cash: Number(e.target.value) })}
                        />
                      </label>
                      <label>
                        Coût moyen en GNF pour 1 FCFA
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={data.cost || ''}
                          required={data.cash > 0}
                          onChange={(e) => update({ cost: Number(e.target.value) })}
                        />
                      </label>
                    </div>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={data.estimated}
                        onChange={(e) => update({ estimated: e.target.checked })}
                      />
                      Ce coût moyen est une estimation
                    </label>
                  </>
                )}
                {step === 5 && (
                  <p className="note">
                    Renseignez les avoirs réels, remboursements déjà reçus compris. Les avances encore
                    dues ne sont pas du disponible.
                  </p>
                )}
                {(step === 4 || step === 5) && <MemberFields step={step} data={data} update={update} />}
                {[4, 5, 7].includes(step) && <OpeningTreasury {...sub} />}
                {[5, 6, 7].includes(step) && <OpeningPayments {...sub} />}
                {step === 8 && (
                  <>
                    <p className="note">
                      Sélectionnez une ligne pour la corriger. L’ouverture enregistre les soldes ensemble.
                      Le premier mouvement validé, y compris un solde initial, verrouille le circuit.
                    </p>
                    <OpeningSummary data={data} edit={show} />
                    <label>
                      PIN de transaction
                      <input
                        type="password"
                        name="pin"
                        autoComplete="off"
                        required
                        maxLength={6}
                        pattern="[0-9]{6}"
                        inputMode="numeric"
                      />
                    </label>
                  </>
                )}
                {error && (
                  <p className="notice warn" role="alert">
                    {error}
                  </p>
                )}
                {saved && <p role="status">Brouillon enregistré</p>}
                <footer className="formfoot">
                  <button
                    className="btn"
                    type="button"
                    onClick={() => (pos > 0 ? show(steps[pos - 1]) : back())}
                  >
                    Retour
                  </button>
                  {step !== 8 && (
                    <button className="btn" type="button" onClick={() => attempt(() => save(step))}>
                      Enregistrer le brouillon
                    </button>
                  )}
                  <button className="btn primary large" type="submit">
                    {pending
                      ? 'Enregistrement…'
                      : step === 8
                        ? 'Confirmer l’ouverture'
                        : steps[pos + 1] === 8
                          ? 'Vérifier les soldes'
                          : 'Continuer'}
                  </button>
                </footer>
              </fieldset>
            </form>
          )}
        </main>
      </div>
    </div>
  )
}
