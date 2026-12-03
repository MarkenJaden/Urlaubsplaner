'use client'

import { useMemo } from 'react'
import { Combobox } from '@/components/ui/combobox'
import type { ComboboxOption } from '@/components/ui/combobox'
import { getSubdivisionAliases } from '@/lib/subdivision-aliases'
import { localizedName } from '@/lib/holiday-regions'
import { useLanguage } from '@/components/i18n/language-provider'
import type { Country, HolidayGroup, Subdivision } from '@/types'

export interface LocationFieldsProps {
  countries: Country[]
  country: string
  onCountryChange: (code: string) => void
  subdivisions: Subdivision[]
  subdivision?: string
  onSubdivisionChange: (code: string) => void
  /** Holiday groups that apply to the selected subdivision. */
  groups: HolidayGroup[]
  holidayGroup?: string
  onHolidayGroupChange: (code: string) => void
}

/** Home country → region → holiday group (school holiday region or school type). */
export function LocationFields({
  countries, country, onCountryChange,
  subdivisions, subdivision, onSubdivisionChange,
  groups, holidayGroup, onHolidayGroupChange,
}: LocationFieldsProps) {
  const { language, t } = useLanguage()
  const regionNoun = country === 'DE' ? t('Bundesland', 'State') : t('Region', 'Region')
  const countryOptions: ComboboxOption[] = useMemo(() =>
    countries.map(c => ({ value: c.isoCode, label: localizedName(c.name, c.isoCode, language), aliases: [c.isoCode] })),
  [countries, language])
  const subdivisionOptions: ComboboxOption[] = useMemo(() =>
    subdivisions.map(s => ({ value: s.code, label: localizedName(s.name, s.shortName ?? s.code, language), aliases: [s.shortName, ...getSubdivisionAliases(s.code)].filter(Boolean) as string[] })),
  [subdivisions, language])
  const groupOptions: ComboboxOption[] = useMemo(() =>
    groups.map(g => ({ value: g.code, label: localizedName(g.name, g.code, language), aliases: [g.code, g.shortName ?? ''] })),
  [groups, language])

  return (
    <>
      {countryOptions.length > 0 && (
        <div>
          <label className="text-xs text-muted-foreground mb-1 block">{t('Mein Land', 'My Country')}</label>
          <Combobox
            options={countryOptions}
            value={country}
            onChange={onCountryChange}
            placeholder={t('Land wählen...', 'Select country...')}
            searchPlaceholder={t('z.B. Niederlande, NL...', 'e.g. Germany, DE, NL...')}
            emptyText={t('Kein Land gefunden', 'No country found')}
          />
        </div>
      )}

      {subdivisions.length > 0 && (
        <div>
          <label className="text-xs text-muted-foreground mb-1 block">{t(`Mein ${regionNoun}`, `My ${regionNoun}`)}</label>
          <Combobox
            options={subdivisionOptions}
            value={subdivision}
            onChange={onSubdivisionChange}
            placeholder={t(`${regionNoun} wählen...`, `Select ${regionNoun.toLowerCase()}...`)}
            searchPlaceholder={country === 'DE' ? t('z.B. NRW, Bayern...', 'e.g. Bavaria, NRW...') : t('Suchen...', 'Search...')}
            emptyText={t('Keine Region gefunden', 'No region found')}
          />
        </div>
      )}

      {groups.length > 0 && (
        <div>
          <label className="text-xs text-muted-foreground mb-1 block">{t('Ferienregion / Schulart', 'School holiday region / type')}</label>
          <Combobox
            options={groupOptions}
            value={holidayGroup}
            onChange={onHolidayGroupChange}
            placeholder={t('Ferienregion wählen...', 'Select holiday region...')}
            searchPlaceholder={t('z.B. Nord, Mitte, Süd...', 'e.g. North, Central, South...')}
            emptyText={t('Keine Ferienregion gefunden', 'No holiday region found')}
          />
          <p className="text-xs text-muted-foreground mt-0.5">{t('Bestimmt, welche Schulferien für dich gelten.', 'Determines which school holidays apply to you.')}</p>
        </div>
      )}
    </>
  )
}
