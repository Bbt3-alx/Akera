import Dialog from '../manager/Dialog'
import { ClientDirectory } from './ClientDirectory'
import { Collect } from './Collect'
import { TransferDetail } from './TransferDetail'
import type { OperationProps, Permission } from './types'
import './operations.css'

const required = {
  transfer: 'transfer',
  simulate: 'rate',
  advance: 'advance',
  clients: 'advance',
  repay: 'repay',
} satisfies Record<Exclude<OperationProps['page'], 'detail'>, Permission>

export default function Operations(context: OperationProps) {
  const { page, state, selected, close } = context
  const key = JSON.stringify([
    state.companyId,
    state.memberId,
    state.userId,
    page,
    selected,
    state.permissions,
  ])
  if (page === 'detail') {
    // Only the personal transfer projection can open a detail, never a report row.
    const transfer = state.transfers.find((row) => row.id === selected)
    return transfer ? (
      <TransferDetail key={key} context={context} transfer={transfer} />
    ) : (
      <Dialog title="Transfert indisponible" onClose={close}>
        <p role="alert">Ce transfert n’est pas disponible dans votre activité.</p>
      </Dialog>
    )
  }
  if (!state.permissions.includes(required[page])) {
    return (
      <div className="stack">
        <p role="alert">Vous n’avez plus accès à cette opération.</p>
        <button className="btn" type="button" onClick={close}>
          Retour
        </button>
      </div>
    )
  }
  if (page === 'clients' || page === 'repay') return <ClientDirectory key={key} {...context} />
  return <Collect key={key} {...context} />
}
