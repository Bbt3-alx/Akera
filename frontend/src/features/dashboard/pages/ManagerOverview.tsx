import { useState, type ReactNode } from 'react'
import { ArrowUpRight, Clock3, Eye, Landmark, ReceiptText, ScanLine, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useCompanyCash } from '../../companyCash/hooks.ts'
import type { CorrespondentTransaction } from '../../correspondentCollection/types.ts'
import type { CorrespondentOverview } from '../../correspondentCollection/viewModel.ts'

const zone = 'Africa/Bamako'
const day = new Intl.DateTimeFormat('fr-FR', { timeZone: zone, dateStyle: 'long' })
const time = new Intl.DateTimeFormat('fr-FR', { timeZone: zone, timeStyle: 'short' })
const number = new Intl.NumberFormat('fr-FR')
const formatAmount = (amount: number) => number.format(amount).replaceAll('\u202f', '\u00a0')
const payPath = '/app/correspondent-collections?tab=pay-by-code'
const filters = { all: 'Toutes', pending: 'En attente', paid: 'Payées', canceled: 'Annulées' }
const statuses = { pending: 'En attente', paid: 'Payé', canceled: 'Annulé' }

function SummaryCard({ icon, title, children, note }: {
  icon: ReactNode
  title: string
  children: ReactNode
  note: ReactNode
}) {
  return (
    <div className="ak-stat">
      <h2><span>{icon}</span>{title}</h2>
      <div className="ak-amount">{children}</div>
      <small>{note}</small>
    </div>
  )
}

function CashCard() {
  const { data, isLoading, isError } = useCompanyCash()
  return (
    <SummaryCard icon={<Wallet />} title="Caisse disponible"
      note={isLoading ? 'Chargement…' : isError || !data ? 'Solde indisponible' : 'Solde avant décaissement'}>
      {data && !isError ? <>{formatAmount(data.balance)} <em>{data.currency}</em></> : '—'}
    </SummaryCard>
  )
}

type Props = {
  company: string
  cashEnabled: boolean
  overview: CorrespondentOverview
  transactions: CorrespondentTransaction[]
}

export function ManagerOverview({ company, cashEnabled, overview, transactions }: Props) {
  const { heldBalances, pendingTransactionCount: count } = overview
  const totals = new Map<string, number>()
  for (const tx of transactions) {
    if (tx.status === 'pending') {
      totals.set(tx.payoutCurrency, (totals.get(tx.payoutCurrency) ?? 0) + tx.payoutAmount)
    }
  }

  return (
    <>
      <div className="ak-heading">
        <div><h1>Tableau de bord</h1><p>{company} / Gestionnaire</p></div>
        <Link to={payPath}><ScanLine size={18}/>Payer par code</Link>
      </div>
      <div className="ak-stats">
        {cashEnabled && <CashCard />}
        <SummaryCard icon={<Landmark />} title="Fonds des correspondants"
          note="Soldes détenus pour l’entreprise">
          {heldBalances.length ? heldBalances.map(({ balance, currency }) => (
            <div key={currency}>{formatAmount(balance)} <em>{currency}</em></div>
          )) : '—'}
        </SummaryCard>
        <SummaryCard icon={<Clock3 />} title="Paiements en attente"
          note={count ? Array.from(totals, ([unit, amount]) => formatAmount(amount) + ' ' + unit).join(' + ') + ' à remettre' : 'Aucun paiement en attente'}>
          {number.format(count)} <em>{count > 1 ? 'opérations' : 'opération'}</em>
        </SummaryCard>
      </div>
      <DailyTransactions transactions={transactions} />
      <div className="ak-summary">
        <span>Transactions payées <b>{overview.paidTransactionCount}</b></span>
        <span>Retraits en attente <b>{overview.pendingWithdrawalCount}</b></span>
        <span>Retraits confirmés <b>{overview.confirmedWithdrawalCount}</b></span>
      </div>
    </>
  )
}

function DailyTransactions({ transactions }: Pick<Props, 'transactions'>) {
  const [filter, setFilter] = useState('all')
  const today = day.format(new Date())
  const rows = transactions.filter((tx) => {
    const date = Date.parse(tx.createdAt)
    return Number.isFinite(date) && day.format(date) === today &&
      (filter === 'all' || filter === tx.status || (filter === 'paid' && tx.status === 'confirmed'))
  }).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))

  return (
    <section className="ak-list" aria-label="Transactions du jour">
      <div className="ak-list-head">
        <div><h2>Transactions du jour</h2><p>{today} · Heure de Bamako</p></div>
        <div className="ak-filters" role="group" aria-label="Filtrer par statut">
          {Object.entries(filters).map(([key, label]) => (
            <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>{label}</button>
          ))}
        </div>
      </div>
      <table aria-label="Transactions du jour">
        <thead><tr>{['Bénéficiaire', 'Code', 'Montant', 'Statut', 'Action'].map(title =>
          <th key={title} scope="col">{title}</th>)}</tr></thead>
        <tbody>{rows.slice(0, 10).map(tx => {
          const status = tx.status === 'confirmed' ? 'paid' : tx.status
          const initials = tx.beneficiaryName.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('')
          return (
            <tr key={tx.id}>
              <td><div className="ak-person">
                <span aria-hidden="true">{initials}</span>
                <div><strong>{tx.beneficiaryName}</strong><small>{time.format(Date.parse(tx.createdAt))}</small></div>
              </div></td>
              <td>{tx.transactionCode}</td>
              <td>{formatAmount(tx.payoutAmount)} {tx.payoutCurrency}</td>
              <td><span className="ak-status" data-status={status}>{statuses[status]}</span></td>
              <td><Link to={payPath} state={{ lookupCode: tx.transactionCode }}>
                {status === 'pending' ? <><ArrowUpRight/>Payer</> : status === 'paid'
                  ? <><ReceiptText/>Reçu</> : <><Eye/>Détails</>}
                <span className="sr-only"> {tx.transactionCode}</span>
              </Link></td>
            </tr>
          )
        })}</tbody>
      </table>
      {!rows.length && <p className="ak-empty" role="status">Aucune transaction pour cette sélection aujourd’hui.</p>}
      <Link className="ak-all" to="/app/correspondent-collections?tab=transactions">Voir toutes les transactions <ArrowUpRight size={16}/></Link>
    </section>
  )
}
