'use client'

import { useEffect, useState } from 'react'
import { useLanguage } from '@/components/i18n/language-provider'
import { Switch } from '@/components/ui/switch'
import { CategoryTagsInput } from '@/components/calendar/category-tags-input'
import type { CalendarBusyStatus, CalendarSensitivity } from '@/types'

interface FeedEventMetadataFieldsProps {
  categories: string[]
  busyStatus: CalendarBusyStatus | '' | null | undefined
  sensitivity: CalendarSensitivity | '' | null | undefined
  includeVacationTitles: boolean
  customSummary: string | null | undefined
  onCategoriesChange: (next: string[]) => void
  onBusyStatusChange: (next: CalendarBusyStatus | null) => void
  onSensitivityChange: (next: CalendarSensitivity | null) => void
  onIncludeVacationTitlesChange: (next: boolean) => void
  onCustomSummaryChange: (next: string | null) => void
  compact?: boolean
  hideCategories?: boolean
  defaultBusyLabel?: { de: string; en: string }
  defaultSensitivityLabel?: { de: string; en: string }
}

export function FeedEventMetadataFields({
  categories,
  busyStatus,
  sensitivity,
  includeVacationTitles,
  customSummary,
  onCategoriesChange,
  onBusyStatusChange,
  onSensitivityChange,
  onIncludeVacationTitlesChange,
  onCustomSummaryChange,
  compact = false,
  hideCategories = false,
  defaultBusyLabel = { de: 'Standard (Client-Standard)', en: 'Default (calendar client default)' },
  defaultSensitivityLabel = { de: 'Standard (Normal)', en: 'Default (Normal)' },
}: FeedEventMetadataFieldsProps) {
  const { t } = useLanguage()
  const [summaryDraft, setSummaryDraft] = useState(customSummary ?? '')

  useEffect(() => {
    setSummaryDraft(customSummary ?? '')
  }, [customSummary])

  const controlHeight = compact ? 'min-h-8 text-xs' : 'min-h-9 text-xs'

  return (
    <div className="space-y-3 text-xs">
      {!hideCategories && (
        <div className="space-y-1">
          <span className="font-medium text-foreground block">
            {t('Outlook- / Kalender-Kategorien (optional, beliebig anpassbar)', 'Outlook / calendar categories (optional, fully customizable)')}
          </span>
          <CategoryTagsInput
            value={categories}
            onChange={onCategoriesChange}
            compact={compact}
          />
          <p className="text-[11px] text-muted-foreground">
            {t(
              'Werden jedem eigenen Urlaubs-, Gleit- und Sonderurlaubs-Termin zugewiesen (z.B. um Firmen-Regeln für Gruppenkalender auszulösen). Leer lassen = keine Kategorie.',
              'Assigned to each of your vacation, flex, and special leave events (e.g. to trigger company rules for team calendars). Leave empty for no category.',
            )}
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="font-medium text-foreground block">
            {t('Anzeigen als (Status)', 'Show as (availability)')}
          </span>
          <select
            value={busyStatus ?? ''}
            onChange={e => {
              const val = e.target.value
              onBusyStatusChange(val ? (val as CalendarBusyStatus) : null)
            }}
            className={`${controlHeight} w-full rounded-lg border bg-background px-2.5`}
          >
            <option value="">{t(defaultBusyLabel.de, defaultBusyLabel.en)}</option>
            <option value="oof">{t('Abwesend (Out of Office)', 'Out of Office')}</option>
            <option value="busy">{t('Beschäftigt / Gebucht', 'Busy')}</option>
            <option value="free">{t('Frei (blockiert keine Termine)', 'Free (does not block)')}</option>
            <option value="tentative">{t('Mit Vorbehalt', 'Tentative')}</option>
            <option value="workingElsewhere">{t('An anderem Ort tätig', 'Working elsewhere')}</option>
          </select>
        </label>

        <label className="space-y-1">
          <span className="font-medium text-foreground block">
            {t('Sichtbarkeit / Vertraulichkeit', 'Visibility / sensitivity')}
          </span>
          <select
            value={sensitivity ?? ''}
            onChange={e => {
              const val = e.target.value
              onSensitivityChange(val ? (val as CalendarSensitivity) : null)
            }}
            className={`${controlHeight} w-full rounded-lg border bg-background px-2.5`}
          >
            <option value="">{t(defaultSensitivityLabel.de, defaultSensitivityLabel.en)}</option>
            <option value="normal">{t('Normal (für Gruppenkalender sichtbar)', 'Normal (visible to team calendars)')}</option>
            <option value="private">{t('Privat (Details vor Kollegen verbergen)', 'Private (hide details from colleagues)')}</option>
          </select>
        </label>
      </div>

      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background px-2.5 py-1.5">
        <div>
          <span className="font-medium text-foreground block">
            {t('Eigene Urlaubs-/Gleittag-Titel im Termin anzeigen', 'Include personal vacation/flex titles in events')}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {t(
              'Aus = im Arbeitskalender steht nur „Urlaub“ statt z.B. „Fuerteventura mit Familie“.',
              'Off = work calendar only shows "Urlaub" instead of personal trip names.',
            )}
          </span>
        </div>
        <Switch
          checked={includeVacationTitles}
          onCheckedChange={onIncludeVacationTitlesChange}
        />
      </label>

      <label className="block space-y-1">
        <span className="font-medium text-foreground block">
          {t('Eigener Termin-Titel (optional)', 'Custom event title (optional)')}
        </span>
        <input
          type="text"
          maxLength={80}
          value={summaryDraft}
          onChange={e => setSummaryDraft(e.target.value)}
          onBlur={() => {
            const trimmed = summaryDraft.trim()
            const current = (customSummary ?? '').trim()
            if (trimmed !== current) {
              onCustomSummaryChange(trimmed || null)
            }
          }}
          placeholder={t('Leer = Standard (Urlaub / Gleittag / Sonderurlaub), z.B. „Abwesend“', 'Empty = default (Urlaub / Gleittag), e.g. "Out of Office"')}
          className={`${controlHeight} w-full rounded-lg border bg-background px-2.5`}
        />
      </label>
    </div>
  )
}
