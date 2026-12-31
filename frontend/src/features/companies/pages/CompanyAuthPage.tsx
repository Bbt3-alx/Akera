import type { ReactNode } from 'react'

import { AuthPage } from '../../../shared/components/AuthUI.tsx'
import { getStorageItem } from '../../../shared/lib/storage.ts'
import './companyActivity.css'

export function CompanyAuthPage({ children, wide }: { children: ReactNode, wide?: boolean }) {
  const theme = getStorageItem('akera.theme') === 'dark' ? 'dark' : 'light'
  return (
    <div className="ak-app company-onboarding" data-theme={theme}>
      <AuthPage wide={wide}>{children}</AuthPage>
    </div>
  )
}
