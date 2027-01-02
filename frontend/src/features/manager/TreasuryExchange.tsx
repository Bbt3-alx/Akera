import { ReportLink } from '../reports/Reports'
import { useState } from 'react'
import { ArrowDownLeft, Download, HandCoins, Plus } from 'lucide-react'
import Dialog, { money } from './Dialog'
import { Command, Filter, Item, Line, NumberField, Reason } from './TreasuryControls'
import type { ManagerProps } from './types'
import type { Exchange } from './treasuryTypes'

const date = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { timeZone: 'UTC' })
const rate = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 6 }) + ' GNF par FCFA'
const settled = (e: Exchange) => e.gnf === e.delivered && e.fcfa === e.received

function downloadStatement(name: string, agreements: Exchange[]) {
  const text = (input: string) => {
    const value = input.replace(/[\r\n\t]/g, ' ').trim()
    return '"' + (/^[=+@-]/.test(value) ? "'" : '') + value.replaceAll('"', '""') + '"'
  }
  const rows = [
    [
      'Acheteur',
      'Date',
      'Référence',
      'GNF convenus',
      'FCFA convenus',
      'GNF remis',
      'FCFA récupérés',
      'GNF à remettre',
      'FCFA à recevoir',
    ],
    ...agreements.map((e) => [
      text(name),
      date(e.at),
      text(e.ref),
      e.gnf,
      e.fcfa,
      e.delivered,
      e.received,
      e.gnf - e.delivered,
      e.fcfa - e.received,
    ]),
  ]
  const documentUrl = URL.createObjectURL(
    new Blob(['\uFEFF' + rows.map((row) => row.join(';')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  )
  const a = document.createElement('a')
  a.href = documentUrl
  a.download = 'releve-acheteur-' + new Date().toISOString().slice(0, 10) + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(documentUrl), 1000)
}

export default function TreasuryExchange(api: ManagerProps) {
  const { state: s, go, hidden, page, selected } = api
  const linkedBuyer = page === 'exchange' && s.buyers.find((b) => selected === 'buyer:' + b.id)
  const [view, setView] = useState(linkedBuyer ? 'buyer' : '')
  const [buyerId, setBuyerId] = useState(linkedBuyer ? linkedBuyer.id : '')
  const [sourceBuyer, setSourceBuyer] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [gnf, setGnf] = useState(0)
  const [fcfa, setFcfa] = useState(0)
  const [partner, setPartner] = useState('')
  const [collector, setCollector] = useState('')
  const [copied, setCopied] = useState(false)
  const g = (v: number) => money(v, 'GNF', hidden)
  const f = (v: number) => money(v, 'FCFA', hidden)
  const member = (key: string) => s.members.find((m) => m.id === key)?.name || 'Ancien membre'
  const buyer = (key: string) => s.buyers.find((b) => b.id === key)?.name || 'Acheteur'
  const change = s.exchanges.find((e) => e.id === selected)
  const order = s.orders.find((o) => o.id === selected)
  const selectedBuyer = s.buyers.find((b) => b.id === buyerId)
  const account = s.members.find((m) => m.id === selectedBuyer?.memberId && m.status !== 'revoked')
  const agreements = s.exchanges.filter((e) => e.buyerId === buyerId)
  const orderEntry = s.reserves.entries.find((e) => e.id === change?.id)
  const unassigned = orderEntry ? orderEntry.covered - orderEntry.locked : 0
  const assigned = s.orders.filter((o) => o.exchangeId === selected)
  const pickups = s.transits.filter((t) => t.exchangeId === selected)
  const entrusted = pickups
    .filter((t) => t.status === 'requested')
    .reduce((n, t) => n + (t.requested ?? 0), 0)
  const outstanding = change ? change.fcfa - change.received - entrusted : 0
  const available = (key: string) => {
    const held = s.members.find((m) => m.id === key)?.gnf ?? 0
    const locked = s.orders
      .filter((o) => !o.cancelled && o.correspondentId === key)
      .reduce((n, o) => n + o.amount - o.sent, 0)
    const refunds = s.reserves.entries
      .filter((e) => e.correspondentId === key)
      .reduce((n, e) => n + e.covered, 0)
    return Math.min(unassigned, held - locked - refunds)
  }
  const remaining = order && !order.cancelled ? order.amount - order.sent : 0
  const close = () => {
    setView('')
    setSourceBuyer('')
    setGnf(0)
    setFcfa(0)
    setPartner('')
    setCollector('')
    setCopied(false)
  }
  const showBuyer = (key: string) => {
    setBuyerId(key)
    setCopied(false)
    setView('buyer')
  }
  const back = () => {
    close()
    if (view === 'create' && sourceBuyer) showBuyer(sourceBuyer)
    else if (view === 'add' || (view === 'buyer' && !change)) setView('buyers')
  }
  const matches = (terms: string[]) => terms.join(' ').toLowerCase().includes(search.trim().toLowerCase())
  const visibleOrders = s.orders.filter(
    (o) =>
      matches([o.ref, o.recipient, member(o.correspondentId)]) &&
      (!status || status === (o.cancelled ? 'cancel' : o.sent === o.amount ? 'done' : 'open')),
  )
  const visibleChanges = s.exchanges.filter(
    (e) => matches([e.ref, buyer(e.buyerId)]) && (!status || status === (settled(e) ? 'done' : 'open')),
  )
  const isOrder = page === 'orders'
  const modalTitle: Record<string, string> = {
    buyers: 'Acheteurs',
    add: 'Nouvel acheteur',
    firstBuyer: 'Nouvel acheteur',
    buyer: 'Fiche acheteur',
    create: 'Nouveau change',
    order: 'Émettre un ordre de retrait',
    cancel: 'Annuler le reliquat',
    pickup: 'Récupérer les FCFA',
  }
  const start = () => {
    setBuyerId('')
    setView(s.buyers.length ? 'create' : 'firstBuyer')
  }
  return (
    <div className="tr-list">
      <div className="titlebar">
        <h1>{isOrder ? 'Ordre de retrait' : 'Change partenaire'}</h1>
        <ReportLink go={go} topic={isOrder ? 'orders' : 'exchange'} />
        {isOrder ? (
          <button className="btn" onClick={() => go('exchange')}>
            Choisir un change
          </button>
        ) : (
          <div className="row">
            <button className="btn" onClick={() => setView('buyers')}>
              Acheteurs
            </button>
            <button className="btn primary" onClick={start}>
              <Plus size={16} />
              Nouveau change
            </button>
          </div>
        )}
      </div>
      <div className="stack">
        <Filter
          label={isOrder ? 'Correspondant, destinataire ou référence' : 'Acheteur ou référence'}
          search={search}
          setSearch={setSearch}
          status={status}
          setStatus={setStatus}
          options={
            isOrder
              ? { open: 'En cours', done: 'Exécuté', cancel: 'Annulé' }
              : { open: 'En cours', done: 'Soldé' }
          }
        />
        {!isOrder && (
          <div className="pair">
            <span className="note">GNF libres · {g(s.reserves.free)}</span>
            <button className="link" onClick={() => go('reservations')}>
              Réservations et priorités
            </button>
          </div>
        )}
        {isOrder ? (
          <div>
            {visibleOrders
              .slice()
              .reverse()
              .map((o) => (
                <Item
                  key={o.id}
                  name={member(o.correspondentId) + ' → ' + o.recipient}
                  meta={o.ref + ' · ' + date(o.at)}
                  onClick={() => go('orders', o.id)}
                >
                  {money(o.cancelled ? 0 : o.amount - o.sent, o.currency || 'GNF', hidden)}
                  <small>
                    {o.cancelled ? 'Annulé' : o.sent === o.amount ? 'Exécuté' : 'Reste à remettre'}
                  </small>
                </Item>
              ))}
            {!visibleOrders.length && (
              <p className="note">
                Aucun ordre pour cette sélection. Ouvrez un change pour affecter les GNF.
              </p>
            )}
          </div>
        ) : (
          <div>
            {visibleChanges
              .slice()
              .reverse()
              .map((e) => (
                <Item
                  key={e.id}
                  name={buyer(e.buyerId)}
                  meta={e.ref + ' · ' + date(e.at) + (settled(e) ? ' · Soldé' : ' · En cours')}
                  onClick={() => go('exchange', e.id)}
                >
                  {g(e.gnf - e.delivered)} à remettre
                  <small>{f(e.fcfa - e.received)} à recevoir</small>
                </Item>
              ))}
            {!visibleChanges.length && <p className="note">Aucun accord pour cette sélection.</p>}
          </div>
        )}
      </div>
      {!view && change && (
        <Dialog title={'Accord · ' + change.ref} onClose={() => go('exchange')} onBack={api.goBack}>
          <div className="tr-list stack">
            <div className="pair">
              <button className="link" onClick={() => showBuyer(change.buyerId)}>
                {buyer(change.buyerId)}
              </button>
              <span className="badge">{settled(change) ? 'Soldé' : 'En cours'}</span>
            </div>
            <div className="value">{g(change.gnf)}</div>
            <p className="note">
              {date(change.at)} · {hidden ? 'Taux masqué' : rate(change.gnf / change.fcfa)}
            </p>
            <dl>
              <Line label="GNF déjà remis">{g(change.delivered)}</Line>
              <Line label="Restant à remettre">{g(change.gnf - change.delivered)}</Line>
              <Line label="Réservation globale">{g(unassigned)}</Line>
              <Line label="Part sur ordre">{g(orderEntry?.locked ?? 0)}</Line>
              <Line label="À couvrir">{g(orderEntry?.missing ?? 0)}</Line>
              <Line label="Hors réservation">{g(s.reserves.free)}</Line>
            </dl>
            <div className="row">
              {unassigned > 0 && (
                <button className="btn primary" onClick={() => setView('order')}>
                  <HandCoins size={16} />
                  Ordre de retrait
                </button>
              )}
              <button className="btn" onClick={() => go('reservations')}>
                Priorités
              </button>
            </div>
            {!!assigned.length && (
              <div>
                {assigned.map((o) => (
                  <Item key={o.id} name={o.recipient} meta={o.ref} onClick={() => go('orders', o.id)}>
                    {o.cancelled ? 'Annulé' : g(o.amount - o.sent)}
                  </Item>
                ))}
              </div>
            )}
            <h3>Règlement en FCFA</h3>
            <dl>
              <Line label="Montant convenu">{f(change.fcfa)}</Line>
              <Line label="Récupéré et confirmé">{f(change.received)}</Line>
              <Line label="Encore dû par le partenaire">{f(change.fcfa - change.received)}</Line>
              {entrusted > 0 && <Line label="Dont à récupérer par un employé">{f(entrusted)}</Line>}
            </dl>
            {outstanding > 0 && (
              <div>
                <button className="btn" onClick={() => setView('pickup')}>
                  <ArrowDownLeft size={16} />
                  Récupérer les FCFA
                </button>
              </div>
            )}
            {!!pickups.length && (
              <div>
                {pickups.map((t) => (
                  <Item
                    key={t.id}
                    name={t.ref}
                    meta={t.employeeId ? member(t.employeeId) : 'Récupération directe'}
                    onClick={() => go('transit', t.id)}
                  >
                    {f(t.status === 'requested' ? (t.requested ?? 0) : t.amount)}
                  </Item>
                ))}
              </div>
            )}
          </div>
        </Dialog>
      )}
      {!view && order && (
        <Dialog title="Retrait chez un correspondant" onClose={() => go('orders')} onBack={api.goBack}>
          <div className="tr-list stack">
            <h3>
              {order.ref} · {member(order.correspondentId)}
            </h3>
            <p className="note">Destinataire · {order.recipient}</p>
            <dl>
              <Line label="Ordre initial">{money(order.amount, order.currency || 'GNF', hidden)}</Line>
              <Line label="Déjà remis">{money(order.sent, order.currency || 'GNF', hidden)}</Line>
              <Line label="Solde réservé">{g(remaining)}</Line>
            </dl>
            {order.deliveries.map((d, i) => (
              <p key={i}>
                {date(d.at)} · {d.actor} · {g(d.amount)}
              </p>
            ))}
            {order.cancelled ? (
              <p className="note">Annulé · {order.reason}</p>
            ) : remaining > 0 ? (
              <>
                <p className="note">
                  Sans expiration. Le correspondant confirme chaque remise. Un reliquat annulé revient à
                  l’accord actif.
                </p>
                <div>
                  <button className="btn" onClick={() => setView('cancel')}>
                    Annuler le reliquat
                  </button>
                </div>
              </>
            ) : (
              <p>Ordre exécuté</p>
            )}
            {order.exchangeId && (
              <button className="link" onClick={() => go('exchange', order.exchangeId)}>
                Retrouver le change
              </button>
            )}
          </div>
        </Dialog>
      )}
      {view && (
        <Dialog
          title={modalTitle[view]}
          onClose={linkedBuyer ? () => go('exchange') : close}
          onBack={linkedBuyer && view === 'buyer' ? api.goBack : back}
          backDisabled={api.pending}
        >
          <div className="tr-list stack">
            {view === 'buyers' && (
              <>
                <div>
                  <button className="btn primary" onClick={() => setView('add')}>
                    Ajouter un acheteur
                  </button>
                </div>
                <div>
                  {s.buyers.map((b) => (
                    <Item key={b.id} name={b.name} meta={b.ref} onClick={() => showBuyer(b.id)}>
                      {s.exchanges.filter((e) => e.buyerId === b.id && !settled(e)).length} en cours
                    </Item>
                  ))}
                </div>
              </>
            )}
            {(view === 'add' || view === 'firstBuyer') && (
              <Command
                api={api}
                action="buyerSave"
                submit="Créer la fiche"
                onDone={(key) => showBuyer(key!)}
              >
                <label>
                  Nom de l’acheteur
                  <input name="name" maxLength={180} required />
                </label>
                <p className="note">
                  Vous pouvez traiter le change sans créer de compte pour cet acheteur.
                </p>
              </Command>
            )}
            {view === 'buyer' && selectedBuyer && (
              <>
                <h3>{selectedBuyer.name}</h3>
                <dl>
                  <Line label="À remettre">
                    {g(agreements.reduce((n, e) => n + e.gnf - e.delivered, 0))}
                  </Line>
                  <Line label="À recevoir">
                    {f(agreements.reduce((n, e) => n + e.fcfa - e.received, 0))}
                  </Line>
                </dl>
                <div className="row">
                  <button
                    className="btn primary"
                    onClick={() => {
                      setSourceBuyer(buyerId)
                      setView('create')
                    }}
                  >
                    Nouveau change
                  </button>
                  {!hidden && agreements.length > 0 && (
                    <button
                      className="btn"
                      onClick={() => downloadStatement(selectedBuyer.name, agreements)}
                    >
                      <Download size={16} />
                      Relevé CSV
                    </button>
                  )}
                </div>
                <div>
                  {agreements.map((e) => (
                    <Item
                      key={e.id}
                      name={e.ref}
                      meta={date(e.at)}
                      onClick={() => {
                        close()
                        go('exchange', e.id)
                      }}
                    >
                      {g(e.gnf)}
                      <small>{f(e.fcfa)}</small>
                    </Item>
                  ))}
                </div>
                <h3>Accès en lecture seule</h3>
                {account ? (
                  <Command
                    key="revoke"
                    api={api}
                    action="buyerAccess"
                    params={{ id: buyerId, revoke: true }}
                    submit="Révoquer l’accès"
                    onDone={close}
                  >
                    <p>
                      {account.email} · {account.status === 'active' ? 'Actif' : 'En attente'}
                    </p>
                    {account.invitationCode && (
                      <>
                        <label>
                          Code d’invitation
                          <input
                            readOnly
                            value={account.invitationCode}
                            onFocus={(e) => e.target.select()}
                          />
                        </label>
                        <button
                          type="button"
                          className="btn"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(account.invitationCode!)
                              setCopied(true)
                            } catch {
                              setCopied(false)
                            }
                          }}
                        >
                          {copied ? 'Code copié' : 'Copier le code'}
                        </button>
                      </>
                    )}
                  </Command>
                ) : (
                  <Command
                    api={api}
                    action="buyerAccess"
                    params={{ id: buyerId }}
                    submit="Préparer une invitation"
                    onDone={() => setCopied(false)}
                  >
                    <label>
                      Adresse e-mail
                      <input type="email" name="email" required />
                    </label>
                    <p className="note">
                      Seuls les accords de cet acheteur seront visibles. Transmettez le code vous-même.
                    </p>
                  </Command>
                )}
              </>
            )}
            {view === 'create' && (
              <Command
                api={api}
                action="exchangeCreate"
                submit="Confirmer le change"
                onDone={(key) => {
                  close()
                  go('exchange', key)
                }}
              >
                <label>
                  Acheteur
                  <select
                    name="buyerId"
                    value={buyerId}
                    required
                    onChange={(e) => setBuyerId(e.target.value)}
                  >
                    <option value="">Choisir</option>
                    {s.buyers.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
                <NumberField name="gnf" label="GNF à remettre" onValue={setGnf} />
                <NumberField name="fcfa" label="FCFA à recevoir" onValue={setFcfa} />
                <dl>
                  <Line label="Taux convenu">{gnf && fcfa ? rate(gnf / fcfa) : '—'}</Line>
                  <Line label="Couvert">{g(Math.min(gnf, s.reserves.free))}</Line>
                  <Line label="Disponible après accord">{g(Math.max(0, s.reserves.free - gnf))}</Line>
                </dl>
                {gnf > s.reserves.free && (
                  <label className="check">
                    <input name="allowOverdraft" type="checkbox" required />
                    J’autorise un engagement avec {g(gnf - s.reserves.free)} à couvrir avant remise.
                  </label>
                )}
              </Command>
            )}
            {view === 'order' && change && (
              <Command
                api={api}
                action="orderCreate"
                params={{ exchangeId: change.id }}
                submit="Transmettre l’ordre"
                onDone={(key) => {
                  close()
                  go('orders', key)
                }}
              >
                <label>
                  Correspondant
                  <select
                    required
                    name="correspondentId"
                    value={partner}
                    onChange={(e) => setPartner(e.target.value)}
                  >
                    <option value="">Choisir</option>
                    {s.members
                      .filter((m) => m.role === 'correspondent' && m.status === 'active')
                      .map((m) => (
                        <option key={m.id} value={m.id} disabled={!available(m.id)}>
                          {m.name} · {g(available(m.id))}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Acheteur ou mandataire
                  <input required name="recipient" defaultValue={buyer(change.buyerId)} maxLength={180} />
                </label>
                <NumberField
                  label="Montant en GNF"
                  max={partner ? available(partner) : unassigned}
                  onValue={setGnf}
                />
                <p className="note">
                  Réservation globale après affectation · {g(unassigned - gnf)}. Le disponible global
                  reste de {g(s.reserves.free)}.
                </p>
              </Command>
            )}
            {view === 'cancel' && order && (
              <Command
                api={api}
                action="orderCancel"
                params={{ id: order.id }}
                submit="Annuler le reliquat"
                onDone={close}
              >
                <p>
                  {order.ref} · {g(remaining)} restent à remettre à {order.recipient}.
                </p>
                <Reason />
              </Command>
            )}
            {view === 'pickup' && change && (
              <Command
                api={api}
                action="cashPickup"
                params={{ exchangeId: change.id }}
                submit={collector ? 'Confier la récupération' : 'Confirmer les espèces reçues'}
                onDone={(key) => {
                  close()
                  go('transit', key)
                }}
              >
                <label>
                  Collecteur
                  <select
                    name="employeeId"
                    value={collector}
                    onChange={(e) => setCollector(e.target.value)}
                  >
                    <option value="">Moi-même</option>
                    {s.members
                      .filter(
                        (m) =>
                          m.role === 'employee' &&
                          m.permissions.includes('collect') &&
                          m.status === 'active',
                      )
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                </label>
                <NumberField
                  label={collector ? 'À récupérer en FCFA' : 'Somme reçue en FCFA'}
                  max={outstanding}
                  onValue={setFcfa}
                />
                <p className="note">
                  {collector
                    ? 'La demande ne modifie pas encore les soldes.'
                    : 'Caisse principale après récupération · ' + f(s.cash.main + fcfa)}
                </p>
              </Command>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}
