'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Briefcase,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Mail,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { useLanguage } from '@/components/i18n/language-provider'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { CategoryTagsInput } from '@/components/calendar/category-tags-input'
import { FeedEventMetadataFields } from '@/components/calendar/feed-event-metadata-fields'
import {
  buildPowerAutomateOutlookEmailPackageZip,
  buildPowerAutomatePackageZip,
  OUTLOOK_CATEGORY_COLOR_PRESETS,
} from '@/lib/outlook-sync'
import type {
  CalendarBusyStatus,
  CalendarFeedSubscription,
  CalendarSensitivity,
  OutlookSyncScheduleConfig,
  OutlookSyncTriggerMode,
  PreferencesPatch,
  UserPreferences,
  UserProfile,
} from '@/types'

interface OutlookSyncCardProps {
  calendarToken: string
  prefs: UserPreferences
  feeds: CalendarFeedSubscription[]
  origin: string
  onUpdateMainPrefs: (patch: PreferencesPatch) => void
  defaultExpanded?: boolean
  standalone?: boolean
}

type DateWindowPreset = 'default' | 'future' | 'all'
type IntervalHours = 1 | 3 | 6 | 12 | 24
type SyncTransportMode = 'outlook_email' | 'rss'

export function OutlookSyncCard({
  calendarToken,
  prefs,
  feeds,
  origin,
  onUpdateMainPrefs,
  defaultExpanded = false,
  standalone = false,
}: OutlookSyncCardProps) {
  const { language, t } = useLanguage()
  const queryClient = useQueryClient()

  const defaultFeedId = useMemo(() => {
    const workFeed = feeds.find(
      f =>
        /outlook|arbeit|work|büro|team/i.test(f.name) ||
        (Array.isArray(f.categories) && f.categories.length > 0),
    )
    return workFeed?.id ?? 'main'
  }, [feeds])

  const [expanded, setExpanded] = useState(defaultExpanded)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [showGuide, setShowGuide] = useState(() => !prefs.outlookSyncConfig?.lastSentAt)
  const [syncMode, setSyncMode] = useState<SyncTransportMode>('outlook_email')
  const [selectedTarget, setSelectedTarget] = useState<string>(defaultFeedId)
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copiedRss, setCopiedRss] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  const [smtpReady, setSmtpReady] = useState<boolean | null>(null)
  const storedSchedule = prefs.outlookSyncConfig
  const [workEmail, setWorkEmail] = useState(storedSchedule?.targetEmail ?? '')
  const [scheduleMode, setScheduleMode] = useState<OutlookSyncTriggerMode>(storedSchedule?.mode ?? 'manual')
  const [debounceMinutes, setDebounceMinutes] = useState<number>(storedSchedule?.debounceMinutes ?? 10)
  const [emailIntervalHours, setEmailIntervalHours] = useState<number>(storedSchedule?.intervalHours ?? 24)
  const [onlyIfChangedOnPeriodic, setOnlyIfChangedOnPeriodic] = useState<boolean>(
    storedSchedule?.onlyIfChangedOnPeriodic ?? true,
  )
  const [savedSchedule, setSavedSchedule] = useState<OutlookSyncScheduleConfig | null>(storedSchedule ?? null)
  const [savingSchedule, setSavingSchedule] = useState(false)
  const [scheduleSuccess, setScheduleSuccess] = useState('')
  const [sendingEmail, setSendingEmail] = useState(false)
  const [emailSuccess, setEmailSuccess] = useState('')

  // Power Automate flow options
  const [ensureCategories, setEnsureCategories] = useState(storedSchedule?.ensureCategories ?? true)
  const [categoryColor, setCategoryColor] = useState(storedSchedule?.categoryColor ?? 'preset7')
  const [reminder, setReminder] = useState(storedSchedule?.reminder ?? false)
  const [syncNotes, setSyncNotes] = useState(storedSchedule?.includeNotes ?? false)
  const [deleteEmailAfterSync, setDeleteEmailAfterSync] = useState(true)
  const [intervalHours, setIntervalHours] = useState<IntervalHours>(6)
  const [dateWindow, setDateWindow] = useState<DateWindowPreset>(
    storedSchedule?.pastDays === 'all' ? 'all' : storedSchedule?.pastDays === 0 ? 'future' : 'default',
  )
  const [flowDisplayName, setFlowDisplayName] = useState('Urlaubsplaner → Outlook Kalender Sync')
  const [customBaseUrl, setCustomBaseUrl] = useState('')
  const [showServerUrlField, setShowServerUrlField] = useState(false)

  useEffect(() => {
    if (!(standalone || expanded) || smtpReady !== null) return
    let cancelled = false
    fetch('/api/calendar/outlook-sync-email')
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!cancelled && data && typeof data.smtpReady === 'boolean') {
          setSmtpReady(data.smtpReady)
          if (data.config) {
            const cfg = data.config as OutlookSyncScheduleConfig
            setSavedSchedule(cfg)
            if (cfg.targetEmail) setWorkEmail(cfg.targetEmail)
            setScheduleMode(cfg.mode)
            setDebounceMinutes(cfg.debounceMinutes)
            setEmailIntervalHours(cfg.intervalHours)
            setOnlyIfChangedOnPeriodic(cfg.onlyIfChangedOnPeriodic ?? true)
          }
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [expanded, smtpReady, standalone])

  useEffect(() => {
    const profileEmail = queryClient.getQueryData<UserProfile>(['profile'])?.email
    if (profileEmail && !workEmail) {
      setWorkEmail(profileEmail)
    }
  }, [queryClient, workEmail])

  useEffect(() => {
    if (selectedTarget !== 'main' && !feeds.some(f => f.id === selectedTarget)) {
      setSelectedTarget(defaultFeedId)
    }
  }, [feeds, selectedTarget, defaultFeedId])

  const selectedFeed = selectedTarget === 'main' ? null : feeds.find(f => f.id === selectedTarget) ?? null
  const activeToken = selectedFeed?.token ?? calendarToken

  const activeCategories = selectedFeed
    ? (Array.isArray(selectedFeed.categories) ? selectedFeed.categories : [])
    : (prefs.feedCategories ?? [])
  const activeBusyStatus = selectedFeed ? selectedFeed.busyStatus : prefs.feedBusyStatus
  const activeSensitivity = selectedFeed ? selectedFeed.sensitivity : prefs.feedSensitivity
  const activeIncludeVacations = selectedFeed ? selectedFeed.includeVacations : (prefs.feedIncludeVacations ?? true)
  const activeIncludeGleittage = selectedFeed ? selectedFeed.includeGleittage : (prefs.feedIncludeGleittage ?? true)
  const activeIncludeSpecial = selectedFeed ? (selectedFeed.includeSpecial ?? true) : (prefs.feedIncludeSpecial ?? true)
  const activeIncludeVacationTitles = selectedFeed
    ? (selectedFeed.includeVacationTitles ?? true)
    : (prefs.feedIncludeVacationTitles ?? true)
  const activeCustomSummary = selectedFeed ? selectedFeed.customSummary : prefs.feedCustomSummary

  const effectiveBaseUrl = (customBaseUrl.trim() || origin).replace(/\/+$/, '')
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(effectiveBaseUrl)

  const syncQueryString = useMemo(() => {
    const params = new URLSearchParams()
    params.set('ensureCategories', ensureCategories ? '1' : '0')
    if (ensureCategories) params.set('categoryColor', categoryColor)
    if (reminder) params.set('reminder', '1')
    params.set('notes', syncNotes ? '1' : '0')
    params.set('public', '0')
    params.set('school', '0')
    params.set('bridge', '0')
    params.set('shared', '0')
    if (dateWindow === 'future') {
      params.set('pastDays', '0')
      params.set('futureDays', '730')
    } else if (dateWindow === 'all') {
      params.set('pastDays', 'all')
      params.set('futureDays', 'all')
    }
    return params.toString()
  }, [ensureCategories, categoryColor, reminder, syncNotes, dateWindow])

  const feedRssUrl = useMemo(() => {
    if (!activeToken || !effectiveBaseUrl) return ''
    return `${effectiveBaseUrl}/api/calendar/${activeToken}/feed.rss?${syncQueryString}`
  }, [activeToken, effectiveBaseUrl, syncQueryString])

  const syncJsonUrl = useMemo(() => {
    if (!activeToken || !origin) return ''
    return `${origin}/api/calendar/${activeToken}/sync.json?${syncQueryString}`
  }, [activeToken, origin, syncQueryString])

  async function patchCustomFeed(id: string, patch: Record<string, unknown>) {
    setBusy(true)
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
          : prev,
      )
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Speichern fehlgeschlagen.', 'Failed to save.'))
    } finally {
      setBusy(false)
    }
  }

  function updateSelectedField(patch: {
    includeVacations?: boolean
    includeGleittage?: boolean
    includeSpecial?: boolean
    includeVacationTitles?: boolean
    customSummary?: string | null
    categories?: string[]
    busyStatus?: CalendarBusyStatus | null
    sensitivity?: CalendarSensitivity | null
  }) {
    if (selectedFeed) {
      void patchCustomFeed(selectedFeed.id, patch)
      return
    }
    const prefPatch: PreferencesPatch = {}
    if (patch.includeVacations !== undefined) prefPatch.feedIncludeVacations = patch.includeVacations
    if (patch.includeGleittage !== undefined) prefPatch.feedIncludeGleittage = patch.includeGleittage
    if (patch.includeSpecial !== undefined) prefPatch.feedIncludeSpecial = patch.includeSpecial
    if (patch.includeVacationTitles !== undefined) prefPatch.feedIncludeVacationTitles = patch.includeVacationTitles
    if (patch.customSummary !== undefined) prefPatch.feedCustomSummary = patch.customSummary
    if (patch.categories !== undefined) prefPatch.feedCategories = patch.categories
    if (patch.busyStatus !== undefined) prefPatch.feedBusyStatus = patch.busyStatus
    if (patch.sensitivity !== undefined) prefPatch.feedSensitivity = patch.sensitivity
    onUpdateMainPrefs(prefPatch)
  }

  async function createDedicatedWorkFeed() {
    setCreating(true)
    setError('')
    try {
      const res = await fetch('/api/calendar/feeds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: t('Arbeits-Outlook', 'Work Outlook'),
          includeVacations: true,
          includeGleittage: true,
          includeSpecial: true,
          includeNotes: false,
          includeNoteTitles: false,
          includeVacationTitles: false,
          includePublicHolidays: false,
          includeSchoolHolidays: false,
          includeBridgeDays: false,
          includeSharedOverlays: false,
          busyStatus: 'oof',
          sensitivity: 'normal',
          categories: activeCategories,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Abo konnte nicht erstellt werden.', 'Could not create feed.'))
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
      if (data.feed?.id) setSelectedTarget(data.feed.id)
      setExpanded(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Fehler beim Erstellen.', 'Failed to create.'))
    } finally {
      setCreating(false)
    }
  }

  function handleDownloadPackage() {
    if (syncMode === 'rss' && !feedRssUrl) return
    const zipBytes = syncMode === 'outlook_email'
      ? buildPowerAutomateOutlookEmailPackageZip({
          flowDisplayName,
          deleteEmailAfterSync,
        })
      : buildPowerAutomatePackageZip({
          feedRssUrl,
          flowDisplayName,
          intervalHours,
        })
    const copy = new Uint8Array(zipBytes.byteLength)
    copy.set(zipBytes)
    const blob = new Blob([copy.buffer], { type: 'application/zip' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = syncMode === 'outlook_email'
      ? 'urlaubsplaner-outlook-email-sync.zip'
      : 'urlaubsplaner-outlook-sync.zip'
    a.click()
    URL.revokeObjectURL(url)
    setDownloaded(true)
    setTimeout(() => setDownloaded(false), 3500)
  }

  async function handleSendSyncEmail() {
    setSendingEmail(true)
    setError('')
    setEmailSuccess('')
    try {
      const res = await fetch('/api/calendar/outlook-sync-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feedId: selectedTarget,
          toEmail: workEmail.trim(),
          ensureCategories,
          categoryColor,
          reminder,
          includeNotes: syncNotes,
          pastDays: dateWindow === 'future' ? 0 : dateWindow === 'all' ? 'all' : 60,
          futureDays: dateWindow === 'all' ? 'all' : 730,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Sync-E-Mail konnte nicht gesendet werden.', 'Could not send sync email.'))
      if (data.config) setSavedSchedule(data.config)
      setEmailSuccess(
        t(
          `Sync-E-Mail mit ${data.eventCount} Termin(en) an ${data.sentTo} gesendet! Power Automate aktualisiert deinen Outlook-Kalender in Kürze.`,
          `Sync email with ${data.eventCount} event(s) sent to ${data.sentTo}! Power Automate will update your Outlook calendar shortly.`,
        ),
      )
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Versand fehlgeschlagen.', 'Failed to send.'))
    } finally {
      setSendingEmail(false)
    }
  }

  async function handleSaveSchedule() {
    setSavingSchedule(true)
    setError('')
    setScheduleSuccess('')
    try {
      const configPayload: OutlookSyncScheduleConfig = {
        mode: scheduleMode,
        targetEmail: workEmail.trim(),
        feedId: selectedTarget,
        debounceMinutes,
        intervalHours: emailIntervalHours,
        onlyIfChangedOnPeriodic,
        ensureCategories,
        categoryColor,
        reminder,
        includeNotes: syncNotes,
        pastDays: dateWindow === 'future' ? 0 : dateWindow === 'all' ? 'all' : 60,
        futureDays: dateWindow === 'all' ? 'all' : 730,
      }
      const res = await fetch('/api/calendar/outlook-sync-email', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: configPayload }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || t('Zeitplan konnte nicht gespeichert werden.', 'Could not save sync schedule.'))
      if (data.config) setSavedSchedule(data.config)
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
      setScheduleSuccess(
        scheduleMode === 'manual'
          ? t('Sync-Einstellung gespeichert (nur manueller Versand).', 'Sync setting saved (manual send only).')
          : t('Automatischer Outlook-Sync-Zeitplan gespeichert und aktiviert!', 'Automatic Outlook sync schedule saved and enabled!'),
      )
      setTimeout(() => setScheduleSuccess(''), 4000)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Speichern fehlgeschlagen.', 'Failed to save.'))
    } finally {
      setSavingSchedule(false)
    }
  }

  async function copyRssUrl() {
    if (!feedRssUrl) return
    try {
      await navigator.clipboard.writeText(feedRssUrl)
      setCopiedRss(true)
      setTimeout(() => setCopiedRss(false), 2000)
    } catch {
      setError(t('Kopieren nicht möglich. Bitte markiere die URL manuell.', 'Could not copy. Please select the URL manually.'))
    }
  }

  const busyLabelMap: Record<string, string> = {
    '': t('Abwesend', 'Out of Office'),
    oof: t('Abwesend', 'Out of Office'),
    busy: t('Beschäftigt', 'Busy'),
    free: t('Frei', 'Free'),
    tentative: t('Mit Vorbehalt', 'Tentative'),
    workingElsewhere: t('Anderer Ort', 'Working elsewhere'),
  }
  const dateWindowSummary =
    dateWindow === 'all'
      ? t('Alle Jahre', 'All years')
      : dateWindow === 'future'
        ? t('Ab heute + 2 Jahre', 'Today + 2 years')
        : t('60 Tage + 2 Jahre', '60 days + 2 years')
  const advancedSummary = [
    syncMode === 'outlook_email' ? t('E-Mail-Sync', 'Email sync') : 'RSS-Feed',
    `${t('Status', 'Status')}: ${busyLabelMap[activeBusyStatus ?? ''] ?? t('Abwesend', 'Out of Office')}`,
    dateWindowSummary,
  ].join(' · ')

  const cardClass = standalone
    ? 'rounded-xl border bg-card p-5 sm:p-6 space-y-4'
    : 'rounded-lg border bg-background/80 p-3 space-y-3'

  const bodyContent = (
    <div className={standalone ? 'space-y-5 text-sm' : 'space-y-3 border-t border-primary/15 pt-3 text-xs'}>
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
          {error}
        </p>
      )}

      {/* Card 1: What should be synced? */}
      <section className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className={standalone ? 'text-base font-semibold text-foreground' : 'text-xs font-semibold text-foreground'}>
              {t('1. Was wird synchronisiert?', '1. What gets synced?')}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t(
                'Wähle den Feed, die gewünschten Einträge und optionale Outlook-Kategorien.',
                'Choose the feed, included entry types, and optional Outlook categories.',
              )}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={creating || busy}
            onClick={() => void createDedicatedWorkFeed()}
            className="h-8 shrink-0 text-xs"
          >
            <Plus className="h-3.5 w-3.5 mr-1" />
            {t('Eigenes Arbeits-Outlook-Abo', 'Dedicated Work Outlook feed')}
          </Button>
        </div>

        <select
          id="outlook-sync-feed-select"
          aria-label={t('Abo für Outlook-Sync wählen', 'Select feed for Outlook sync')}
          value={selectedTarget}
          onChange={e => setSelectedTarget(e.target.value)}
          className="min-h-10 w-full rounded-lg border bg-background px-3 text-xs"
        >
          <option value="main">
            {t('Haupt-Feed (Standard-Abo)', 'Main feed (default subscription)')}
          </option>
          {feeds.map(f => (
            <option key={f.id} value={f.id}>
              {f.name}
              {Array.isArray(f.categories) && f.categories.length > 0 ? ` — [${f.categories.join(', ')}]` : ''}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background/60 px-3 py-1.5 text-xs">
            <span>🌴 {t('Urlaub', 'Vacation')}</span>
            <Switch
              className="shrink-0"
              checked={activeIncludeVacations}
              disabled={busy}
              onCheckedChange={checked => updateSelectedField({ includeVacations: checked })}
            />
          </label>
          <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background/60 px-3 py-1.5 text-xs">
            <span>⏰ {t('Gleittage', 'Flex days')}</span>
            <Switch
              className="shrink-0"
              checked={activeIncludeGleittage}
              disabled={busy}
              onCheckedChange={checked => updateSelectedField({ includeGleittage: checked })}
            />
          </label>
          <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background/60 px-3 py-1.5 text-xs">
            <span>✨ {t('Sonderurlaub', 'Special leave')}</span>
            <Switch
              className="shrink-0"
              checked={activeIncludeSpecial}
              disabled={busy}
              onCheckedChange={checked => updateSelectedField({ includeSpecial: checked })}
            />
          </label>
        </div>

        <div className="space-y-1.5 pt-1">
          <span className="text-xs font-medium text-foreground block">
            {t('Outlook-Kategorien (optional)', 'Outlook categories (optional)')}
          </span>
          <CategoryTagsInput
            value={activeCategories}
            onChange={next => updateSelectedField({ categories: next })}
            compact
          />
          <p className="text-[11px] text-muted-foreground">
            {t(
              'Werden jedem synchronisierten Termin zugewiesen (z.B. für Gruppenkalender-Regeln). Leer = keine Kategorie.',
              'Assigned to every synced event (e.g. for team calendar rules). Leave empty for none.',
            )}
          </p>
        </div>
      </section>

      {/* Card 2: One-time Power Automate Setup */}
      <section className={cardClass}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className={standalone ? 'text-base font-semibold text-foreground' : 'text-xs font-semibold text-foreground'}>
              {t('2. Einmalig in Power Automate einrichten', '2. One-time setup in Power Automate')}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t(
                'Schreibt deine Abwesenheiten direkt in deinen primären Outlook-Kalender – ohne IT-Freigabe oder Premium-Lizenz.',
                'Writes your absences directly to your primary Outlook calendar — no IT approval or premium license required.',
              )}
            </p>
          </div>
          <a
            href="https://make.powerautomate.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline shrink-0"
          >
            make.powerautomate.com <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            onClick={handleDownloadPackage}
            disabled={syncMode === 'rss' && !feedRssUrl}
          >
            {downloaded ? <Check className="h-4 w-4 mr-1.5" /> : <Download className="h-4 w-4 mr-1.5" />}
            {downloaded
              ? t('Paket heruntergeladen!', 'Package downloaded!')
              : syncMode === 'outlook_email'
                ? t('Power-Automate-Paket (.zip) herunterladen', 'Download Power Automate package (.zip)')
                : t('Power-Automate-Paket (.zip, RSS) herunterladen', 'Download Power Automate package (.zip, RSS)')}
          </Button>
          {syncMode === 'rss' && (
            <Button type="button" variant="outline" onClick={() => void copyRssUrl()} disabled={!feedRssUrl}>
              {copiedRss ? <Check className="h-4 w-4 mr-1.5 text-emerald-600" /> : <Copy className="h-4 w-4 mr-1.5" />}
              {copiedRss ? t('Sync-URL kopiert!', 'Sync URL copied!') : t('Sync-URL kopieren', 'Copy sync URL')}
            </Button>
          )}
        </div>

        <div className="rounded-lg border bg-muted/20">
          <button
            type="button"
            onClick={() => setShowGuide(v => !v)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/40"
          >
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              {t('Einrichtungs-Anleitung (4 Schritte)', 'Setup guide (4 steps)')}
            </span>
            {showGuide ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
          </button>
          {showGuide && (
            <div className="space-y-2 border-t px-3 py-2.5 text-xs text-muted-foreground">
              <ol className="list-decimal pl-4 space-y-1">
                <li>
                  {t(
                    'Klicke oben auf „Power-Automate-Paket (.zip) herunterladen“.',
                    'Click "Download Power Automate package (.zip)" above.',
                  )}
                </li>
                <li>
                  {t(
                    'Öffne make.powerautomate.com mit deinem Arbeitskonto → „Meine Flows“ → „Importieren“ → „Paket importieren (Legacy)“.',
                    'Open make.powerautomate.com with your work account → "My flows" → "Import" → "Import Package (Legacy)".',
                  )}
                </li>
                <li>
                  {syncMode === 'outlook_email'
                    ? t(
                        'Lade die .zip-Datei hoch, wähle bei „Office 365 Outlook“ deine Verbindung aus (es wird nur dieser eine Connector benötigt!) und klicke auf „Importieren“.',
                        'Upload the .zip file, select your "Office 365 Outlook" connection (only this single connector is needed!), and click "Import".',
                      )
                    : t(
                        'Lade die .zip-Datei hoch, wähle bei „RSS“ und „Office 365 Outlook“ jeweils deine Verbindung aus (neu anlegen falls nötig) und klicke auf „Importieren“.',
                        'Upload the .zip file, select your connections for "RSS" and "Office 365 Outlook" (create if needed), and click "Import".',
                      )}
                </li>
                <li>
                  {syncMode === 'outlook_email'
                    ? t(
                        'Öffne den Flow unter „Meine Flows“, klicke auf „Aktivieren“ und löse unten einmal „Jetzt an Outlook senden“ aus.',
                        'Open the flow under "My flows", click "Turn on", and trigger "Send to Outlook now" below.',
                      )
                    : t(
                        'Öffne den importierten Flow unter „Meine Flows“ und klicke auf „Aktivieren“ (und einmal auf „Ausführen“ für den sofortigen Abgleich).',
                        'Open the imported flow under "My flows" and click "Turn on" (and "Run" once for immediate sync).',
                      )}
                </li>
              </ol>
              <p className="text-[11px]">
                {t(
                  'Der Flow synchronisiert nur deine eigenen Urlaubstage und löscht stornierte Tage automatisch wieder aus deinem Outlook-Hauptkalender.',
                  'The flow only manages your synced vacation events and cleanly removes canceled days from your primary Outlook calendar.',
                )}
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Card 3: Send & Automatic Schedule */}
      <section className={cardClass}>
        {syncMode === 'outlook_email' ? (
          <>
            <div className="space-y-0.5">
              <h3 className="flex items-center gap-2 text-sm sm:text-base font-semibold text-foreground">
                <Mail className="h-4 w-4 text-primary" />
                {t('3. Sync senden & Automatik', '3. Send sync & automatic schedule')}
              </h3>
              <p className="text-xs text-muted-foreground">
                {t(
                  'Sende deinen aktuellen Urlaubsstand per Sync-Mail an dein Arbeits-Outlook oder richte einen automatischen Versand ein.',
                  'Send your current vacation plan via sync email to your work Outlook or configure automatic sending.',
                )}
              </p>
            </div>

            {smtpReady ? (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="email"
                    value={workEmail}
                    onChange={e => setWorkEmail(e.target.value)}
                    placeholder={t('dein.name@firma.de', 'your.name@company.com')}
                    className="min-h-10 flex-1 rounded-lg border bg-background px-3 text-xs"
                  />
                  <Button
                    type="button"
                    disabled={sendingEmail || !workEmail.trim()}
                    onClick={() => void handleSendSyncEmail()}
                    className="min-h-10 shrink-0"
                  >
                    <Send className="h-4 w-4 mr-1.5" />
                    {sendingEmail ? t('Wird gesendet…', 'Sending…') : t('Jetzt an Outlook senden', 'Send to Outlook now')}
                  </Button>
                </div>

                <div className="space-y-3 border-t pt-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1 sm:col-span-2">
                      <span className="text-xs font-medium text-foreground block">
                        {t('Automatischer Versand', 'Automatic sending')}
                      </span>
                      <select
                        value={scheduleMode}
                        onChange={e => setScheduleMode(e.target.value as OutlookSyncTriggerMode)}
                        className="min-h-9 w-full rounded-lg border bg-background px-2.5 text-xs"
                      >
                        <option value="manual">{t('Nur manuell (per Klick)', 'Manual only (by click)')}</option>
                        <option value="on_change">{t('Nach jeder Änderung (mit Sammel-Verzögerung)', 'After every change (with batching delay)')}</option>
                        <option value="periodic">{t('Regelmäßig in festen Zeitabständen', 'Periodically at fixed intervals')}</option>
                        <option value="both">{t('Beides: Nach Änderungen (verzögert) + Regelmäßig', 'Both: After changes (delayed) + Periodic')}</option>
                      </select>
                    </label>

                    {(scheduleMode === 'on_change' || scheduleMode === 'both') && (
                      <label className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground block">
                          {t('Wartezeit nach letzter Änderung', 'Delay after last change')}
                        </span>
                        <select
                          value={debounceMinutes}
                          onChange={e => setDebounceMinutes(Number(e.target.value))}
                          className="min-h-9 w-full rounded-lg border bg-background px-2.5 text-xs"
                        >
                          <option value={0}>{t('Sofort (0 Min.)', 'Immediately (0 min)')}</option>
                          <option value={2}>{t('2 Minuten (kurzes Sammeln)', '2 minutes')}</option>
                          <option value={5}>{t('5 Minuten', '5 minutes')}</option>
                          <option value={10}>{t('10 Minuten (Empfohlen)', '10 minutes (recommended)')}</option>
                          <option value={30}>{t('30 Minuten', '30 minutes')}</option>
                        </select>
                      </label>
                    )}

                    {(scheduleMode === 'periodic' || scheduleMode === 'both') && (
                      <label className="space-y-1">
                        <span className="text-xs font-medium text-muted-foreground block">
                          {t('Regelmäßiger Rhythmus', 'Periodic interval')}
                        </span>
                        <select
                          value={emailIntervalHours}
                          onChange={e => setEmailIntervalHours(Number(e.target.value))}
                          className="min-h-9 w-full rounded-lg border bg-background px-2.5 text-xs"
                        >
                          <option value={6}>{t('Alle 6 Stunden', 'Every 6 hours')}</option>
                          <option value={12}>{t('Alle 12 Stunden', 'Every 12 hours')}</option>
                          <option value={24}>{t('Täglich (alle 24 Std.)', 'Daily (every 24h)')}</option>
                          <option value={168}>{t('Wöchentlich (alle 7 Tage)', 'Weekly (every 7 days)')}</option>
                        </select>
                      </label>
                    )}

                    {(scheduleMode === 'periodic' || scheduleMode === 'both') && (
                      <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background/60 px-3 py-1.5 sm:col-span-2">
                        <span className="text-xs">{t('Nur senden, wenn sich seit dem letzten Sync etwas geändert hat', 'Only send on periodic ticks if something changed since last sync')}</span>
                        <Switch className="shrink-0" checked={onlyIfChangedOnPeriodic} onCheckedChange={setOnlyIfChangedOnPeriodic} />
                      </label>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={savingSchedule || (scheduleMode !== 'manual' && !workEmail.trim())}
                      onClick={() => void handleSaveSchedule()}
                      className="h-9 text-xs"
                    >
                      {savingSchedule ? t('Speichert…', 'Saving…') : t('Zeitplan speichern', 'Save schedule')}
                    </Button>

                    {savedSchedule && (
                      <span className="text-[11px] text-muted-foreground">
                        {savedSchedule.pendingSince
                          ? t('Änderungen vorgemerkt – automatischer Versand folgt in Kürze.', 'Changes queued — automatic send scheduled.')
                          : savedSchedule.nextRunAt
                            ? `${t('Nächster Sync:', 'Next sync:')} ${new Date(savedSchedule.nextRunAt).toLocaleString(language === 'en' ? 'en-US' : 'de-DE')}`
                            : savedSchedule.lastSentAt
                              ? `${t('Zuletzt gesendet:', 'Last sent:')} ${new Date(savedSchedule.lastSentAt).toLocaleString(language === 'en' ? 'en-US' : 'de-DE')}`
                              : ''}
                      </span>
                    )}
                  </div>

                  {savedSchedule?.lastError && (
                    <p className="text-xs text-destructive">
                      {t('Letzter Versandfehler:', 'Last send error:')} {savedSchedule.lastError}
                    </p>
                  )}
                  {scheduleSuccess && (
                    <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                      {scheduleSuccess}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3">
                <p className="text-xs text-muted-foreground flex-1 min-w-[200px]">
                  {t(
                    'Lade die Sync-Datei (.json) herunter und sende sie per E-Mail mit Betreff „[Urlaubsplaner-Sync]“ an dein Arbeits-Outlook.',
                    'Download the sync file (.json) and email it to your work Outlook with subject "[Urlaubsplaner-Sync]".',
                  )}
                </p>
                {syncJsonUrl && (
                  <Button asChild size="sm" variant="outline" className="shrink-0">
                    <a href={syncJsonUrl} download="urlaubsplaner-sync.json">
                      <Download className="h-4 w-4 mr-1.5" />
                      {t('Sync-Datei (.json) herunterladen', 'Download sync file (.json)')}
                    </a>
                  </Button>
                )}
              </div>
            )}

            {emailSuccess && (
              <p role="status" className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                {emailSuccess}
              </p>
            )}
          </>
        ) : (
          <div className="space-y-2">
            <h3 className="text-sm sm:text-base font-semibold text-foreground">
              {t('3. Verwendeter RSS-Sync-Feed', '3. Active RSS sync feed')}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t(
                'Änderungen an Kategorien oder Urlaubstagen wirken automatisch beim nächsten Abruf ohne Neu-Import.',
                'Changes to categories or vacation days take effect automatically on the next poll without re-importing.',
              )}
            </p>
            <input
              readOnly
              aria-label={t('Outlook Sync Feed URL', 'Outlook sync feed URL')}
              value={feedRssUrl}
              className="min-h-10 w-full rounded-lg border bg-muted px-3 font-mono text-xs"
            />
          </div>
        )}
      </section>

      {/* Card 4: Advanced Options (collapsed by default) */}
      <section className={standalone ? 'rounded-xl border bg-card overflow-hidden' : 'rounded-lg border bg-background/80 overflow-hidden'}>
        <button
          type="button"
          onClick={() => setShowAdvanced(v => !v)}
          className="flex w-full items-center justify-between gap-3 p-4 sm:px-6 text-left hover:bg-muted/30 transition-colors"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="text-sm font-semibold text-foreground">
              {t('Erweiterte Optionen', 'Advanced options')}
            </div>
            <div className="truncate text-xs text-muted-foreground">
              {advancedSummary}
            </div>
          </div>
          {showAdvanced ? <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />}
        </button>

        {showAdvanced && (
          <div className="space-y-5 border-t p-4 sm:p-6 text-xs">
            {/* Transport method */}
            <div className="space-y-2">
              <div className="font-semibold text-foreground">
                {t('Sync-Verfahren', 'Sync method')}
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setSyncMode('outlook_email')}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    syncMode === 'outlook_email'
                      ? 'border-primary bg-primary/10'
                      : 'bg-background hover:bg-muted/40'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>{t('Nur Outlook (1-Connector E-Mail-Sync)', 'Outlook only (1-connector email sync)')}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {t(
                      'Empfohlen für Firmen: Nutzt ausschließlich Office 365 Outlook – wird nie durch DLP-Richtlinien blockiert.',
                      'Recommended for companies: Uses only Office 365 Outlook — never blocked by DLP policies.',
                    )}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setSyncMode('rss')}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    syncMode === 'rss'
                      ? 'border-primary bg-primary/10'
                      : 'bg-background hover:bg-muted/40'
                  }`}
                >
                  <div className="font-semibold text-foreground">
                    {t('RSS-Feed (Zeitplan-Abruf)', 'RSS feed (scheduled polling)')}
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {t(
                      'Pollt automatisch im Hintergrund – nur nutzbar, wenn RSS in eurer Umgebung nicht per DLP gesperrt ist.',
                      'Polls automatically in the background — only works if RSS is not blocked by DLP in your tenant.',
                    )}
                  </p>
                </button>
              </div>
            </div>

            {/* Event details & privacy */}
            <div className="space-y-2 border-t pt-4">
              <div className="font-semibold text-foreground">
                {t('Termin-Details & Datenschutz', 'Event details & privacy')}
              </div>
              <FeedEventMetadataFields
                categories={activeCategories}
                busyStatus={activeBusyStatus}
                sensitivity={activeSensitivity}
                includeVacationTitles={activeIncludeVacationTitles}
                customSummary={activeCustomSummary}
                onCategoriesChange={next => updateSelectedField({ categories: next })}
                onBusyStatusChange={next => updateSelectedField({ busyStatus: next })}
                onSensitivityChange={next => updateSelectedField({ sensitivity: next })}
                onIncludeVacationTitlesChange={next => updateSelectedField({ includeVacationTitles: next })}
                onCustomSummaryChange={next => updateSelectedField({ customSummary: next })}
                compact
                hideCategories
                defaultBusyLabel={{ de: 'Standard (Abwesend / OOF)', en: 'Default (Out of Office)' }}
                defaultSensitivityLabel={{ de: 'Standard (Normal)', en: 'Default (Normal)' }}
              />
            </div>

            {/* Power Automate Flow Options */}
            <div className="space-y-3 border-t pt-4">
              <div className="font-semibold text-foreground">
                {t('Power-Automate-Optionen', 'Power Automate options')}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {syncMode === 'rss' ? (
                  <label className="space-y-1">
                    <span className="font-medium text-foreground block">
                      {t('Sync-Intervall', 'Sync interval')}
                    </span>
                    <select
                      value={intervalHours}
                      onChange={e => setIntervalHours(Number(e.target.value) as IntervalHours)}
                      className="min-h-9 w-full rounded-lg border bg-background px-2.5 text-xs"
                    >
                      <option value={1}>{t('Jede Stunde', 'Every hour')}</option>
                      <option value={3}>{t('Alle 3 Stunden', 'Every 3 hours')}</option>
                      <option value={6}>{t('Alle 6 Stunden (Empfohlen)', 'Every 6 hours (recommended)')}</option>
                      <option value={12}>{t('Alle 12 Stunden', 'Every 12 hours')}</option>
                      <option value={24}>{t('Einmal täglich (alle 24 Std.)', 'Once daily (every 24h)')}</option>
                    </select>
                  </label>
                ) : (
                  <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5">
                    <span>{t('Sync-E-Mail nach Abgleich löschen', 'Auto-delete sync email after sync')}</span>
                    <Switch className="shrink-0" checked={deleteEmailAfterSync} onCheckedChange={setDeleteEmailAfterSync} />
                  </label>
                )}

                <label className="space-y-1">
                  <span className="font-medium text-foreground block">
                    {t('Zeitraum für Synchronisation', 'Sync date window')}
                  </span>
                  <select
                    value={dateWindow}
                    onChange={e => setDateWindow(e.target.value as DateWindowPreset)}
                    className="min-h-9 w-full rounded-lg border bg-background px-2.5 text-xs"
                  >
                    <option value="default">{t('60 Tage Rückblick + 2 Jahre Zukunft (Empfohlen)', '60 days back + 2 years ahead (recommended)')}</option>
                    <option value="future">{t('Nur ab heute + 2 Jahre Zukunft', 'From today + 2 years ahead only')}</option>
                    <option value="all">{t('Alle Jahre (komplette Historie)', 'All years (complete history)')}</option>
                  </select>
                </label>

                <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5">
                  <span>{t('Fehlende Kategorien in Outlook anlegen', 'Auto-create missing categories in Outlook')}</span>
                  <Switch className="shrink-0" checked={ensureCategories} onCheckedChange={setEnsureCategories} />
                </label>

                <label className="space-y-1">
                  <span className="font-medium text-foreground block">
                    {t('Farbe für neue Kategorien', 'Color for new categories')}
                  </span>
                  <select
                    value={categoryColor}
                    disabled={!ensureCategories}
                    onChange={e => setCategoryColor(e.target.value)}
                    className="min-h-9 w-full rounded-lg border bg-background px-2.5 text-xs disabled:opacity-50"
                  >
                    {OUTLOOK_CATEGORY_COLOR_PRESETS.map(preset => (
                      <option key={preset.id} value={preset.id}>
                        {language === 'en' ? preset.enLabel : preset.deLabel} ({preset.id})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5">
                  <span>{t('Outlook-Erinnerung aktivieren', 'Enable Outlook reminder')}</span>
                  <Switch className="shrink-0" checked={reminder} onCheckedChange={setReminder} />
                </label>

                <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5">
                  <span>📝 {t('Eigene Notizen mitsynchronisieren', 'Include personal notes in sync')}</span>
                  <Switch className="shrink-0" checked={syncNotes} onCheckedChange={setSyncNotes} />
                </label>

                <label className="space-y-1 sm:col-span-2">
                  <span className="font-medium text-foreground block">
                    {t('Flow-Name in Power Automate', 'Flow name in Power Automate')}
                  </span>
                  <input
                    type="text"
                    maxLength={80}
                    value={flowDisplayName}
                    onChange={e => setFlowDisplayName(e.target.value)}
                    className="min-h-9 w-full rounded-lg border bg-background px-3 text-xs"
                  />
                </label>
              </div>

              {syncMode === 'rss' && (isLocalhost || showServerUrlField) && (
                <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                  <span className="font-medium text-foreground block">
                    {t('Öffentliche Server-URL (für Power Automate Cloud)', 'Public server URL (for Power Automate Cloud)')}
                  </span>
                  {isLocalhost && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      {t(
                        'Hinweis: Microsoft Power Automate läuft in der Cloud und kann „localhost“ nicht erreichen. Trage hier die öffentliche HTTPS-Adresse deines Urlaubsplaners ein.',
                        'Note: Microsoft Power Automate runs in the cloud and cannot reach "localhost". Enter the public HTTPS URL of your Vacation Planner instance.',
                      )}
                    </p>
                  )}
                  <input
                    type="url"
                    value={customBaseUrl}
                    onChange={e => setCustomBaseUrl(e.target.value)}
                    placeholder={origin || 'https://urlaubsplaner.example.com'}
                    className="min-h-9 w-full rounded-lg border bg-background px-2.5 font-mono text-[11px]"
                  />
                </div>
              )}

              {syncMode === 'rss' && !isLocalhost && !showServerUrlField && (
                <button
                  type="button"
                  onClick={() => setShowServerUrlField(true)}
                  className="text-[11px] text-muted-foreground underline hover:text-foreground"
                >
                  {t('Server-URL für Sync manuell anpassen', 'Customize server URL for sync')}
                </button>
              )}

              {syncMode === 'outlook_email' && syncJsonUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/20 p-2.5">
                  <span className="text-muted-foreground">
                    {t('Manueller Export für E-Mail-Import:', 'Manual export for email import:')}
                  </span>
                  <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                    <a href={syncJsonUrl} download="urlaubsplaner-sync.json">
                      <Download className="h-3.5 w-3.5 mr-1.5" />
                      {t('Sync-Datei (.json) herunterladen', 'Download sync file (.json)')}
                    </a>
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  )

  if (standalone) {
    return bodyContent
  }

  return (
    <div className="rounded-xl border border-primary/25 bg-primary/5 p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded(v => !v)}
          className="flex flex-1 items-start gap-2.5 text-left"
        >
          <Briefcase className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-foreground">
              <span>{t('Arbeits-Outlook Hauptkalender Sync (inkl. Kategorien & Gruppenkalender)', 'Work Outlook Primary Calendar Sync (with Categories & Team Calendar)')}</span>
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                Power Automate Standard
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {t(
                'Schreibt deine Urlaube automatisch direkt in deinen primären Outlook-Kalender (neues Outlook, Web & Mac) mit frei wählbaren Kategorien & Status „Abwesend“ – ganz ohne IT-Freigabe oder Premium-Lizenz.',
                'Automatically writes your vacations directly into your primary Outlook calendar (New Outlook, Web & Mac) with customizable categories & Out-of-Office status — no IT approval or premium license required.',
              )}
            </p>
          </div>
          {expanded ? <ChevronUp className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />}
        </button>
      </div>

      {expanded && bodyContent}
    </div>
  )
}
