import {
  ArrowRight,
  Banknote,
  ChevronRight,
  HandCoins,
  LockKeyhole,
  Percent,
  Send,
  Wallet,
} from 'lucide-react'
import { money } from '../manager/Dialog'
import { useTransactionPinStatus } from '../security/hooks'
import { dateTime, formatRate } from './transferData'
import type { Props } from './types'

const status = {
  pending: 'À payer',
  partial: 'Partiel',
  paid: 'Payé',
  suspended: 'Suspendu',
  cancelled: 'Annulé',
  incident: 'Incident',
  verify: 'À vérifier',
}

export default function Home({ state: s, name, go, hidden }: Props & { name: string }) {
  const pin = useTransactionPinStatus(true, s.userId)
  const f = s.finance
  const gnf = (n: number) => money(n, 'GNF', hidden)
  const orders = s.orders.filter((o) => !o.cancelled && o.sent < o.amount)
  const funds = [
    ['Avoir de l’entreprise', s.held, 'cash', Wallet],
    ['Sur ordre', s.locked, 'orders', LockKeyhole],
    ['Pour restitution', s.refund, 'transactions', HandCoins],
    ['Hors réservations locales', s.available, 'cash', Banknote],
  ] as const
  return (
    <>
      <div className="titlebar">
        <h1>Bonjour, {name}</h1>
      </div>
      <div className="group shortcuts akc-actions">
        <button className="btn primary" onClick={() => go('new')}>
          <Send size={16} />
          Nouveau transfert
        </button>
        <button className="btn" onClick={() => go('advances')}>
          <HandCoins size={16} />
          Avances
        </button>
        <button className="btn" onClick={() => go('orders')}>
          <Banknote size={16} />
          Ordres{orders.length ? ' · ' + orders.length : ''}
        </button>
        <button className="btn" onClick={() => go('rates')}>
          <Percent size={16} />
          Taux
        </button>
      </div>
      {pin.data?.configured === false && (
        <div className="notice pair">
          <span>Créez votre PIN à 6 chiffres pour confirmer vos opérations.</span>
          <button className="btn" onClick={() => go('pin')}>
            Créer mon PIN
          </button>
        </div>
      )}
      {f.incomplete > 0 && (
        <button className="choice" onClick={() => go('transactions')}>
          <span className="grow">
            Dossiers à compléter · {f.incomplete}
            <small>Les montants privés inconnus sont exclus des soldes.</small>
          </span>
          <ChevronRight size={16} />
        </button>
      )}
      <div className="cards akc-overview">
        <section className="card">
          <div className="cap">
            <h2>Caisse physique</h2>
            <button className="icon" aria-label="Détail de la caisse" onClick={() => go('cash')}>
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="balance">
            <div className="value">{gnf(f.physical)}</div>
            <p className="note">Espèces de l’entreprise et fonds privés</p>
          </div>
          <div className="ledger">
            {funds.map(([label, amount, page, Icon]) => (
              <button className="account" key={label} onClick={() => go(page)}>
                <span className="round">
                  <Icon size={16} />
                </span>
                {label}
                <span className="money">{gnf(amount)}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="card">
          <div className="cap">
            <h2>Bénéfices disponibles</h2>
            <button className="icon" aria-label="Détail des bénéfices" onClick={() => go('profits')}>
              <ChevronRight size={18} />
            </button>
          </div>
          <div className="balance">
            <div className="value">{gnf(f.available)}</div>
            <p className="note">Après les retraits et les couvertures</p>
            <dl>
              <div className="line">
                <dt>Marge en attente</dt>
                <dd>{gnf(f.pending)}</dd>
              </div>
              <div className="line">
                <dt>Créances clients</dt>
                <dd>{gnf(f.debt)}</dd>
              </div>
              <div className="line">
                <dt>Taux client</dt>
                <dd>{s.clientRate ? formatRate(s.clientRate) + ' GNF / FCFA' : 'Non défini'}</dd>
              </div>
            </dl>
          </div>
          <div className="footlink">
            <button className="btn quiet" onClick={() => go('profits')}>
              Voir mes bénéfices <ArrowRight size={16} />
            </button>
          </div>
        </section>
      </div>
      <section>
        <div className="pair section-title">
          <h2>Transferts récents</h2>
          <button className="btn quiet" onClick={() => go('transactions')}>
            Tout voir <ArrowRight size={16} />
          </button>
        </div>
        {!s.transfers.length && (
          <p className="empty note">Votre premier transfert apparaîtra ici après confirmation.</p>
        )}
        {s.transfers.slice(0, 6).map((t) => (
          <button className="akc-row" key={t.id} onClick={() => go('transactions', t.id)}>
            <span>
              {t.client}
              <small>
                {dateTime(t.at)} · {t.ref}
              </small>
            </span>
            <span>
              {t.beneficiary}
              <small>{t.advance ? 'Avance' : 'Comptant'}</small>
            </span>
            <span className={t.status === 'paid' ? 'green' : 'muted'}>{status[t.status]}</span>
            <strong>{money(t.total, 'FCFA', hidden)}</strong>
          </button>
        ))}
      </section>
    </>
  )
}
