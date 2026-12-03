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
    if (!expanded || smtpReady !== null) return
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
  }, [expanded, smtpReady])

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

      {expanded && (
        <div className="space-y-3 border-t border-primary/15 pt-3 text-xs">
          {error && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 p-2 text-destructive">
              {error}
            </p>
          )}

          {/* Target Feed Selection */}
          <div className="space-y-1.5 rounded-lg border bg-background/80 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="outlook-sync-feed-select" className="font-semibold text-foreground">
                {t('1. Welches Abo soll mit Outlook synchronisiert werden?', '1. Which feed should sync to Outlook?')}
              </label>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={creating || busy}
                onClick={() => void createDedicatedWorkFeed()}
                className="h-7 text-[11px]"
              >
                <Plus className="h-3 w-3 mr-1" />
                {t('Eigenes Arbeits-Outlook-Abo anlegen', 'Create dedicated Work Outlook feed')}
              </Button>
            </div>

            <select
              id="outlook-sync-feed-select"
              value={selectedTarget}
              onChange={e => setSelectedTarget(e.target.value)}
              className="min-h-9 w-full rounded-lg border bg-background px-2.5 text-xs"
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

            <div className="grid grid-cols-1 gap-1.5 pt-1 sm:grid-cols-3">
              <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md border bg-card px-2.5 py-1">
                <span>🌴 {t('Urlaub', 'Vacation')}</span>
                <Switch
                  checked={activeIncludeVacations}
                  disabled={busy}
                  onCheckedChange={checked => updateSelectedField({ includeVacations: checked })}
                />
              </label>
              <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md border bg-card px-2.5 py-1">
                <span>⏰ {t('Gleittage', 'Flex days')}</span>
                <Switch
                  checked={activeIncludeGleittage}
                  disabled={busy}
                  onCheckedChange={checked => updateSelectedField({ includeGleittage: checked })}
                />
              </label>
              <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-md border bg-card px-2.5 py-1">
                <span>✨ {t('Sonderurlaub', 'Special leave')}</span>
                <Switch
                  checked={activeIncludeSpecial}
                  disabled={busy}
                  onCheckedChange={checked => updateSelectedField({ includeSpecial: checked })}
                />
              </label>
            </div>
          </div>

          {/* Configurable Categories, Status & Privacy */}
          <div className="rounded-lg border bg-background/80 p-3 space-y-2">
            <div className="font-semibold text-foreground">
              {t('2. Kategorien, Verfügbarkeit & Datenschutz', '2. Categories, availability & privacy')}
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
              defaultBusyLabel={{ de: 'Standard (Abwesend / OOF)', en: 'Default (Out of Office)' }}
              defaultSensitivityLabel={{ de: 'Standard (Normal)', en: 'Default (Normal)' }}
            />
          </div>

          {/* Power Automate Flow Package Settings */}
          <div className="rounded-lg border bg-background/80 p-3 space-y-3">
            <div className="font-semibold text-foreground">
              {t('3. Sync-Verfahren & Power-Automate-Paket', '3. Sync method & Power Automate package')}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setSyncMode('outlook_email')}
                className={`rounded-lg border p-2.5 text-left transition-colors ${
                  syncMode === 'outlook_email'
                    ? 'border-primary bg-primary/10'
                    : 'bg-card hover:bg-muted/40'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{t('Nur Outlook (1-Connector E-Mail-Sync)', 'Outlook only (1-connector email sync)')}</span>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {t(
                    'Empfohlen für Firmen: Nutzt ausschließlich Office 365 Outlook – wird nie durch DLP-Richtlinien wie „Personal Productivity“ blockiert.',
                    'Recommended for companies: Uses only Office 365 Outlook — never blocked by DLP policies like "Personal Productivity".',
                  )}
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSyncMode('rss')}
                className={`rounded-lg border p-2.5 text-left transition-colors ${
                  syncMode === 'rss'
                    ? 'border-primary bg-primary/10'
                    : 'bg-card hover:bg-muted/40'
                }`}
              >
                <div className="font-semibold text-foreground">
                  {t('RSS-Feed (Zeitplan-Abruf)', 'RSS feed (scheduled polling)')}
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {t(
                    'Pollt automatisch im Hintergrund – funktioniert nur, wenn der RSS-Connector in eurer Power-Automate-Umgebung nicht per DLP gesperrt ist.',
                    'Polls automatically in the background — only works if the RSS connector is not blocked by DLP in your tenant.',
                  )}
                </p>
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {syncMode === 'rss' ? (
                <label className="space-y-1">
                  <span className="font-medium text-foreground block">
                    {t('Sync-Intervall', 'Sync interval')}
                  </span>
                  <select
                    value={intervalHours}
                    onChange={e => setIntervalHours(Number(e.target.value) as IntervalHours)}
                    className="min-h-8 w-full rounded-lg border bg-background px-2.5 text-xs"
                  >
                    <option value={1}>{t('Jede Stunde', 'Every hour')}</option>
                    <option value={3}>{t('Alle 3 Stunden', 'Every 3 hours')}</option>
                    <option value={6}>{t('Alle 6 Stunden (Empfohlen)', 'Every 6 hours (recommended)')}</option>
                    <option value={12}>{t('Alle 12 Stunden', 'Every 12 hours')}</option>
                    <option value={24}>{t('Einmal täglich (alle 24 Std.)', 'Once daily (every 24h)')}</option>
                  </select>
                </label>
              ) : (
                <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5">
                  <span>{t('Sync-E-Mail nach Abgleich automatisch löschen', 'Auto-delete sync email after processing')}</span>
                  <Switch checked={deleteEmailAfterSync} onCheckedChange={setDeleteEmailAfterSync} />
                </label>
              )}

              <label className="space-y-1">
                <span className="font-medium text-foreground block">
                  {t('Zeitraum für Synchronisation', 'Sync date window')}
                </span>
                <select
                  value={dateWindow}
                  onChange={e => setDateWindow(e.target.value as DateWindowPreset)}
                  className="min-h-8 w-full rounded-lg border bg-background px-2.5 text-xs"
                >
                  <option value="default">{t('60 Tage Rückblick + 2 Jahre Zukunft (Empfohlen)', '60 days back + 2 years ahead (recommended)')}</option>
                  <option value="future">{t('Nur ab heute + 2 Jahre Zukunft', 'From today + 2 years ahead only')}</option>
                  <option value="all">{t('Alle Jahre (komplette Historie)', 'All years (complete history)')}</option>
                </select>
              </label>

              <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5">
                <span>{t('Fehlende Kategorien in Outlook automatisch anlegen', 'Auto-create missing categories in Outlook')}</span>
                <Switch checked={ensureCategories} onCheckedChange={setEnsureCategories} />
              </label>

              <label className="space-y-1">
                <span className="font-medium text-foreground block">
                  {t('Farbe für neu angelegte Kategorien', 'Color for auto-created categories')}
                </span>
                <select
                  value={categoryColor}
                  disabled={!ensureCategories}
                  onChange={e => setCategoryColor(e.target.value)}
                  className="min-h-8 w-full rounded-lg border bg-background px-2.5 text-xs disabled:opacity-50"
                >
                  {OUTLOOK_CATEGORY_COLOR_PRESETS.map(preset => (
                    <option key={preset.id} value={preset.id}>
                      {language === 'en' ? preset.enLabel : preset.deLabel} ({preset.id})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5">
                <span>{t('Outlook-Erinnerung aktivieren', 'Enable Outlook reminder')}</span>
                <Switch checked={reminder} onCheckedChange={setReminder} />
              </label>

              <label className="flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5">
                <span>📝 {t('Eigene Notizen mitsynchronisieren', 'Include personal notes in sync')}</span>
                <Switch checked={syncNotes} onCheckedChange={setSyncNotes} />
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
                  className="min-h-8 w-full rounded-lg border bg-background px-2.5 text-xs"
                />
              </label>
            </div>

            {syncMode === 'rss' && (isLocalhost || showServerUrlField) && (
              <div className="space-y-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5">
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
                  className="min-h-8 w-full rounded-lg border bg-background px-2.5 font-mono text-[11px]"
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

            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                onClick={handleDownloadPackage}
                disabled={syncMode === 'rss' && !feedRssUrl}
                className="flex-1 sm:flex-none"
              >
                {downloaded ? <Check className="h-4 w-4 mr-1.5" /> : <Download className="h-4 w-4 mr-1.5" />}
                {downloaded
                  ? t('Paket heruntergeladen!', 'Package downloaded!')
                  : syncMode === 'outlook_email'
                    ? t('Power-Automate-Paket (.zip, nur Outlook) herunterladen', 'Download Power Automate package (.zip, Outlook only)')
                    : t('Power-Automate-Paket (.zip) herunterladen', 'Download Power Automate package (.zip)')}
              </Button>
              {syncMode === 'rss' ? (
                <Button type="button" variant="outline" onClick={() => void copyRssUrl()} disabled={!feedRssUrl}>
                  {copiedRss ? <Check className="h-4 w-4 mr-1.5 text-emerald-600" /> : <Copy className="h-4 w-4 mr-1.5" />}
                  {copiedRss ? t('Sync-URL kopiert!', 'Sync URL copied!') : t('Sync-URL kopieren', 'Copy sync URL')}
                </Button>
              ) : (
                syncJsonUrl && (
                  <Button asChild variant="outline">
                    <a href={syncJsonUrl} download="urlaubsplaner-sync.json">
                      <Download className="h-4 w-4 mr-1.5" />
                      {t('Sync-Datei (.json) herunterladen', 'Download sync file (.json)')}
                    </a>
                  </Button>
                )
              )}
            </div>

            {syncMode === 'outlook_email' ? (
              <div className="space-y-2 rounded-md border bg-card/60 p-2.5">
                <div className="flex items-center gap-1.5 font-medium text-foreground">
                  <Mail className="h-3.5 w-3.5 text-primary" />
                  <span>{t('Sync auslösen (Urlaubsstand an Arbeits-Outlook senden)', 'Trigger sync (send vacation plan to work Outlook)')}</span>
                </div>
                {smtpReady ? (
                  <div className="space-y-3">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        value={workEmail}
                        onChange={e => setWorkEmail(e.target.value)}
                        placeholder={t('dein.name@firma.de', 'your.name@company.com')}
                        className="min-h-8 flex-1 rounded-lg border bg-background px-2.5 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={sendingEmail || !workEmail.trim()}
                        onClick={() => void handleSendSyncEmail()}
                        className="h-8 text-xs shrink-0"
                      >
                        <Send className="h-3.5 w-3.5 mr-1.5" />
                        {sendingEmail ? t('Wird gesendet…', 'Sending…') : t('Jetzt an Outlook senden', 'Send to Outlook now')}
                      </Button>
                    </div>

                    <div className="space-y-2 border-t pt-2.5">
                      <div className="font-medium text-foreground">
                        {t('Automatischer Versand (Zeitplan & Änderungs-Erkennung)', 'Automatic sending (schedule & change detection)')}
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <label className="space-y-1 sm:col-span-2">
                          <span className="text-[11px] font-medium text-muted-foreground block">
                            {t('Wann soll automatisch synchronisiert werden?', 'When should sync emails be sent automatically?')}
                          </span>
                          <select
                            value={scheduleMode}
                            onChange={e => setScheduleMode(e.target.value as OutlookSyncTriggerMode)}
                            className="min-h-8 w-full rounded-lg border bg-background px-2.5 text-xs"
                          >
                            <option value="manual">{t('Nur manuell (per Klick)', 'Manual only (by click)')}</option>
                            <option value="on_change">{t('Nach jeder Änderung (mit Sammel-Verzögerung)', 'After every change (with batching delay)')}</option>
                            <option value="periodic">{t('Regelmäßig in festen Zeitabständen', 'Periodically at fixed intervals')}</option>
                            <option value="both">{t('Beides: Nach Änderungen (verzögert) + Regelmäßig', 'Both: After changes (delayed) + Periodic')}</option>
                          </select>
                        </label>

                        {(scheduleMode === 'on_change' || scheduleMode === 'both') && (
                          <label className="space-y-1">
                            <span className="text-[11px] font-medium text-muted-foreground block">
                              {t('Wartezeit nach letzter Änderung', 'Delay after last change')}
                            </span>
                            <select
                              value={debounceMinutes}
                              onChange={e => setDebounceMinutes(Number(e.target.value))}
                              className="min-h-8 w-full rounded-lg border bg-background px-2.5 text-xs"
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
                            <span className="text-[11px] font-medium text-muted-foreground block">
                              {t('Regelmäßiger Rhythmus', 'Periodic interval')}
                            </span>
                            <select
                              value={emailIntervalHours}
                              onChange={e => setEmailIntervalHours(Number(e.target.value))}
                              className="min-h-8 w-full rounded-lg border bg-background px-2.5 text-xs"
                            >
                              <option value={6}>{t('Alle 6 Stunden', 'Every 6 hours')}</option>
                              <option value={12}>{t('Alle 12 Stunden', 'Every 12 hours')}</option>
                              <option value={24}>{t('Täglich (alle 24 Std.)', 'Daily (every 24h)')}</option>
                              <option value={168}>{t('Wöchentlich (alle 7 Tage)', 'Weekly (every 7 days)')}</option>
                            </select>
                          </label>
                        )}

                        {(scheduleMode === 'periodic' || scheduleMode === 'both') && (
                          <label className="flex min-h-8 cursor-pointer items-center justify-between gap-2 rounded-lg border bg-background px-2.5 py-1 sm:col-span-2">
                            <span className="text-[11px]">{t('Im Rhythmus nur senden, wenn sich seit dem letzten Sync etwas geändert hat', 'Only send on periodic ticks if something changed since last sync')}</span>
                            <Switch checked={onlyIfChangedOnPeriodic} onCheckedChange={setOnlyIfChangedOnPeriodic} />
                          </label>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={savingSchedule || (scheduleMode !== 'manual' && !workEmail.trim())}
                          onClick={() => void handleSaveSchedule()}
                          className="h-8 text-xs"
                        >
                          {savingSchedule ? t('Speichert…', 'Saving…') : t('Auto-Sync-Zeitplan speichern', 'Save auto-sync schedule')}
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
                        <p className="text-[11px] text-destructive">
                          {t('Letzter Versandfehler:', 'Last send error:')} {savedSchedule.lastError}
                        </p>
                      )}
                      {scheduleSuccess && (
                        <p role="status" className="rounded border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                          {scheduleSuccess}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground">
                    {t(
                      'Klicke auf „Sync-Datei (.json) herunterladen“ und sende sie kurz als E-Mail mit Betreff „[Urlaubsplaner-Sync]“ an deine Arbeits-E-Mail-Adresse (wenn auf dem Server SMTP aktiviert ist, erscheint hier zusätzlich ein 1-Klick-Versand-Button).',
                      'Click "Download sync file (.json)" and email it to your work address with subject "[Urlaubsplaner-Sync]" (if SMTP is enabled on the server, a 1-click send button appears here).',
                    )}
                  </p>
                )}
                {emailSuccess && (
                  <p role="status" className="rounded border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                    {emailSuccess}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-1">
                <span className="text-[11px] text-muted-foreground block">
                  {t('Verwendeter Sync-Feed (Änderungen an Kategorien oder Urlaubstagen wirken automatisch ohne Neu-Import):', 'Sync feed used (changes to categories or vacation days take effect automatically without re-importing):')}
                </span>
                <input
                  readOnly
                  aria-label={t('Outlook Sync Feed URL', 'Outlook sync feed URL')}
                  value={feedRssUrl}
                  className="min-h-8 w-full rounded-md border bg-muted px-2.5 font-mono text-[11px]"
                />
              </div>
            )}
          </div>

          {/* Short 4-Step Import Guide */}
          <div className="rounded-lg border bg-background/80 p-3 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                {t('Einmalige Einrichtung (ca. 1 Minute für dich & Kollegen)', 'One-time setup (~1 minute for you & colleagues)')}
              </span>
              <a
                href="https://make.powerautomate.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                make.powerautomate.com <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <ol className="list-decimal pl-4 space-y-1 text-[11px] text-muted-foreground">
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
                      'Öffne den Flow unter „Meine Flows“, klicke auf „Aktivieren“ und löse einmal „Jetzt an Outlook senden“ (oder sende dir die .json-Datei per Mail mit Betreff [Urlaubsplaner-Sync]).',
                      'Open the flow under "My flows", click "Turn on", and click "Send to Outlook now" (or email the .json file to yourself with subject [Urlaubsplaner-Sync]).',
                    )
                  : t(
                      'Öffne den importierten Flow unter „Meine Flows“ und klicke auf „Aktivieren“ (und einmal auf „Ausführen“ für den sofortigen Abgleich).',
                      'Open the imported flow under "My flows" and click "Turn on" (and "Run" once for immediate sync).',
                    )}
              </li>
            </ol>
            <p className="text-[11px] text-muted-foreground pt-1">
              {t(
                'Jede Person mit eigenem Urlaubsplaner-Konto lädt einfach ihr eigenes Paket herunter – der Flow synchronisiert nur deine eigenen Urlaubstage und löscht stornierte Tage automatisch wieder sauber aus deinem Outlook-Hauptkalender.',
                'Each colleague with a Vacation Planner account simply downloads their own package — the flow only manages your synced vacation events and cleanly removes canceled days from your primary Outlook calendar.',
              )}
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
