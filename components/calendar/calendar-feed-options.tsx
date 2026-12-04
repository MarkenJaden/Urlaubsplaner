'use client'

import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { useLanguage } from '@/components/i18n/language-provider'
import { Switch } from '@/components/ui/switch'
import { FeedEventMetadataFields } from '@/components/calendar/feed-event-metadata-fields'
import type { PreferencesPatch, SharedPlanOverlay, UserPreferences } from '@/types'

interface CalendarFeedOptionsProps {
  prefs: UserPreferences
  sharedOverlays: SharedPlanOverlay[]
  locationReady: boolean
  regionLabel: string
  onUpdate: (patch: PreferencesPatch) => void
  compact?: boolean
}

export function CalendarFeedOptions({
  prefs,
  sharedOverlays,
  locationReady,
  regionLabel,
  onUpdate,
  compact = false,
}: CalendarFeedOptionsProps) {
  const { t } = useLanguage()
  const [showAdvanced, setShowAdvanced] = useState(false)
  const includeVacations = prefs.feedIncludeVacations ?? true
  const includeGleittage = prefs.feedIncludeGleittage ?? true
  const includeSpecial = prefs.feedIncludeSpecial ?? true
  const includeNotes = Boolean(prefs.feedIncludeNotes)
  const includeNoteTitles = prefs.feedIncludeNoteTitles ?? true
  const includeVacationTitles = prefs.feedIncludeVacationTitles ?? true
  const includePublic = Boolean(prefs.feedIncludePublicHolidays)
  const includeSchool = Boolean(prefs.feedIncludeSchoolHolidays)
  const includeBridge = Boolean(prefs.feedIncludeBridgeDays)
  const includeSharedOverlays = Boolean(prefs.feedIncludeSharedOverlays)
  const selectedSharedIds = prefs.feedSharedOverlayIds ?? []

  const advancedParts: string[] = []
  if ((prefs.feedCategories?.length ?? 0) > 0) advancedParts.push(prefs.feedCategories!.join(', '))
  if (prefs.feedBusyStatus) advancedParts.push(prefs.feedBusyStatus.toUpperCase())
  if (prefs.feedSensitivity) advancedParts.push(prefs.feedSensitivity === 'private' ? t('Privat', 'Private') : t('Normal', 'Normal'))
  if (prefs.feedIncludeVacationTitles === false) advancedParts.push(t('ohne Titel', 'no titles'))
  if (prefs.feedCustomSummary) advancedParts.push(prefs.feedCustomSummary)

  const itemClass = compact
    ? 'flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background px-2.5 py-1.5 leading-snug'
    : 'flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg border bg-background/60 px-3 py-2 text-sm leading-snug'

  return (
    <div className="space-y-4">
      {/* Group 1: Your Entries */}
      <div className="space-y-2">
        <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t('Deine Einträge', 'Your entries')}
        </span>
        <div className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${compact ? 'text-xs' : 'text-sm'}`}>
          <label className={itemClass}>
            <span>🌴 {t('Urlaubstage', 'Vacation days')}</span>
            <Switch
              className="shrink-0"
              checked={includeVacations}
              onCheckedChange={checked => onUpdate({ feedIncludeVacations: checked })}
            />
          </label>
          <label className={itemClass}>
            <span>⏰ {t('Gleittage', 'Flex days')}</span>
            <Switch
              className="shrink-0"
              checked={includeGleittage}
              onCheckedChange={checked => onUpdate({ feedIncludeGleittage: checked })}
            />
          </label>
          <label className={itemClass}>
            <span>✨ {t('Sonderurlaub', 'Special leave')}</span>
            <Switch
              className="shrink-0"
              checked={includeSpecial}
              onCheckedChange={checked => onUpdate({ feedIncludeSpecial: checked })}
            />
          </label>
          <label className={itemClass}>
            <span>📝 {t('Eigene Notizen', 'My notes')}</span>
            <Switch
              className="shrink-0"
              checked={includeNotes}
              onCheckedChange={checked => onUpdate({ feedIncludeNotes: checked })}
            />
          </label>
          {includeNotes && (
            <label className={`${itemClass} sm:col-span-2 bg-muted/30`}>
              <span>🔒 {t('Notiz-Texte anzeigen', 'Show note texts')}</span>
              <Switch
                className="shrink-0"
                checked={includeNoteTitles}
                onCheckedChange={checked => onUpdate({ feedIncludeNoteTitles: checked })}
              />
            </label>
          )}
        </div>
      </div>

      {/* Group 2: Region & Shared Plans */}
      <div className="space-y-2">
        <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {t('Region & geteilte Pläne', 'Region & shared plans')} ({regionLabel})
        </span>
        <div className={`grid grid-cols-1 gap-2 sm:grid-cols-2 ${compact ? 'text-xs' : 'text-sm'}`}>
          <label className={itemClass}>
            <span>🎉 {t('Feiertage', 'Public holidays')}</span>
            <Switch
              className="shrink-0"
              checked={includePublic}
              disabled={!locationReady}
              onCheckedChange={checked => onUpdate({ feedIncludePublicHolidays: checked })}
            />
          </label>
          <label className={itemClass}>
            <span>🏫 {t('Schulferien', 'School holidays')}</span>
            <Switch
              className="shrink-0"
              checked={includeSchool}
              disabled={!locationReady}
              onCheckedChange={checked => onUpdate({ feedIncludeSchoolHolidays: checked })}
            />
          </label>
          <label className={itemClass}>
            <span>🌉 {t('Brückentage', 'Bridge days')}</span>
            <Switch
              className="shrink-0"
              checked={includeBridge}
              disabled={!locationReady}
              onCheckedChange={checked => onUpdate({ feedIncludeBridgeDays: checked })}
            />
          </label>
          <label className={itemClass}>
            <span>🤝 {t('Geteilte Pläne', 'Shared plans')} ({sharedOverlays.length})</span>
            <Switch
              className="shrink-0"
              checked={includeSharedOverlays}
              disabled={sharedOverlays.length === 0}
              onCheckedChange={checked => onUpdate({ feedIncludeSharedOverlays: checked })}
            />
          </label>
        </div>
      </div>

      {includeSharedOverlays && sharedOverlays.length > 0 && (
        <div className="rounded-lg border bg-muted/20 p-3 space-y-2 text-xs">
          <span className="font-medium text-muted-foreground block">
            {t('Ausgewählte geteilte Pläne (leer = alle aktivierten):', 'Selected shared plans (empty = all enabled):')}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {sharedOverlays.map(ov => {
              const active =
                selectedSharedIds.length === 0
                  ? ov.enabled !== false
                  : selectedSharedIds.includes(ov.id)
              return (
                <button
                  key={ov.id}
                  type="button"
                  onClick={() => {
                    const base =
                      selectedSharedIds.length === 0
                        ? sharedOverlays.filter(o => o.enabled !== false).map(o => o.id)
                        : selectedSharedIds
                    const next = base.includes(ov.id)
                      ? base.filter(id => id !== ov.id)
                      : [...base, ov.id]
                    onUpdate({ feedSharedOverlayIds: next })
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors ${
                    active
                      ? 'border-primary bg-primary/10 text-foreground font-medium'
                      : 'border-border text-muted-foreground opacity-70'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{ backgroundColor: ov.color }}
                  />
                  {ov.label}
                </button>
              )
            })}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {t(
              'Tipp: Für eine eigene Kalenderfarbe in Google Kalender oder Outlook lege unten ein separates Abo nur für den geteilten Plan an.',
              'Tip: For a separate calendar color in Google Calendar or Outlook, create a separate feed below just for the shared plan.',
            )}
          </p>
        </div>
      )}

      <div className="rounded-lg border bg-background/60">
        <button
          type="button"
          onClick={() => setShowAdvanced(v => !v)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium text-foreground hover:bg-muted/40"
        >
          <span className="flex flex-wrap items-center gap-1.5 text-left">
            <span>
              {t(
                'Erweiterte Termin-Optionen (Kategorien, Status & Datenschutz)',
                'Advanced event options (categories, status & privacy)',
              )}
            </span>
            {advancedParts.length > 0 && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-normal text-primary">
                {advancedParts.join(' · ')}
              </span>
            )}
          </span>
          {showAdvanced ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
        </button>
        {showAdvanced && (
          <div className="border-t p-3">
            <FeedEventMetadataFields
              categories={prefs.feedCategories ?? []}
              busyStatus={prefs.feedBusyStatus}
              sensitivity={prefs.feedSensitivity}
              includeVacationTitles={includeVacationTitles}
              customSummary={prefs.feedCustomSummary}
              onCategoriesChange={next => onUpdate({ feedCategories: next })}
              onBusyStatusChange={next => onUpdate({ feedBusyStatus: next })}
              onSensitivityChange={next => onUpdate({ feedSensitivity: next })}
              onIncludeVacationTitlesChange={next => onUpdate({ feedIncludeVacationTitles: next })}
              onCustomSummaryChange={next => onUpdate({ feedCustomSummary: next })}
              compact={compact}
            />
          </div>
        )}
      </div>
    </div>
  )
}
