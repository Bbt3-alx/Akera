import { QueryClientProvider } from '@tanstack/react-query'
import { useLayoutEffect, type ReactNode } from 'react'

import { useAuthStore } from '../features/auth/store.ts'
import { observeSession } from '../features/auth/session.ts'
import { queryClient } from '../shared/api/queryClient.ts'

type ProvidersProps = {
  children: ReactNode
}

export function Providers({ children }: ProvidersProps) {
  const checkingLegacyTab = useAuthStore(state => state.tabCloseKey === null)
  useLayoutEffect(observeSession, [])
  if (checkingLegacyTab) return <p role="status">Vérification de la session…</p>
  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  )
}
