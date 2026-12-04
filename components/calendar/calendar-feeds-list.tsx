'use client'

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLanguage } from '@/components/i18n/language-provider'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { FeedEventMetadataFields } from '@/components/calendar/feed-event-metadata-fields'
import {
  Plus,
  Copy,
  Check,
  ExternalLink,
  RefreshCw,
  Trash2,
  Layers,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'
import type {
  CalendarBusyStatus,
  CalendarFeedSubscription,
  CalendarSensitivity,
  SharedPlanOverlay,
  UserProfile,
} from '@/types'

interface CalendarFeedsListProps {
  feeds: CalendarFeedSubscription[]
  sharedOverlays?: SharedPlanOverlay[]
  origin: string
  locationReady: boolean
  regionLabel: string
  embedded?: boolean
}

interface FeedPreset {
  deLabel: string
  enLabel: string
  deName: string
  enName: string
  includeVacations: boolean
  includeGleittage: boolean
  includeSpecial?: boolean
  includeNotes: boolean
  includeNoteTitles: boolean
  includeVacationTitles?: boolean
  customSummary?: string | null
  categories?: string[]
  busyStatus?: CalendarBusyStatus | null
  sensitivity?: CalendarSensitivity | null
  includePublicHolidays: boolean
  includeSchoolHolidays: boolean
  includeBridgeDays: boolean
}

const PRESETS: FeedPreset[] = [
  {
    deLabel: '💼 Arbeits-Outlook / Gruppenkalender',
    enLabel: '💼 Work Outlook / Team Calendar',
    deName: 'Arbeits-Outlook',
    enName: 'Work Outlook',
    includeVacations: true,
    includeGleittage: true,
    includeSpecial: true,
    includeNotes: false,
    includeNoteTitles: false,
    includeVacationTitles: false,
    categories: [],
    busyStatus: 'oof',
    sensitivity: 'normal',
    includePublicHolidays: false,
    includeSchoolHolidays: false,
    includeBridgeDays: false,
  },
  {
    deLabel: '🌴 Nur Urlaub & Gleittage',
    enLabel: '🌴 Vacation & flex days only',
    deName: 'Urlaub & Gleittage',
    enName: 'Vacation & flex days',
    includeVacations: true,
    includeGleittage: true,
    includeSpecial: true,
    includeNotes: false,
    includeNoteTitles: false,
    includePublicHolidays: false,
    includeSchoolHolidays: false,
    includeBridgeDays: false,
  },
  {
    deLabel: '🏫 Nur Ferien & Feiertage',
    enLabel: '🏫 School & public holidays only',
    deName: 'Ferien & Feiertage',
    enName: 'School & public holidays',
    includeVacations: false,
    includeGleittage: false,
    includeSpecial: false,
    includeNotes: false,
    includeNoteTitles: false,
    includePublicHolidays: true,
    includeSchoolHolidays: true,
    includeBridgeDays: false,
  },
  {
    deLabel: '🏢 Büro / Team (ohne Notizen)',
    enLabel: '🏢 Office / Team (without notes)',
    deName: 'Abwesenheiten (Büro)',
    enName: 'Absences (Office)',
    includeVacations: true,
    includeGleittage: true,
    includeSpecial: true,
    includeNotes: false,
    includeNoteTitles: false,
    includePublicHolidays: true,
    includeSchoolHolidays: false,
    includeBridgeDays: false,
  },
  {
    deLabel: '🌉 Notizen & Brückentage',
    enLabel: '🌉 Notes & bridge days',
    deName: 'Notizen & Brückentage',
    enName: 'Notes & bridge days',
    includeVacations: false,
    includeGleittage: false,
    includeSpecial: false,
    includeNotes: true,
    includeNoteTitles: true,
    includePublicHolidays: false,
    includeSchoolHolidays: false,
    includeBridgeDays: true,
  },
]

export function CalendarFeedsList({
  feeds,
  sharedOverlays = [],
  origin,
  locationReady,
  regionLabel,
  embedded = true,
}: CalendarFeedsListProps) {
  const { isEn, t } = useLanguage()
  const queryClient = useQueryClient()
  const [newName, setNewName] = useState('')
  const [creating, setCreating] = useState(false)
  const [showCreator, setShowCreator] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [advancedFeedIds, setAdvancedFeedIds] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')

  async function refreshProfile() {
    await queryClient.invalidateQueries({ queryKey: ['profile'] })
  }

  async function createFeed(preset?: {
    name: string
    includeVacations: boolean
    includeGleittage: boolean
    includeSpecial?: boolean
    includeNotes: boolean
    includeNoteTitles: boolean
    includeVacationTitles?: boolean
    customSummary?: string | null
    categories?: string[]
    busyStatus?: CalendarBusyStatus | null
    sensitivity?: CalendarSensitivity | null
    includePublicHolidays: boolean
    includeSchoolHolidays: boolean
    includeBridgeDays: boolean
    includeSharedOverlays?: boolean
    sharedOverlayIds?: string[]
    color?: string
  }) {
    setCreating(true)
    setError('')
    try {
      const payload = preset
        ? {
            name: preset.name,
            includeVacations: preset.includeVacations,
            includeGleittage: preset.includeGleittage,
            includeSpecial: preset.includeSpecial ?? true,
            includeNotes: preset.includeNotes,
            includeNoteTitles: preset.includeNoteTitles,
            includeVacationTitles: preset.includeVacationTitles ?? true,
            ...(preset.customSummary !== undefined ? { customSummary: preset.customSummary } : {}),
            ...(preset.categories !== undefined ? { categories: preset.categories } : {}),
            ...(preset.busyStatus !== undefined ? { busyStatus: preset.busyStatus } : {}),
            ...(preset.sensitivity !== undefined ? { sensitivity: preset.sensitivity } : {}),
            includePublicHolidays: preset.includePublicHolidays,
            includeSchoolHolidays: preset.includeSchoolHolidays,
            includeBridgeDays: preset.includeBridgeDays,
            includeSharedOverlays: Boolean(preset.includeSharedOverlays),
            ...(preset.sharedOverlayIds ? { sharedOverlayIds: preset.sharedOverlayIds } : {}),
            ...(preset.color ? { color: preset.color } : {}),
          }
        : {
            name: newName.trim() || t(`Weiteres Kalender-Abo ${feeds.length + 1}`, `Additional calendar feed ${feeds.length + 1}`),
          }

      const res = await fetch('/api/calendar/feeds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Kalender-Abo konnte nicht angelegt werden.', 'Could not create calendar feed.'))
      setNewName('')
      setShowCreator(false)
      if (data.feed?.id) setExpandedId(data.feed.id)
      await refreshProfile()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Fehler beim Erstellen.', 'Error while creating.'))
    } finally {
      setCreating(false)
    }
  }

  async function updateFeed(id: string, patch: Record<string, unknown>) {
    setBusyId(id)
    setError('')
    try {
      const res = await fetch('/api/calendar/feeds', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...patch }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Änderung fehlgeschlagen.', 'Update failed.'))
      queryClient.setQueryData<UserProfile>(['profile'], prev =>
        prev
          ? {
              ...prev,
              calendarFeeds: (prev.calendarFeeds ?? []).map(f => (f.id === id ? data.feed : f)),
            }
          : prev
      )
      await refreshProfile()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Fehler beim Speichern.', 'Error while saving.'))
    } finally {
      setBusyId(null)
    }
  }

  async function deleteFeed(id: string, name: string) {
    if (!confirm(t(
      `Kalender-Abo „${name}“ wirklich löschen? Der zugehörige Abo-Link funktioniert danach nicht mehr.`,
      `Really delete calendar feed "${name}"? Its subscription URL will stop working.`,
    ))) return
    setBusyId(id)
    setError('')
    try {
      const res = await fetch('/api/calendar/feeds', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Löschen fehlgeschlagen.', 'Deletion failed.'))
      await refreshProfile()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Fehler beim Löschen.', 'Error while deleting.'))
    } finally {
      setBusyId(null)
    }
  }

  async function copyFeedUrl(id: string, url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 2000)
    } catch {
      setError(t('Kopieren nicht möglich. Bitte markiere den Link manuell.', 'Could not copy. Please select the link manually.'))
    }
  }

  return (
    <div className={`space-y-4 ${embedded ? 'border-t pt-4' : ''}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className={`flex items-center gap-2 font-semibold ${embedded ? 'text-sm' : 'text-lg'}`}>
              <Layers className={`${embedded ? 'h-4 w-4' : 'h-5 w-5'} text-primary`} />
              {t(`Separate Kalender-Abos (${feeds.length})`, `Separate calendar feeds (${feeds.length})`)}
            </h3>
            <span className="rounded-full border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {t('Optional', 'Optional')}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {t(
              'Eigene Abo-Links mit separaten Filtern – z.B. um Urlaub, Schulferien oder geteilte Pläne farblich getrennt zu abonnieren.',
              'Dedicated feed URLs with separate filters – e.g. to color-code vacation, school holidays, or shared plans separately.',
            )}
          </p>
        </div>
        {feeds.length > 0 && (
          <Button
            type="button"
            variant={showCreator ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setShowCreator(v => !v)}
            className="h-9 shrink-0 text-xs"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            {showCreator ? t('Schließen', 'Close') : t('Neues Abo', 'New feed')}
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 p-2.5 text-xs text-destructive">
          {error}
        </p>
      )}

      {feeds.length === 0 && !showCreator && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed bg-muted/20 p-4">
          <p className="text-xs text-muted-foreground">
            {t(
              'Noch keine separaten Kalender-Abos angelegt. Für die meisten Nutzer reicht das Haupt-Abo oben.',
              'No separate calendar feeds yet. For most users, the main feed above is enough.',
            )}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowCreator(true)}
            className="h-9 shrink-0 text-xs"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            {t('Separates Abo anlegen', 'Create separate feed')}
          </Button>
        </div>
      )}

      {/* Toggleable Creator */}
      {showCreator && (
        <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <input
              type="text"
              maxLength={60}
              placeholder={t('Eigener Name (z.B. Familienkalender, Vereinsplanung…)', 'Custom name (e.g. Family calendar, Team absences…)')}
              value={newName}
              onChange={e => setNewName(e.target.value)}
              className="min-h-9 flex-1 rounded-lg border bg-background px-3 text-xs"
            />
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                size="sm"
                disabled={creating}
                onClick={() => void createFeed()}
                className="h-9 flex-1 sm:flex-none"
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                {t('Anlegen', 'Create')}
              </Button>
              {feeds.length === 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowCreator(false)}
                  className="h-9 text-xs"
                >
                  {t('Abbrechen', 'Cancel')}
                </Button>
              )}
            </div>
          </div>

          <div className="space-y-1.5 border-t pt-3">
            <span className="text-[11px] font-medium text-muted-foreground block">
              {t('Oder Schnell-Vorlage wählen:', 'Or choose a quick preset:')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {PRESETS.map(preset => {
                const presetName = isEn ? preset.enName : preset.deName
                return (
                  <Button
                    key={preset.deName}
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={creating}
                    onClick={() => void createFeed({ ...preset, name: presetName })}
                    className="h-7 text-xs"
                  >
                    <Plus className="h-3 w-3 mr-1" />
                    {isEn ? preset.enLabel : preset.deLabel}
                  </Button>
                )
              })}
              {sharedOverlays.map(ov => (
                <Button
                  key={ov.id}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={creating}
                  onClick={() =>
                    void createFeed({
                      name: ov.label.slice(0, 60),
                      includeVacations: false,
                      includeGleittage: false,
                      includeNotes: false,
                      includeNoteTitles: false,
                      includePublicHolidays: false,
                      includeSchoolHolidays: false,
                      includeBridgeDays: false,
                      includeSharedOverlays: true,
                      sharedOverlayIds: [ov.id],
                      color: ov.color,
                    })
                  }
                  className="h-7 text-xs gap-1.5"
                >
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: ov.color }} />
                  {t(`Nur ${ov.label}`, `Only ${ov.label}`)}
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Existing Custom Feeds */}
      {feeds.length > 0 && (
        <div className="space-y-2.5">
          {feeds.map(feed => {
            const feedUrl = origin ? `${origin}/api/calendar/${feed.token}/feed.ics` : ''
            const webcalUrl = feedUrl ? feedUrl.replace(/^https?:/, 'webcal:') : ''
            const googleUrl = webcalUrl
              ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`
              : ''
            const outlookUrl = feedUrl
              ? `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(feedUrl)}&name=${encodeURIComponent(`${t('Urlaubsplaner', 'Vacation Planner')} – ${feed.name}`)}`
              : ''
            const isExpanded = expandedId === feed.id
            const isAdvancedOpen = Boolean(advancedFeedIds[feed.id])

            const activeTags: string[] = []
            if (feed.includeVacations) activeTags.push(t('🌴 Urlaub', '🌴 Vacation'))
            if (feed.includeGleittage) activeTags.push(t('⏰ Gleittag', '⏰ Flex day'))
            if (feed.includeSpecial !== false) activeTags.push(t('✨ Sonderurlaub', '✨ Special'))
            if (feed.includeNotes) activeTags.push(t('📝 Notizen', '📝 Notes'))
            if (feed.includePublicHolidays) activeTags.push(t('🎉 Feiertage', '🎉 Holidays'))
            if (feed.includeSchoolHolidays) activeTags.push(t('🏫 Ferien', '🏫 School holidays'))
            if (feed.includeBridgeDays) activeTags.push(t('🌉 Brückentage', '🌉 Bridge days'))
            if (feed.includeSharedOverlays) activeTags.push(t('🤝 Geteilte Pläne', '🤝 Shared plans'))
            if (Array.isArray(feed.categories) && feed.categories.length > 0) {
              activeTags.push(`🏷️ ${feed.categories.join(', ')}`)
            }

            const advancedCount = [
              Array.isArray(feed.categories) && feed.categories.length > 0,
              Boolean(feed.busyStatus),
              Boolean(feed.sensitivity),
              feed.includeVacationTitles === false,
              Boolean(feed.customSummary),
              Boolean(feed.color),
            ].filter(Boolean).length

            return (
              <div key={feed.id} className="rounded-xl border bg-background/70 p-3 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : feed.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-medium hover:text-primary"
                  >
                    {isExpanded ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                    <span className="truncate font-semibold">{feed.name}</span>
                    {activeTags.length > 0 ? (
                      <span className="hidden sm:inline-flex flex-wrap gap-1">
                        {activeTags.map(tag => (
                          <span
                            key={tag}
                            className="rounded-full border bg-muted/50 px-2 py-0.5 text-[11px] font-normal text-muted-foreground"
                          >
                            {tag}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-[11px] font-normal text-muted-foreground">
                        ({t('Leer', 'Empty')})
                      </span>
                    )}
                  </button>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 px-2.5 text-xs"
                      onClick={() => void copyFeedUrl(feed.id, feedUrl)}
                    >
                      {copiedId === feed.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span className="ml-1">{copiedId === feed.id ? t('Kopiert', 'Copied') : t('Link', 'Link')}</span>
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busyId === feed.id}
                      onClick={() => void deleteFeed(feed.id, feed.name)}
                      className="h-8 px-2 text-xs text-destructive hover:text-destructive"
                      aria-label={t(`Kalender-Abo ${feed.name} löschen`, `Delete calendar feed ${feed.name}`)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                {activeTags.length > 0 && !isExpanded && (
                  <div className="flex flex-wrap gap-1 sm:hidden">
                    {activeTags.map(tag => (
                      <span
                        key={tag}
                        className="rounded-full border bg-muted/50 px-2 py-0.5 text-[11px] text-muted-foreground"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                {isExpanded && (
                  <div className="space-y-4 border-t pt-3 text-xs">
                    <label className="block space-y-1 font-medium">
                      {t('Name des Kalender-Abos', 'Calendar feed name')}
                      <input
                        type="text"
                        maxLength={60}
                        defaultValue={feed.name}
                        onBlur={e => {
                          const trimmed = e.target.value.trim()
                          if (trimmed && trimmed !== feed.name) {
                            void updateFeed(feed.id, { name: trimmed })
                          }
                        }}
                        className="min-h-9 w-full rounded-lg border bg-background px-2.5 text-xs font-normal"
                      />
                    </label>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
                        <span>🌴 {t('Urlaubstage', 'Vacation days')}</span>
                        <Switch
                          className="shrink-0"
                          checked={feed.includeVacations}
                          onCheckedChange={checked => void updateFeed(feed.id, { includeVacations: checked })}
                        />
                      </label>
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
                        <span>⏰ {t('Gleittage', 'Flex days')}</span>
                        <Switch
                          className="shrink-0"
                          checked={feed.includeGleittage}
                          onCheckedChange={checked => void updateFeed(feed.id, { includeGleittage: checked })}
                        />
                      </label>
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
                        <span>✨ {t('Sonderurlaub', 'Special leave')}</span>
                        <Switch
                          className="shrink-0"
                          checked={feed.includeSpecial ?? true}
                          onCheckedChange={checked => void updateFeed(feed.id, { includeSpecial: checked })}
                        />
                      </label>
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
                        <span>📝 {t('Eigene Notizen', 'My notes')}</span>
                        <Switch
                          className="shrink-0"
                          checked={feed.includeNotes}
                          onCheckedChange={checked => void updateFeed(feed.id, { includeNotes: checked })}
                        />
                      </label>
                      {feed.includeNotes && (
                        <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-1.5 sm:col-span-2">
                          <span>🔒 {t('Notiz-Texte anzeigen', 'Show note texts')}</span>
                          <Switch
                            className="shrink-0"
                            checked={feed.includeNoteTitles}
                            onCheckedChange={checked => void updateFeed(feed.id, { includeNoteTitles: checked })}
                          />
                        </label>
                      )}
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
                        <span>🎉 {t('Feiertage', 'Public holidays')} ({regionLabel})</span>
                        <Switch
                          className="shrink-0"
                          checked={feed.includePublicHolidays}
                          disabled={!locationReady}
                          onCheckedChange={checked => void updateFeed(feed.id, { includePublicHolidays: checked })}
                        />
                      </label>
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
                        <span>🏫 {t('Schulferien', 'School holidays')} ({regionLabel})</span>
                        <Switch
                          className="shrink-0"
                          checked={feed.includeSchoolHolidays}
                          disabled={!locationReady}
                          onCheckedChange={checked => void updateFeed(feed.id, { includeSchoolHolidays: checked })}
                        />
                      </label>
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
                        <span>🌉 {t('Brückentage', 'Bridge days')}</span>
                        <Switch
                          className="shrink-0"
                          checked={feed.includeBridgeDays}
                          disabled={!locationReady}
                          onCheckedChange={checked => void updateFeed(feed.id, { includeBridgeDays: checked })}
                        />
                      </label>
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-3 py-1.5">
                        <span>🤝 {t('Geteilte Pläne', 'Shared plans')} ({sharedOverlays.length})</span>
                        <Switch
                          className="shrink-0"
                          checked={Boolean(feed.includeSharedOverlays)}
                          disabled={sharedOverlays.length === 0}
                          onCheckedChange={checked => void updateFeed(feed.id, { includeSharedOverlays: checked })}
                        />
                      </label>
                    </div>

                    {feed.includeSharedOverlays && sharedOverlays.length > 0 && (
                      <div className="rounded-lg border bg-card/70 p-2.5 space-y-1.5">
                        <span className="font-medium text-muted-foreground block">
                          {t('Ausgewählte geteilte Pläne (leer = alle aktivierten):', 'Selected shared plans (empty = all enabled):')}
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {sharedOverlays.map(ov => {
                            const selected = Array.isArray(feed.sharedOverlayIds) ? feed.sharedOverlayIds : []
                            const active = selected.length === 0 ? ov.enabled !== false : selected.includes(ov.id)
                            return (
                              <button
                                key={ov.id}
                                type="button"
                                onClick={() => {
                                  const base = selected.length === 0
                                    ? sharedOverlays.filter(o => o.enabled !== false).map(o => o.id)
                                    : selected
                                  const next = base.includes(ov.id) ? base.filter(id => id !== ov.id) : [...base, ov.id]
                                  void updateFeed(feed.id, { sharedOverlayIds: next.length > 0 ? next : null })
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 transition-colors ${
                                  active ? 'border-primary bg-primary/10 text-foreground font-medium' : 'border-border text-muted-foreground opacity-70'
                                }`}
                              >
                                <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: ov.color }} />
                                {ov.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    <div className="space-y-2">
                      <input
                        readOnly
                        aria-label={t(`Abo-Link für ${feed.name}`, `Subscription link for ${feed.name}`)}
                        value={feedUrl}
                        className="min-h-9 w-full rounded-lg border bg-muted px-2.5 font-mono text-[11px]"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {googleUrl && (
                          <Button asChild size="sm" className="h-8 bg-blue-600 hover:bg-blue-700 text-white text-xs">
                            <a href={googleUrl} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="h-3.5 w-3.5 mr-1" /> {t('Google Kalender', 'Google Calendar')}
                            </a>
                          </Button>
                        )}
                        {webcalUrl && (
                          <Button asChild size="sm" variant="secondary" className="h-8 text-xs">
                            <a href={webcalUrl}>
                              <ExternalLink className="h-3.5 w-3.5 mr-1" /> {t('Apple Kalender', 'Apple Calendar')}
                            </a>
                          </Button>
                        )}
                        {outlookUrl && (
                          <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                            <a href={outlookUrl} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="h-3.5 w-3.5 mr-1" /> Outlook.com
                            </a>
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Collapsible Advanced Options per feed */}
                    <div className="rounded-lg border bg-card/60">
                      <button
                        type="button"
                        onClick={() =>
                          setAdvancedFeedIds(prev => ({ ...prev, [feed.id]: !prev[feed.id] }))
                        }
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/40"
                      >
                        <span className="flex items-center gap-2">
                          <span>{t('Erweiterte Optionen (Kategorien, Status, Farbe)', 'Advanced options (categories, status, color)')}</span>
                          {advancedCount > 0 && (
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
                              {advancedCount} {t('aktiv', 'active')}
                            </span>
                          )}
                        </span>
                        {isAdvancedOpen ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
                      </button>

                      {isAdvancedOpen && (
                        <div className="space-y-3 border-t p-3">
                          <FeedEventMetadataFields
                            categories={Array.isArray(feed.categories) ? feed.categories : []}
                            busyStatus={feed.busyStatus}
                            sensitivity={feed.sensitivity}
                            includeVacationTitles={feed.includeVacationTitles ?? true}
                            customSummary={feed.customSummary}
                            onCategoriesChange={next => void updateFeed(feed.id, { categories: next })}
                            onBusyStatusChange={next => void updateFeed(feed.id, { busyStatus: next })}
                            onSensitivityChange={next => void updateFeed(feed.id, { sensitivity: next })}
                            onIncludeVacationTitlesChange={next => void updateFeed(feed.id, { includeVacationTitles: next })}
                            onCustomSummaryChange={next => void updateFeed(feed.id, { customSummary: next })}
                            compact
                          />

                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-2.5 py-1.5">
                            <span className="text-muted-foreground">
                              {t('Kalenderfarbe (für Apple Kalender & RFC 7986 Clients):', 'Calendar color (for Apple Calendar & RFC 7986 clients):')}
                            </span>
                            <div className="flex items-center gap-2">
                              <input
                                type="color"
                                aria-label={t(`Kalenderfarbe für ${feed.name}`, `Calendar color for ${feed.name}`)}
                                value={feed.color || '#3b82f6'}
                                onChange={e => void updateFeed(feed.id, { color: e.target.value })}
                                className="h-6 w-8 cursor-pointer rounded border bg-transparent p-0"
                              />
                              {feed.color && (
                                <button
                                  type="button"
                                  onClick={() => void updateFeed(feed.id, { color: null })}
                                  className="text-[11px] text-muted-foreground hover:text-foreground underline"
                                >
                                  {t('Zurücksetzen', 'Reset')}
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex justify-end">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={busyId === feed.id}
                              onClick={() => {
                                if (confirm(t('Diesen Abo-Link wirklich neu generieren?', 'Really regenerate this subscription link?'))) {
                                  void updateFeed(feed.id, { rotateToken: true })
                                }
                              }}
                              className="h-8 text-xs text-muted-foreground hover:text-foreground"
                            >
                              <RefreshCw className="h-3.5 w-3.5 mr-1" /> {t('Link erneuern', 'Regenerate link')}
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
