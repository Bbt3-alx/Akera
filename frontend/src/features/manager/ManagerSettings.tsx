import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpRight,
  Building2,
  ChevronRight,
  ClipboardList,
  KeyRound,
  Layers,
  LogOut,
  Mail,
  Moon,
  Percent,
  ShieldCheck,
  Sun,
  Users,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import { useMe } from '../auth/hooks'
import { logout } from '../auth/api'
import { useAcceptInvitation, useMyInvitations, useRejectInvitation } from '../invitations/hooks'
import { money } from './Dialog'
import { ZeroDefaultAmount } from './ZeroDefaultAmount'
import { CompanySettings } from '../settings/CompanySettings'
import { MyCompanies } from '../settings/MyCompanies'
import { Recovery } from '../settings/Recovery'
import {
  useChangeTransactionPin,
  useSetupTransactionPin,
  useTransactionPinStatus,
} from '../security/hooks'
import { setupTransactionPinSchema, changeTransactionPinSchema } from '../security/viewModel'
import type { ManagerProps } from './types'
import '../settings/settings.css'

type Props = ManagerProps & { theme: 'dark' | 'light'; toggleTheme: () => void }
const formatRate = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 8 })
const fieldRate = (n: number) => Number((n * 5000).toFixed(8))

function PinField({ label, name }: { label: string; name: string }) {
  return (
    <label>
      {label}
      <input
        required
        type="password"
        name={name}
        autoComplete="off"
        maxLength={6}
        pattern="[0-9]{6}"
        inputMode="numeric"
        placeholder="6 chiffres"
      />
    </label>
  )
}

function ReceivedInvitations({ hidden }: { hidden: boolean }) {
  const inbox = useMyInvitations(true)
  const accept = useAcceptInvitation()
  const reject = useRejectInvitation()
  const busy = accept.isPending || reject.isPending
  const [message, setMessage] = useState('')
  const invitations = inbox.data?.filter((i) => i.status === 'pending')
  const decide = async (id: string, join: boolean) => {
    if (busy) return
    accept.reset()
    reject.reset()
    setMessage('')
    try {
      await (join ? accept : reject).mutateAsync(id)
      setMessage(
        join
          ? 'Invitation acceptée. Retrouvez cette entreprise dans « Mes entreprises ».'
          : 'Invitation refusée.',
      )
    } catch {
      // L’erreur de la mutation reste affichée sous la liste.
    }
  }
  return (
    <section className="stack akm-form">
      <h1>Invitations reçues</h1>
      {inbox.error || inbox.isPaused ? (
        <div className="stack">
          <p role="alert">Les invitations sont indisponibles.</p>
          <button className="btn" onClick={() => void inbox.refetch()}>
            Réessayer
          </button>
        </div>
      ) : !invitations ? (
        <p role="status">Chargement…</p>
      ) : !invitations.length ? (
        <p className="note">Aucune invitation en attente.</p>
      ) : (
        invitations.map((invite) => (
          <article className="stack" key={invite.id}>
            <h2>{typeof invite.company === 'string' ? invite.company : invite.company.name}</h2>
            <p>
              {invite.role === 'employee' ? 'Employé' : 'Partenaire'} · Expire le{' '}
              {new Date(invite.expiresAt).toLocaleDateString('fr-FR')}
            </p>
            {invite.currency && invite.startingBalance != null && (
              <p>Solde initial · {money(invite.startingBalance, invite.currency, hidden)}</p>
            )}
            <div className="formfoot">
              <button className="btn" disabled={busy} onClick={() => void decide(invite.id, false)}>
                Refuser
              </button>
              <button
                className="btn primary"
                disabled={busy}
                onClick={() => void decide(invite.id, true)}
              >
                Accepter
              </button>
            </div>
          </article>
        ))
      )}
      <p role="status">{message}</p>
      <p role="alert">{(accept.error ?? reject.error)?.message}</p>
    </section>
  )
}

function Security() {
  const status = useTransactionPinStatus()
  const setup = useSetupTransactionPin()
  const change = useChangeTransactionPin()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const configured = status.data?.configured
  const busy = setup.isPending || change.isPending
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setNotice('')
    setError('')
    const form = event.currentTarget
    const data = new FormData(form)
    const currentPassword = data.get('password')
    try {
      if (configured) {
        const payload = changeTransactionPinSchema.parse({
          currentTransactionPin: data.get('current'),
          newTransactionPin: data.get('next'),
          confirmNewTransactionPin: data.get('confirm'),
          currentPassword,
        })
        await change.mutateAsync({
          currentPassword: payload.currentPassword,
          currentTransactionPin: payload.currentTransactionPin,
          newTransactionPin: payload.newTransactionPin,
        })
      } else {
        const payload = setupTransactionPinSchema.parse({
          transactionPin: data.get('next'),
          confirmTransactionPin: data.get('confirm'),
          currentPassword,
        })
        await setup.mutateAsync({
          currentPassword: payload.currentPassword,
          transactionPin: payload.transactionPin,
        })
      }
      setNotice(configured ? 'PIN modifié.' : 'PIN créé.')
    } catch (e) {
      setError(
        data.get('next') !== data.get('confirm')
          ? 'Les deux saisies du nouveau PIN doivent être identiques.'
          : e instanceof Error
            ? e.message
            : 'Impossible de confirmer la modification.',
      )
    } finally {
      form.reset()
    }
  }
  return (
    <section className="stack akm-form">
      <h1>PIN de transaction</h1>
      {status.error || status.isPaused ? (
        <div className="stack">
          <p role="alert">Le statut du PIN est indisponible.</p>
          <button className="btn" onClick={() => void status.refetch()}>
            Réessayer
          </button>
        </div>
      ) : !status.data ? (
        <p role="status">Vérification du PIN…</p>
      ) : (
        <form key={String(configured)} className="stack" onSubmit={submit}>
          {configured && <PinField label="PIN actuel" name="current" />}
          <div className="duo">
            <PinField label="Nouveau PIN" name="next" />
            <PinField label="Confirmer le PIN" name="confirm" />
          </div>
          <label>
            Mot de passe actuel
            <input type="password" name="password" required autoComplete="current-password" />
          </label>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          <div className="formfoot">
            <button disabled={busy} className="btn large primary">
              {busy ? 'Confirmation…' : configured ? 'Changer le PIN' : 'Créer mon PIN'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

function Rates({ state, run, pending, go }: ManagerProps) {
  const rules = state.settings
  const [rate, setRate] = useState(String(fieldRate(rules.rate)))
  const [threshold, setThreshold] = useState(String(rules.threshold))
  const [revision, setRevision] = useState(state.revision)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const overrides = state.members.filter((m) => m.role === 'correspondent' && m.rate)
  const resets = Number(rate) !== fieldRate(rules.rate) && overrides.length > 0
  const stale = revision !== state.revision && !pending
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending || stale) return
    const form = event.currentTarget
    const data = new FormData(form)
    setError('')
    setSaved(false)
    try {
      await run('settings', {
        rate: Number(rate) === fieldRate(rules.rate) ? rules.rate : Number(rate) / 5000,
        roundGNF: Number(data.get('gnf')),
        roundFCFA: Number(data.get('fcfa')),
        threshold: Number(threshold),
        pin: data.get('pin'),
      })
      setSaved(true)
      setRevision(state.revision + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Les paramètres n’ont pas été enregistrés.')
    } finally {
      const pin = form.elements.namedItem('pin')
      if (pin instanceof HTMLInputElement) pin.value = ''
    }
  }
  return (
    <section className="stack akm-form">
      <h1>Taux et règles de paiement</h1>
      <form className="stack" onSubmit={submit} onChange={() => setSaved(false)}>
        <label>
          Taux général en GNF pour 5 000 FCFA
          <input
            type="number"
            inputMode="decimal"
            required
            min="0.000001"
            step="any"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
          <small>
            {Number(rate) > 0
              ? formatRate(Number(rate) / 5000) + ' GNF pour 1 FCFA'
              : 'Renseignez un taux positif.'}
          </small>
        </label>
        {resets && (
          <label className="notice warn check">
            <input key={rate} type="checkbox" required />
            Je confirme la réinitialisation des taux individuels pour les prochaines opérations. Les
            transferts confirmés gardent leur taux.
          </label>
        )}
        <div className="duo">
          <label>
            Multiple en GNF
            <input
              type="number"
              name="gnf"
              required
              inputMode="numeric"
              min="1"
              defaultValue={rules.roundGNF}
            />
            <small>Arrondi supérieur si les FCFA sont fixés.</small>
          </label>
          <label>
            Multiple en FCFA
            <input
              type="number"
              name="fcfa"
              required
              inputMode="numeric"
              min="1"
              defaultValue={rules.roundFCFA}
            />
            <small>Arrondi inférieur si les GNF sont fixés.</small>
          </label>
        </div>
        <label>
          Seuil de conservation des références de la pièce en FCFA
          <ZeroDefaultAmount name="threshold" value={threshold} onValue={setThreshold} />
          <small>
            Contrôlez l’identité à chaque retrait. À partir de ce montant initial, le type et le numéro de
            pièce sont obligatoires.
          </small>
        </label>
        <PinField label="PIN de transaction" name="pin" />
        {stale && (
          <p role="alert">
            Ces données ont changé. Rouvrez les paramètres pour vérifier les nouvelles valeurs.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Règles enregistrées.</p>}
        <footer className="formfoot">
          <button className="btn primary large" disabled={pending || stale}>
            Enregistrer les règles
          </button>
        </footer>
      </form>
      <h2>Taux individuels</h2>
      <div>
        {overrides.map((m) => (
          <button key={m.id} className="choice" onClick={() => go('team', m.id)}>
            <span className="grow">{m.name}</span>
            <span>{formatRate(fieldRate(m.rate!))} GNF pour 5 000 FCFA</span>
            <ChevronRight size={16} />
          </button>
        ))}
        <button className="btn quiet" onClick={() => go('team')}>
          Choisir un correspondant <ChevronRight size={16} />
        </button>
      </div>
    </section>
  )
}

export default function ManagerSettings(props: Props) {
  const { go, page, selected, state, toggleTheme, theme } = props
  const { data } = useMe()
  if (!data) return <p role="status">Vérification de l’accès…</p>
  const { user } = data
  const link = (Icon: LucideIcon, label: string, to: string, id?: string) => (
    <button className="choice" onClick={() => go(to, id)}>
      <Icon size={17} />
      <span className="grow">{label}</span>
      <ChevronRight size={16} />
    </button>
  )
  const themeButton = (
    <button className="choice" onClick={toggleTheme}>
      {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}Passer en mode{' '}
      {theme === 'dark' ? 'clair' : 'sombre'}
    </button>
  )
  if (page === 'settings' && !selected)
    return (
      <div className="stack akm-form">
        <h1>Paramètres</h1>
        <section>
          <h2>{state.companyName}</h2>
          {link(Building2, 'Profil de l’entreprise', 'settings', 'company')}
          {link(Users, 'Membres et invitations', 'team')}
          {link(Percent, 'Taux et règles de paiement', 'rates')}
          {link(ClipboardList, 'Audit et rapprochement', 'audit')}
        </section>
        <section>
          <h2>Compte</h2>
          {link(UserRound, 'Mon profil', 'profile')}
          {link(KeyRound, 'PIN de transaction', 'security')}
          {link(Layers, 'Mes entreprises', 'settings', 'companies')}
          {link(Mail, 'Invitations reçues', 'settings', 'received')}
          {link(ShieldCheck, 'Reprise d’entreprise', 'settings', 'recovery')}
          {themeButton}
        </section>
      </div>
    )
  return (
    <>
      <button className="btn quiet akm-back" onClick={() => go('settings')}>
        <ArrowLeft size={16} />
        Paramètres
      </button>
      {page === 'security' ? (
        <Security />
      ) : page === 'rates' ? (
        <Rates {...props} />
      ) : selected === 'received' ? (
        <ReceivedInvitations hidden={props.hidden} />
      ) : page === 'profile' ? (
        <section className="stack akm-form">
          <h1>Mon profil</h1>
          <dl>
            <div className="line">
              <dt>Nom</dt>
              <dd>
                {user.firstName} {user.lastName}
              </dd>
            </div>
            <div className="line">
              <dt>Adresse e-mail</dt>
              <dd>{user.email}</dd>
            </div>
            <div className="line">
              <dt>Entreprise</dt>
              <dd>{state.companyName} · Gestionnaire</dd>
            </div>
          </dl>
          <div>
            {link(Layers, 'Mes entreprises', 'settings', 'companies')}
            {link(KeyRound, 'PIN de transaction', 'security')}
            {themeButton}
            <button className="choice" onClick={() => void logout()}>
              <LogOut size={17} />
              Se déconnecter
            </button>
          </div>
        </section>
      ) : (
        <div className="ak-settings akm-governance" data-theme={theme}>
          {selected === 'company' ? (
            <CompanySettings companyId={state.companyId} section="company" />
          ) : selected === 'recovery' ? (
            <Recovery userId={user.id} admin={false} />
          ) : (
            <>
              <div className="group akm-company-links">
                <button className="ak-link" onClick={() => go('settings', 'received')}>
                  <Mail size={16} />
                  Invitations reçues
                </button>
                <Link className="ak-link" to="/app/companies/new">
                  Créer une entreprise
                  <ArrowUpRight size={16} />
                </Link>
              </div>
              <MyCompanies userId={user.id} />
            </>
          )}
        </div>
      )}
    </>
  )
}
