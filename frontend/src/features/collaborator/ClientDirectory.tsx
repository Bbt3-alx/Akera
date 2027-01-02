import { useState } from 'react'
import { ChevronRight, UserPlus } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import { clean } from '../correspondent/transferData'
import { Confirmation } from './OperationControls'
import { Repayment } from './Repayment'
import type { Client, OperationProps } from './types'

type PickClient = { context: OperationProps; select: (id: string) => void; initial?: string }

function CreateClient({ context, select, initial }: PickClient) {
  const [name, setName] = useState(initial ?? '')
  const [phone, setPhone] = useState('')
  const number = phone.replace(/\D/g, '')
  const valid = /^\+?[\d(). -]+$/.test(phone.trim()) && number.length >= 6
  const exists = valid && context.state.clients.some((c) => c.phone.replace(/\D/g, '') === number)
  return (
    <Confirmation
      context={context}
      label="Créer la fiche"
      action="saveClient"
      payload={{ name: name.trim(), phone: phone.trim() }}
      disabled={!name.trim() || !valid}
      done={(result) => select(String(result.id))}
    >
      <label>
        Nom complet
        <input
          name="name"
          required
          maxLength={100}
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Téléphone
        <input
          type="tel"
          name="phone"
          required
          maxLength={30}
          autoComplete="off"
          value={phone}
          aria-invalid={!!phone && !valid}
          onChange={(e) => setPhone(e.target.value)}
        />
      </label>
      {phone && !valid && <p role="alert">Saisissez le numéro de téléphone complet.</p>}
      {exists && (
        <p className="notice warn">
          Ce numéro apparaît déjà sur une fiche. Vérifiez le nom avant de continuer.
        </p>
      )}
    </Confirmation>
  )
}

function Directory({
  context,
  select,
  initial,
  create,
  onlyDue,
}: PickClient & { create?: () => void; onlyDue?: boolean }) {
  const [query, setQuery] = useState(initial ?? '')
  const [limit, setLimit] = useState(25)
  const term = clean(query)
  const phone = term.replace(/[(). +-]/g, '')
  const rows = context.state.clients.filter(
    (c) =>
      (!onlyDue || c.debt > 0 || c.unresolved) &&
      (clean(c.name).includes(term) || (phone && c.phone.replace(/\D/g, '').includes(phone))),
  )
  return (
    <div className="stack acl-directory">
      <label>
        Rechercher un client
        <input
          type="search"
          placeholder="Nom ou téléphone"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setLimit(25)
          }}
        />
      </label>
      {create && (
        <button className="btn" type="button" onClick={create}>
          <UserPlus size={16} aria-hidden />
          Créer une fiche client
        </button>
      )}
      {!rows.length ? (
        <p role="status" className="empty note">
          {term
            ? 'Aucun client trouvé.'
            : onlyDue
              ? 'Aucune avance à encaisser.'
              : 'Aucune fiche dans cet établissement.'}
        </p>
      ) : (
        <div className="akc-client-index">
          <div className="akc-index-heading" aria-hidden>
            <span>Client</span>
            <span>Téléphone</span>
            <span>Dette restante</span>
          </div>
          {rows.slice(0, limit).map((c) => (
            <button
              type="button"
              className="akc-index-line"
              key={c.id}
              onClick={() => select(c.id)}
            >
              <span>{c.name}</span>
              <span>{c.phone}</span>
              <span>{c.unresolved ? 'À vérifier' : money(c.debt, 'GNF', context.hidden)}</span>
              <ChevronRight size={16} aria-hidden />
            </button>
          ))}
          {limit < rows.length && (
            <button type="button" className="btn quiet" onClick={() => setLimit(limit + 25)}>
              Voir plus de clients
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export function ClientPicker({
  context,
  select,
  initial,
  close,
}: PickClient & { close: () => void }) {
  const [create, setCreate] = useState(false)
  const cancel = () => {
    if (!context.pending) close()
  }
  return (
    <Dialog
      title={create ? 'Nouvelle fiche client' : 'Choisir un client'}
      onClose={cancel}
      onBack={create ? () => setCreate(false) : undefined}
      closeDisabled={context.pending}
      backDisabled={context.pending}
    >
      {create ? (
        <CreateClient context={context} select={select} initial={initial} />
      ) : (
        <Directory
          context={context}
          select={select}
          initial={initial}
          create={() => setCreate(true)}
        />
      )}
    </Dialog>
  )
}

function ClientRecord({ context, client }: { context: OperationProps; client: Client }) {
  const { state, navigate, hidden } = context
  const own = state.transfers.filter((t) => t.advance && t.clientId === client.id)
  return (
    <div className="stack">
      <div>
        <h3>{client.name}</h3>
        <p className="meta">{client.phone}</p>
      </div>
      {client.unresolved ? (
        <p className="notice warn">
          Demandez à {state.ownerName} de vérifier les anciennes avances de ce client.
        </p>
      ) : (
        <p className="pair">
          Dette restante <strong>{money(client.debt, 'GNF', hidden)}</strong>
        </p>
      )}
      {state.permissions.includes('advance') && !client.unresolved && (
        <button className="btn primary" onClick={() => navigate('advance', client.id)}>
          Nouvelle avance
        </button>
      )}
      {state.permissions.includes('repay') && (client.debt > 0 || client.unresolved) && (
        <button className="btn" onClick={() => navigate('repay', client.id)}>
          Encaisser un remboursement
        </button>
      )}
      {own.length > 0 && (
        <section className="stacked">
          <h3>Mes avances</h3>
          {own.map((t) => (
            <button key={t.id} className="choice" onClick={() => navigate('detail', t.id)}>
              <span className="grow">
                {t.beneficiary}
                <small>{t.externalRef ?? t.ref}</small>
              </span>
              <span>{money(t.debt, 'GNF', hidden)}</span>
              <ChevronRight size={16} aria-hidden />
            </button>
          ))}
        </section>
      )}
    </div>
  )
}

export function ClientDirectory(context: OperationProps) {
  const { state, page, navigate, pending } = context
  const [selected, setSelected] = useState(context.selected)
  const [creating, setCreating] = useState(false)
  const repay = page === 'repay'
  const client = state.clients.find((c) => c.id === selected)
  function close() {
    if (pending) return
    if (context.selected) context.close()
    else setSelected(undefined)
  }
  return (
    <div className="stack">
      <div className="titlebar">
        <h1>{repay ? 'Encaisser un remboursement' : 'Clients'}</h1>
        {!repay && (
          <button type="button" className="btn primary" onClick={() => navigate('advance')}>
            Nouvelle avance
          </button>
        )}
      </div>
      <Directory
        context={context}
        onlyDue={repay}
        select={setSelected}
        create={
          !repay && state.permissions.includes('advance') ? () => setCreating(true) : undefined
        }
      />
      {creating && (
        <Dialog
          title="Nouvelle fiche client"
          onClose={() => {
            if (!pending) setCreating(false)
          }}
          closeDisabled={pending}
        >
          <CreateClient
            context={context}
            select={(id) => {
              setCreating(false)
              setSelected(id)
            }}
          />
        </Dialog>
      )}
      {selected && (
        <Dialog
          title={repay ? 'Remboursement' : 'Fiche client'}
          onClose={close}
          closeDisabled={pending}
        >
          {repay ? (
            <Repayment context={context} client={client} close={close} />
          ) : client ? (
            <ClientRecord context={context} client={client} />
          ) : (
            <p role="alert">Cette fiche n’est plus disponible.</p>
          )}
        </Dialog>
      )}
    </div>
  )
}
