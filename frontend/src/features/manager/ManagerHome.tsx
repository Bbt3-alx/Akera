import { useId, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  ArrowLeftRight,
  ArrowRight,
  Banknote,
  ChartLine,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock,
  HandCoins,
  Info,
  LockKeyhole,
  RefreshCw,
  Send,
  Table2,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import type { ManagerProps, ManagerState } from './types'
import { money } from './Dialog'
import { PaymentRows } from './Payments'

const day = 86_400_000
const label = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Africa/Bamako',
})
const fullDate = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Africa/Bamako',
})

// Les deux guichets sont à UTC. Dérouler les mouvements à rebours depuis le disponible observé.
function balances({ movements, cash, openedAt }: ManagerState) {
  const end = Math.floor(new Date().getTime() / day)
  const first = openedAt ? Math.floor(Date.parse(openedAt) / day) : end - 29
  const deltas = new Map<number, number>()
  for (const movement of movements) {
    if (movement.cashId !== 'main') continue
    const key = Math.floor(Date.parse(movement.at) / day)
    deltas.set(key, (deltas.get(key) ?? 0) + movement.amount)
  }
  const daily = []
  let value = cash.main
  for (let i = end; i > end - 30 && i >= first; i--) {
    daily.push({ date: label.format(i * day), at: i * day, value })
    value -= deltas.get(i) ?? 0
  }
  return { daily: daily.reverse(), change: cash.main - value }
}

function History({ values }: { values: ReturnType<typeof balances>['daily'] }) {
  const id = useId()
  const [active, setActive] = useState<number | null>(null)
  if (values.length < 2)
    return <div className="empty note">La courbe sera disponible après deux jours d’activité.</div>
  const amounts = values.map((d) => d.value)
  const max = Math.max(...amounts)
  const min = Math.min(...amounts)
  const step = 460 / (amounts.length - 1)
  const y = (v: number) => (max === min ? 84 : 135 - (99 * (v - min)) / (max - min))
  const path = amounts
    .map((n, i) => {
      if (!i) return 'M0,' + y(n)
      return (
        'C' +
        [(i - 0.58) * step, y(amounts[i - 1]), (i - 0.42) * step, y(n), i * step, y(n)].join(' ')
      )
    })
    .join(' ')
  const ticks = new Set(
    Array.from({ length: 5 }, (_, i) => Math.round((i * (values.length - 1)) / 4)),
  )
  const last = values.length - 1
  const index = Math.min(active ?? last, last)
  const selected = values[index]
  const date = fullDate.format(selected.at)
  const amount = money(selected.value)
  const x = (100 * index) / last + '%'
  function point(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    if (!width) return
    const nearest = Math.round(((event.clientX - left) / width) * last)
    setActive(Math.max(0, Math.min(last, nearest)))
  }
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    const { key } = event
    if (key === 'Home') setActive(0)
    else if (key === 'End') setActive(last)
    else if (key === 'ArrowLeft' || key === 'ArrowDown') setActive(Math.max(0, index - 1))
    else if (key === 'ArrowRight' || key === 'ArrowUp') setActive(Math.min(last, index + 1))
    else if (key === 'Escape') setActive(null)
    else return
    event.preventDefault()
  }
  return (
    <figure
      className="chart blue"
      aria-label={
        'Du ' +
        values[0].date +
        ' au ' +
        values.at(-1)?.date +
        ', minimum ' +
        money(min) +
        ', maximum ' +
        money(max)
      }
    >
      <div
        className="balance-plot"
        role="slider"
        tabIndex={0}
        aria-label="Solde quotidien de la caisse principale"
        aria-valuemin={1}
        aria-valuemax={values.length}
        aria-valuenow={index + 1}
        aria-valuetext={date + ', ' + amount}
        onPointerMove={point}
        onPointerDown={(event) => {
          event.currentTarget.focus({ preventScroll: true })
          point(event)
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== 'touch') setActive(null)
        }}
        onPointerCancel={() => setActive(null)}
        onFocus={() => setActive((day) => day ?? last)}
        onBlur={() => setActive(null)}
        onKeyDown={navigate}
      >
        <svg
          aria-hidden="true"
          className="trend"
          viewBox="0 0 460 160"
          preserveAspectRatio="none"
          style={
            active === null
              ? undefined
              : {
                  maskImage:
                    'linear-gradient(to right, black ' + x + ', rgb(0 0 0 / 35%) ' + x + ')',
                }
          }
        >
          <defs>
            <linearGradient id={id} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".28" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".035" />
            </linearGradient>
          </defs>
          <path d={path + ' L460,160 L0,160 Z'} fill={'url(#' + id + ')'} />
          <path
            d={path}
            vectorEffect="non-scaling-stroke"
            stroke="currentColor"
            strokeWidth="1.1"
            fill="none"
          />
        </svg>
        {active !== null && (
          <div className="balance-cursor" aria-hidden="true">
            <span className="balance-guide" style={{ left: x }} />
            <span
              className="balance-point"
              style={{ left: x, top: (y(selected.value) / 160) * 100 + '%' }}
            />
            <div className="balance-caption">
              <div className="balance-tip" style={{ left: x, transform: 'translateX(-' + x + ')' }}>
                {date}
                <strong>{amount}</strong>
              </div>
            </div>
          </div>
        )}
      </div>
      <figcaption className="keys">
        {Array.from(ticks, (i) => (
          <span key={i}>{values[i].date}</span>
        ))}
      </figcaption>
    </figure>
  )
}

function Balance({ state, go, hidden }: ManagerProps) {
  const [table, setTable] = useState(false)
  const { daily, change } = balances(state)
  return (
    <section className="card">
      <div className="cap">
        <div className="bal-left">
          <div className="row">
            Caisse principale
            <button className="icon" aria-label="Détail du solde" onClick={() => go('cash')}>
              <Info size={16} />
            </button>
          </div>
          <div className="value">{money(state.cash.main, 'FCFA', hidden)}</div>
        </div>
        <div className="toggle">
          <button
            className="icon"
            aria-label="Courbe des soldes"
            aria-pressed={!table}
            onClick={() => setTable(false)}
          >
            <ChartLine size={17} />
          </button>
          <button
            className="icon"
            aria-label="Derniers soldes"
            aria-pressed={table}
            onClick={() => setTable(true)}
          >
            <Table2 size={17} />
          </button>
        </div>
      </div>
      <div className="balance pair">
        <span>30 derniers jours</span>
        {hidden ? (
          <span>••••</span>
        ) : (
          <span className={change < 0 ? 'red' : 'green'}>
            {change > 0 ? '↗ +' : change < 0 ? '↘ ' : ''}
            {money(change)}
          </span>
        )}
      </div>
      {table ? (
        <dl className="balance">
          {daily
            .slice(-4)
            .reverse()
            .map((item) => (
              <div className="line" key={item.date}>
                <dt>{item.date}</dt>
                <dd className="money">{money(item.value, 'FCFA', hidden)}</dd>
              </div>
            ))}
        </dl>
      ) : hidden ? (
        <div className="empty muted">Soldes masqués</div>
      ) : (
        <History values={daily} />
      )}
    </section>
  )
}

function TreasurySummary({ state, go, hidden }: ManagerProps) {
  const { reserves, transits } = state
  const blocked = transits
    .filter((t) => t.status === 'blocked')
    .reduce((sum, t) => sum + t.amount, 0)
  const pending = transits
    .filter((t) => t.status === 'pending')
    .reduce((sum, t) => sum + t.amount, 0)
  const account = (
    Icon: LucideIcon,
    text: string,
    value: number,
    currency: string,
    page: string,
    selected?: string,
  ) => (
    <button className="account" onClick={() => go(page, selected)}>
      <span className="round">
        <Icon size={17} />
      </span>
      <span>{text}</span>
      <span className="money">{money(value, currency, hidden)}</span>
    </button>
  )
  return (
    <section className="card">
      <div className="cap">
        <div className="row">Trésorerie</div>
        <button className="icon" aria-label="Détail des caisses" onClick={() => go('cash')}>
          <ChevronRight size={17} />
        </button>
      </div>
      <div className="ledger">
        {account(Wallet, 'Chez les correspondants', reserves.held, 'GNF', 'reservations')}
        {account(LockKeyhole, 'Réservés', reserves.reserved, 'GNF', 'reservations')}
        {account(Banknote, 'GNF libres', reserves.free, 'GNF', 'reservations')}
        {account(Clock, 'En transit', pending + blocked, 'FCFA', 'transit')}
        {account(CircleAlert, 'Dont bloqués', blocked, 'FCFA', 'transit', 'blocked')}
      </div>
      <div className="footlink">
        <button className="btn quiet" onClick={() => go('cash')}>
          Voir les caisses <ArrowRight size={16} />
        </button>
      </div>
    </section>
  )
}

export default function ManagerHome(
  props: ManagerProps & { firstName: string; quick: () => void },
) {
  const { firstName, quick, state, hidden, go } = props
  const rows = [...state.transfers].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 5)
  const incidents = state.incidents.filter((i) => !i.closedAt).length
  const unverified = state.transfers.filter((t) => t.status === 'verify')
  return (
    <>
      <div className="titlebar">
        <h1>{firstName ? 'Bonjour, ' + firstName : 'Bonjour'}</h1>
      </div>
      <div className="group shortcuts">
        <button className="btn primary" onClick={() => go('pay')}>
          <Send size={16} />
          Payer
        </button>
        <button className="btn extra" onClick={() => go('transactions')}>
          <ArrowLeftRight size={16} />
          Transactions
        </button>
        <button className="btn extra" onClick={() => go('exchange')}>
          <RefreshCw size={16} />
          Change
        </button>
        <button className="btn extra" onClick={() => go('orders')}>
          <HandCoins size={16} />
          Retraits
        </button>
        <button className="btn extra" onClick={() => go('cash')}>
          <Wallet size={16} />
          Caisses
        </button>
        <button className="btn mobile" onClick={quick}>
          <ChevronDown size={16} />
          Plus
        </button>
      </div>
      <div className="cards">
        <Balance {...props} />
        <TreasurySummary {...props} />
      </div>
      <section>
        <div className="pair section-title">
          <h2>Transferts récents</h2>
          <button className="btn quiet" onClick={() => go('transactions')}>
            Tout voir <ArrowRight size={16} />
          </button>
        </div>
        {rows.length ? (
          <PaymentRows rows={rows} hidden={hidden} onSelect={(id) => go('transactions', id)} />
        ) : (
          <div className="empty note">
            Les transferts confirmés par vos correspondants apparaîtront ici.
          </div>
        )}
      </section>
      <div className="row akm-control-links">
        {unverified.length > 0 && (
          <button className="btn" onClick={() => go('transactions', 'verify')}>
            À vérifier · {unverified.length} ·{' '}
            {money(
              unverified.reduce((n, t) => n + t.total - t.paid, 0),
              'FCFA',
              hidden,
            )}
          </button>
        )}
        <button className="btn quiet" onClick={() => go('incidents')}>
          Incidents {incidents > 0 && <span className="badge wait">{incidents}</span>}
        </button>
        <button className="btn quiet" onClick={() => go('results')}>
          Résultats
        </button>
        <button className="btn quiet" onClick={() => go('audit')}>
          Audit et rapprochement
        </button>
      </div>
    </>
  )
}
