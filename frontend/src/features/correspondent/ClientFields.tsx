import { useState } from 'react'
import { ChevronRight, Search, UserPlus } from 'lucide-react'
import Dialog, { money } from '../manager/Dialog'
import { PinAction } from './TransferActions'
import { matchingClients, type ClientRow } from './transferData'
import type { Props } from './types'

export function ClientForm({
  context,
  initial,
  name,
  done,
}: {
  context: Props
  initial?: ClientRow
  name?: string
  done: (id: string) => void
}) {
  const [fullName, setName] = useState(initial?.name ?? name ?? '')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [address, setAddress] = useState(initial?.address ?? '')
  const [notes, setNotes] = useState(initial?.notes ?? '')
  const phoneValid = /^\+?[\d(). -]+$/.test(phone.trim()) && phone.replace(/\D/g, '').length >= 6
  const duplicate = context.state.finance.clients.some(
    (client) =>
      client.id !== initial?.id && client.phone.replace(/\D/g, '') === phone.replace(/\D/g, ''),
  )

  return (
    <PinAction
      context={context}
      label={initial ? 'Enregistrer les modifications' : 'Créer la fiche'}
      disabled={!fullName.trim() || !phoneValid}
      needsPin={false}
      submit={() =>
        context.run('saveClient', {
          ...(initial && { id: initial.id }),
          name: fullName.trim(),
          phone: phone.trim(),
          address: address.trim(),
          notes: notes.trim(),
        })
      }
      done={(result) => done(String(result.id))}
    >
      <label>
        Nom complet
        <input
          required
          name="name"
          value={fullName}
          maxLength={100}
          autoComplete="off"
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        Téléphone
        <input
          required
          type="tel"
          name="phone"
          value={phone}
          maxLength={30}
          autoComplete="off"
          aria-invalid={!!phone && !phoneValid}
          onChange={(e) => setPhone(e.target.value)}
        />
      </label>
      {phone && !phoneValid && (
        <p className="red">Saisissez le numéro complet avec son indicatif si nécessaire.</p>
      )}
      {phoneValid && duplicate && (
        <p className="notice warn">
          Ce numéro apparaît déjà sur une autre fiche. Vérifiez le nom pour éviter un doublon.
        </p>
      )}
      <label>
        Adresse (facultatif)
        <input
          name="address"
          value={address}
          maxLength={200}
          autoComplete="off"
          onChange={(e) => setAddress(e.target.value)}
        />
      </label>
      <label>
        Notes personnelles (facultatif)
        <textarea
          name="notes"
          value={notes}
          maxLength={500}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
    </PinAction>
  )
}

export function ChooseClient({
  context,
  initial = '',
  select,
  close,
}: {
  context: Props
  initial?: string
  select: (id: string) => void
  close: () => void
}) {
  const [query, setQuery] = useState(initial)
  const [create, setCreate] = useState(false)
  const rows = matchingClients(context.state.finance.clients, query)
  const [limit, setLimit] = useState(20)
  return (
    <Dialog
      title={create ? 'Nouvelle fiche client' : 'Choisir un client'}
      onClose={() => {
        if (!context.pending) close()
      }}
      onBack={create ? () => setCreate(false) : undefined}
      backDisabled={context.pending}
      closeDisabled={context.pending}
    >
      {create ? (
        <ClientForm context={context} name={initial} done={select} />
      ) : (
        <>
          <label>
            Nom ou téléphone
            <input
              type="search"
              autoComplete="off"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setLimit(20)
              }}
            />
          </label>
          <button className="btn" onClick={() => setCreate(true)}>
            <UserPlus size={16} aria-hidden /> Créer une fiche client
          </button>
          {rows.length ? (
            <div>
              {rows.slice(0, limit).map((client) => (
                <button className="choice" key={client.id} onClick={() => select(client.id)}>
                  <span className="grow">
                    {client.name}
                    <small>{client.phone}</small>
                    <small>
                      {client.unresolved.length
                        ? 'Dette à vérifier'
                        : 'Dette · ' + money(client.debt, 'GNF', context.hidden)}
                    </small>
                  </span>
                  <ChevronRight size={16} aria-hidden />
                </button>
              ))}
              {rows.length > limit && (
                <button className="btn quiet" onClick={() => setLimit(limit + 20)}>
                  Voir les suivants
                </button>
              )}
            </div>
          ) : (
            <p role="status" className="note">
              {query ? 'Aucun client trouvé.' : 'Aucune fiche client pour le moment.'}
            </p>
          )}
        </>
      )}
    </Dialog>
  )
}

export function ClientSelection({
  client,
  picker,
  clear,
  required,
}: {
  client?: ClientRow
  picker: () => void
  clear?: () => void
  required?: boolean
}) {
  return (
    <div className="stacked">
      <div className="label">Client{required && !client && ' · fiche obligatoire'}</div>
      <button type="button" className="choice akc-person" onClick={picker}>
        {client ? (
          <>
            <span className="grow">
              {client.name}
              <small>{client.phone}</small>
            </span>
            <ChevronRight size={16} aria-hidden />
          </>
        ) : (
          <>
            <Search size={16} aria-hidden /> Choisir ou créer une fiche
          </>
        )}
      </button>
      {client && clear && (
        <button type="button" className="link meta" onClick={clear}>
          Saisir sans fiche
        </button>
      )}
    </div>
  )
}
