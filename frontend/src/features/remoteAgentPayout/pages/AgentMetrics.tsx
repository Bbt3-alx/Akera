import { Banknote, Clock3, LockKeyhole, Users, Wallet } from 'lucide-react'
import type { buildRemoteAgentDashboardModel } from '../viewModel.ts'
import { formatFcfaAmount } from '../viewModel.ts'
import './agents.css'

export function AgentMetrics({ model }: { model: ReturnType<typeof buildRemoteAgentDashboardModel> }) {
  const manager = model.managerMetrics
  const agent = model.agentMetrics
  const cards = model.role === 'manager' ? [
    { title: 'Solde des caisses actives', icon: Wallet, value: formatFcfaAmount(manager.totalBalance),
      info: manager.activeGroupCount + (manager.activeGroupCount === 1 ? ' groupe actif' : ' groupes actifs') },
    { title: 'Paiements en attente', icon: Clock3, value: manager.pendingPayoutCount, info: 'Débit au paiement' },
    { title: 'Paiements du jour', icon: Banknote, value: formatFcfaAmount(manager.paidTodayAmount),
      info: 'Dépôts du jour · ' + formatFcfaAmount(manager.depositsTodayAmount) },
  ] : [
    { title: 'Mes paiements du jour', icon: Banknote, value: formatFcfaAmount(agent.myPaidTodayAmount),
      info: agent.myPaidTodayCount + (agent.myPaidTodayCount === 1 ? ' paiement' : ' paiements') },
    { title: 'Mes dépôts du jour', icon: Users, value: formatFcfaAmount(agent.myDepositsTodayAmount),
      info: agent.activeGroupCount + (agent.activeGroupCount === 1 ? ' groupe actif' : ' groupes actifs') },
    { title: 'PIN de transaction', icon: LockKeyhole, value: agent.transactionPinConfigured ? 'Configuré' : 'À configurer',
      info: agent.permissionLabels.join(' · ') || 'Aucune permission' },
  ]

  return (
    <div className="ra-metrics">
      {cards.map(({ title, icon: Icon, value, info }) => (
        <div className="ra-metric" key={title}>
          <h2><span><Icon /></span>{title}</h2>
          <strong>{value}</strong>
          <small>{info}</small>
        </div>
      ))}
    </div>
  )
}
