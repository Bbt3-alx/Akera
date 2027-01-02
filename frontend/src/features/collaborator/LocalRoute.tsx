import { Navigate, useParams } from 'react-router-dom'
import { useMe } from '../auth/hooks'
import Workspace from './Workspace'

export default function LocalRoute() {
  const { companyId, memberId } = useParams()
  const me = useMe()
  if (
    !companyId ||
    !memberId ||
    !/^[a-f0-9]{24}$/.test(companyId) ||
    !/^[a-z0-9-]{6,64}$/i.test(memberId)
  ) {
    return <Navigate to="/select-company" replace />
  }
  return (
    <Workspace
      key={[me.data?.user.id, companyId, memberId].join('/')}
      companyId={companyId}
      memberId={memberId}
    />
  )
}
