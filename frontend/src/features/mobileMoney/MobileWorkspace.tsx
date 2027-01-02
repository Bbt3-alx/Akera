import { useEffect, useState } from 'react'
import { http } from '../../shared/api/http'
import Document from '../collaborator/Document'
import { localApi } from '../collaborator/accessData'
import Dialog, { money } from '../manager/Dialog'
import MobileMoney from './MobileMoney'
import type { MobileData, MobileOperation, MobileProps } from './types'

type Props = Omit<MobileProps, 'proof' | 'data'> & {
  selected?: string
  state: { companyId: string; memberId?: string; mobileMoney?: MobileData }
}

function Proof({ path, row, close }: { path: string; row: MobileOperation; close: () => void }) {
  const [file, setFile] = useState<File>()
  const [error, setError] = useState(false)
  const url = path + '/mobile-money/' + encodeURIComponent(row.id) + '/proof'
  useEffect(() => {
    const controller = new AbortController()
    const signal = controller.signal
    http
      .get<Blob, Blob>(url, { signal, responseType: 'blob', timeout: 15000 })
      .then((data) => {
        if (!data.size || !data.type.startsWith('application/pdf')) throw Error()
        if (!signal.aborted)
          setFile(new File([data], row.ref + '.pdf', { type: 'application/pdf' }))
      })
      .catch(() => {
        if (!signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [url, row.ref])
  const title = 'Justificatif Mobile Money'
  if (!file)
    return (
      <Dialog title={title} onClose={close} wide>
        {error ? (
          <p role="alert">Justificatif indisponible. Vérifiez votre accès puis réessayez.</p>
        ) : (
          <p role="status">Préparation du justificatif…</p>
        )}
      </Dialog>
    )
  return (
    <div className="local-desk">
      <Document file={file} close={close} title={title}>
        <article className="local-paper" aria-label="Aperçu du justificatif">
          <header>
            <strong>Akera</strong>
            <time dateTime={row.confirmedAt}>
              {row.confirmedAt?.slice(0, 16).replace('T', ' ')} UTC
            </time>
          </header>
          <h3>
            {row.kind === 'deposit' ? 'Dépôt' : 'Retrait'} ·{' '}
            {row.provider === 'wave' ? 'Wave' : 'Orange Money'}
          </h3>
          <p className="local-paper-ref">{row.ref}</p>
          <dl>
            <div>
              <dt>Entreprise</dt>
              <dd>{row.companyName}</dd>
            </div>
            <div>
              <dt>Numéro</dt>
              <dd>{row.phone}</dd>
            </div>
            <div>
              <dt>Montant</dt>
              <dd>
                <strong>{money(row.amount)}</strong>
              </dd>
            </div>
            <div>
              <dt>Référence opérateur</dt>
              <dd>{row.operatorRef}</dd>
            </div>
          </dl>
          <footer>Confirmation enregistrée par l’entreprise dans Akera.</footer>
        </article>
      </Document>
    </div>
  )
}

export default function MobileWorkspace({
  state,
  role,
  hidden,
  pending,
  run,
  cash,
  quote,
  selected,
  onDismissSelection,
}: Props) {
  const [id, setId] = useState<string>()
  const data = state.mobileMoney ?? { operations: [] }
  const path =
    role === 'collaborator'
      ? localApi + '/' + state.companyId + '/' + encodeURIComponent(state.memberId!)
      : '/manager/' + state.companyId + (role === 'partner' ? '/correspondent' : '')
  const row = data.operations.find((r) => r.id === id && r.status === 'confirmed')
  useEffect(() => {
    const clear = () => {
      if (document.hidden) setId(undefined)
    }
    document.addEventListener('visibilitychange', clear)
    return () => document.removeEventListener('visibilitychange', clear)
  }, [])
  return (
    <>
      <MobileMoney
        key={selected}
        initialSelection={selected}
        onDismissSelection={onDismissSelection}
        role={role}
        data={data}
        hidden={hidden}
        pending={pending}
        run={run}
        proof={setId}
        cash={hidden ? undefined : cash}
        quote={quote}
      />
      {row && !hidden && (
        <Proof
          key={path + row.id}
          path={path}
          row={row}
          close={() => {
            setId(undefined)
            if (row.id === selected) onDismissSelection?.()
          }}
        />
      )}
    </>
  )
}
