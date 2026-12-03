// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { detectSystemLanguage, isValidLanguage, tr } from './i18n'
import { localizedName } from './holiday-regions'
import { formatDays, formatWorkDaysLabel } from './vacation-accounting'

describe('i18n helpers', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('validates supported application languages', () => {
    expect(isValidLanguage('de')).toBe(true)
    expect(isValidLanguage('en')).toBe(true)
    expect(isValidLanguage('fr')).toBe(false)
    expect(isValidLanguage('')).toBe(false)
    expect(isValidLanguage(null)).toBe(false)
    expect(isValidLanguage(123)).toBe(false)
  })

  it('detects German for de* locales and English for all other international locales', () => {
    const languagesSpy = vi.spyOn(navigator, 'languages', 'get')

    languagesSpy.mockReturnValue(['de-DE', 'en-US'])
    expect(detectSystemLanguage()).toBe('de')

    languagesSpy.mockReturnValue(['de-AT'])
    expect(detectSystemLanguage()).toBe('de')

    languagesSpy.mockReturnValue(['de'])
    expect(detectSystemLanguage()).toBe('de')

    languagesSpy.mockReturnValue(['en-US', 'en'])
    expect(detectSystemLanguage()).toBe('en')

    languagesSpy.mockReturnValue(['en-IN'])
    expect(detectSystemLanguage()).toBe('en')

    languagesSpy.mockReturnValue(['zh-CN'])
    expect(detectSystemLanguage()).toBe('en')

    languagesSpy.mockReturnValue(['hi-IN'])
    expect(detectSystemLanguage()).toBe('en')

    languagesSpy.mockReturnValue([])
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-GB')
    expect(detectSystemLanguage()).toBe('en')

    vi.spyOn(navigator, 'language', 'get').mockReturnValue('')
    expect(detectSystemLanguage()).toBe('de')
  })

  it('translates helper strings and localized holiday names cleanly', () => {
    expect(tr('de', 'Urlaubsplaner', 'Vacation Planner')).toBe('Urlaubsplaner')
    expect(tr('en', 'Urlaubsplaner', 'Vacation Planner')).toBe('Vacation Planner')

    const holidayName = [
      { language: 'DE', text: 'Tag der Deutschen Einheit' },
      { language: 'EN', text: 'German Unity Day' },
    ]
    expect(localizedName(holidayName, '', 'de')).toBe('Tag der Deutschen Einheit')
    expect(localizedName(holidayName, '', 'en')).toBe('German Unity Day')
    expect(localizedName([{ language: 'DE', text: 'Buß- und Bettag' }], '', 'en')).toBe('Buß- und Bettag')
  })

  it('formats fractional day counts and work schedules for both languages', () => {
    expect(formatDays(12.5, 'de')).toBe('12,5')
    expect(formatDays(12.5, 'en')).toBe('12.5')

    expect(formatWorkDaysLabel(undefined, 'de')).toBe('5-Tage (Mo–Fr)')
    expect(formatWorkDaysLabel(undefined, 'en')).toBe('5-day (Mon–Fri)')
    expect(formatWorkDaysLabel([1, 2, 3, 4], 'en')).toBe('4-day (Mon–Thu)')
    expect(formatWorkDaysLabel([1, 3, 5], 'en')).toBe('3-day (Mon, Wed, Fri)')
  })
})
