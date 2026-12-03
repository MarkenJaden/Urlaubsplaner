'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { SessionContext } from 'next-auth/react'
import { de } from 'date-fns/locale'
import { useProfile, useUpdatePreferences } from '@/hooks/use-profile'
import { applyConfigPatch, loadConfig, saveConfig } from '@/lib/config'
import {
  detectSystemLanguage,
  getDateFnsLocale,
  getStoredLanguage,
  isValidLanguage,
  LANGUAGE_STORAGE_KEY,
  persistLocalLanguage,
  tr,
} from '@/lib/i18n'
import type { AppLanguage } from '@/types'

export interface LanguageContextValue {
  language: AppLanguage
  isEn: boolean
  dateLocale: typeof de
  setLanguage: (lang: AppLanguage) => void
  t: (deText: string, enText: string) => string
}

const defaultValue: LanguageContextValue = {
  language: 'de',
  isEn: false,
  dateLocale: de,
  setLanguage: () => {},
  t: (deText: string) => deText,
}

const LanguageContext = createContext<LanguageContextValue>(defaultValue)

interface LanguageProviderProps {
  children: React.ReactNode
  initialLanguage?: AppLanguage
}

export function LanguageProvider({ children, initialLanguage }: LanguageProviderProps) {
  const sessionCtx = useContext(SessionContext)
  const isLoggedIn = sessionCtx?.status === 'authenticated'
  const profile = useProfile(isLoggedIn)
  const updatePreferences = useUpdatePreferences()

  const [language, setLanguageState] = useState<AppLanguage>(() => initialLanguage ?? 'de')
  const lastServerLangRef = useRef<AppLanguage | undefined>(undefined)

  // Resolve stored or system browser language after hydration when no explicit initialLanguage is forced
  useEffect(() => {
    if (initialLanguage) return
    const resolved = getStoredLanguage() ?? detectSystemLanguage()
    setLanguageState(resolved)
    persistLocalLanguage(resolved)
  }, [initialLanguage])

  // Sync language from authenticated user's profile across devices
  const serverLanguage = profile.data?.preferences?.language
  useEffect(() => {
    if (!isLoggedIn || profile.isLoading) return
    if (isValidLanguage(serverLanguage) && serverLanguage !== lastServerLangRef.current) {
      lastServerLangRef.current = serverLanguage
      setLanguageState(serverLanguage)
      persistLocalLanguage(serverLanguage)
    }
  }, [isLoggedIn, profile.isLoading, serverLanguage])

  // Keep <html lang="..."> updated and react to cross-tab storage changes
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language
    }
  }, [language])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onStorage = (event: StorageEvent) => {
      if (event.key === LANGUAGE_STORAGE_KEY && isValidLanguage(event.newValue)) {
        setLanguageState(event.newValue)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const setLanguage = useCallback(
    (nextLang: AppLanguage) => {
      if (!isValidLanguage(nextLang)) return
      lastServerLangRef.current = nextLang
      setLanguageState(nextLang)
      persistLocalLanguage(nextLang)

      if (isLoggedIn) {
        updatePreferences.mutate({ language: nextLang })
      } else {
        const updated = applyConfigPatch(loadConfig(), { language: nextLang })
        saveConfig(updated)
      }
    },
    [isLoggedIn, updatePreferences],
  )

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      isEn: language === 'en',
      dateLocale: getDateFnsLocale(language),
      setLanguage,
      t: (deText: string, enText: string) => tr(language, deText, enText),
    }),
    [language, setLanguage],
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext)
}
