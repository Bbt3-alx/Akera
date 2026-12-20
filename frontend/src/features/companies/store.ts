import { create } from 'zustand'
import { tabToken } from '../auth/store.ts'

import {
  getStorageItem,
  removeStorageItem,
  setStorageItem,
} from '../../shared/lib/storage.ts'

export const ACTIVE_COMPANY_STORAGE_KEY = 'akera.activeCompanyId'

export function storedCompanyId() {
  return tabToken() ? window.sessionStorage.getItem(ACTIVE_COMPANY_STORAGE_KEY) : getStorageItem(ACTIVE_COMPANY_STORAGE_KEY)
}

type CompaniesState = {
  activeCompanyId: string | null
  setActiveCompanyId: (companyId: string) => void
  clearActiveCompanyId: () => void
  hydrateActiveCompanyId: () => void
}

export const useCompaniesStore = create<CompaniesState>((set) => ({
  activeCompanyId: storedCompanyId(),
  setActiveCompanyId: (companyId) => {
    if (tabToken()) window.sessionStorage.setItem(ACTIVE_COMPANY_STORAGE_KEY, companyId)
    else setStorageItem(ACTIVE_COMPANY_STORAGE_KEY, companyId)
    set({ activeCompanyId: companyId })
  },
  clearActiveCompanyId: () => {
    if (tabToken()) window.sessionStorage.removeItem(ACTIVE_COMPANY_STORAGE_KEY)
    else removeStorageItem(ACTIVE_COMPANY_STORAGE_KEY)
    set({ activeCompanyId: null })
  },
  hydrateActiveCompanyId: () => {
    set({ activeCompanyId: storedCompanyId() })
  },
}))
