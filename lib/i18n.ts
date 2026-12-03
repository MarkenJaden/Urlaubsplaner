import { de, enUS } from 'date-fns/locale'
import type { AppLanguage, EntryType } from '@/types'

export const LANGUAGE_STORAGE_KEY = 'urlaubsplaner_lang'
export const LANGUAGE_COOKIE_KEY = 'urlaubsplaner_lang'
const CONFIG_STORAGE_KEY = 'urlaubsplaner_config'

export function isValidLanguage(value: unknown): value is AppLanguage {
  return value === 'de' || value === 'en'
}

/**
 * Detects initial language from browser/OS settings.
 * German locales (de, de-DE, de-AT, de-CH) default to 'de'; all other locales
 * (en-US, en-IN, zh-CN, etc.) default to 'en' for international users.
 * Falls back to 'de' during SSR when navigator is unavailable.
 */
export function detectSystemLanguage(): AppLanguage {
  if (typeof navigator === 'undefined') return 'de'
  const candidates =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages
      : navigator.language
        ? [navigator.language]
        : []
  const primary = candidates[0]?.trim().toLowerCase() ?? ''
  if (!primary) return 'de'
  return primary.startsWith('de') ? 'de' : 'en'
}

export function getStoredLanguage(): AppLanguage | null {
  if (typeof window === 'undefined') return null
  try {
    const direct = localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (isValidLanguage(direct)) return direct
    const rawConfig = localStorage.getItem(CONFIG_STORAGE_KEY)
    if (rawConfig) {
      const parsed = JSON.parse(rawConfig) as { language?: unknown }
      if (isValidLanguage(parsed?.language)) return parsed.language
    }
  } catch {
    // ignore storage errors
  }
  return null
}

export function persistLocalLanguage(lang: AppLanguage): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang)
  } catch {
    // ignore storage errors
  }
  try {
    document.cookie = `${LANGUAGE_COOKIE_KEY}=${lang}; path=/; max-age=31536000; SameSite=Lax`
  } catch {
    // ignore cookie errors
  }
}

export function getDateFnsLocale(lang: AppLanguage) {
  return lang === 'en' ? enUS : de
}

export function tr(lang: AppLanguage, deText: string, enText: string): string {
  return lang === 'en' ? enText : deText
}

export const MONTH_NAMES: Record<AppLanguage, readonly string[]> = {
  de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
}

export const SHORT_MONTH_NAMES: Record<AppLanguage, readonly string[]> = {
  de: ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
}

export const WEEKDAY_SHORT: Record<AppLanguage, readonly string[]> = {
  de: ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
}

export const WEEKDAY_FULL: Record<AppLanguage, readonly string[]> = {
  de: ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
}

export const WEEKDAY_INITIAL: Record<AppLanguage, readonly string[]> = {
  de: ['S', 'M', 'D', 'M', 'D', 'F', 'S'],
  en: ['S', 'M', 'T', 'W', 'T', 'F', 'S'],
}

export const ENTRY_TYPE_LABELS: Record<AppLanguage, Record<EntryType, string>> = {
  de: {
    vacation: 'Urlaub',
    gleittag: 'Gleittag',
    special: 'Sonderurlaub',
    note: 'Notiz',
  },
  en: {
    vacation: 'Vacation',
    gleittag: 'Flex day',
    special: 'Special leave',
    note: 'Note',
  },
}
