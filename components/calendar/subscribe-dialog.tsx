'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { useLanguage } from '@/components/i18n/language-provider'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { CalendarDays, Copy, Check, ExternalLink, RefreshCw, ShieldCheck, Download, LogIn } from 'lucide-react'
import { useProfile, useUpdatePreferences } from '@/hooks/use-profile'
import { CalendarFeedsList } from '@/components/calendar/calendar-feeds-list'
import { CalendarFeedOptions } from '@/components/calendar/calendar-feed-options'
import { OutlookSyncCard } from '@/components/calendar/outlook-sync-card'
import { CategoryTagsInput } from '@/components/calendar/category-tags-input'
import { createCalendar, sharedOverlayEvents } from '@/lib/calendar'
import { downloadFile } from '@/lib/export'
import type { CalendarBusyStatus, SharedPlanOverlay, UserPreferences, UserProfile, VacationEntry } from '@/types'

interface SubscribeDialogProps {
  open: boolean
  onClose: () => void
  isLoggedIn: boolean
  entries: VacationEntry[]
  sharedOverlays?: SharedPlanOverlay[]
  year: number
  locationReady: boolean
  regionLabel?: string
}

export function SubscribeDialog({
  open,
  onClose,
  isLoggedIn,
  entries,
  sharedOverlays: propOverlays,
  year,
  locationReady,
  regionLabel,
}: SubscribeDialogProps) {
  const { t } = useLanguage()
  const resolvedRegionLabel = regionLabel ?? t('meiner Region', 'my region')
  const profile = useProfile(isLoggedIn)
  const updatePrefs = useUpdatePreferences()
  const queryClient = useQueryClient()
  const [origin, setOrigin] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Guest filter states for ICS export
  const [guestVacations, setGuestVacations] = useState(true)
  const [guestGleittage, setGuestGleittage] = useState(true)
  const [guestSpecial, setGuestSpecial] = useState(true)
  const [guestNotes, setGuestNotes] = useState(false)
  const [guestNoteTitles, setGuestNoteTitles] = useState(true)
  const [guestSharedOverlays, setGuestSharedOverlays] = useState(false)
  const [guestCategories, setGuestCategories] = useState<string[]>([])
  const [guestBusyStatus, setGuestBusyStatus] = useState<CalendarBusyStatus | ''>('oof')

  useEffect(() => {
    setOrigin(window.location.origin)
  }, [])

  const prefs = (profile.data?.preferences ?? {}) as UserPreferences
  const token = profile.data?.calendarToken ?? ''
  const customFeeds = profile.data?.calendarFeeds ?? []
  const sharedOverlays = propOverlays ?? prefs.sharedOverlays ?? []

  const calendarUrl = token && origin ? `${origin}/api/calendar/${token}/feed.ics` : ''
  const webcalUrl = calendarUrl ? calendarUrl.replace(/^https?:/, 'webcal:') : ''
  const googleCalendarUrl = webcalUrl
    ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcalUrl)}`
    : ''
  const outlookWebUrl = calendarUrl
    ? `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(calendarUrl)}&name=${encodeURIComponent(t('Urlaubsplaner', 'Vacation Planner'))}`
    : ''

  async function copyUrl() {
    if (!calendarUrl) return
    try {
      await navigator.clipboard.writeText(calendarUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError(t('Kopieren nicht möglich. Bitte markiere den Link manuell.', 'Could not copy. Please select the link manually.'))
    }
  }

  async function rotateToken() {
    if (!confirm(t(
      'Der bisherige Kalender-Link wird ungültig. Du musst das Abo auf deinen Geräten anschließend neu einrichten. Fortfahren?',
      'Your existing calendar link will become invalid. You will need to re-subscribe on your devices. Continue?',
    ))) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/calendar/token', { method: 'POST' })
      if (!response.ok) throw new Error(t('Kalender-Link konnte nicht erneuert werden.', 'Calendar link could not be renewed.'))
      const data = await response.json()
      queryClient.setQueryData<UserProfile>(['profile'], previous =>
        previous ? { ...previous, calendarToken: data.calendarToken } : previous,
      )
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Verbindung fehlgeschlagen.', 'Connection failed.'))
    } finally {
      setBusy(false)
    }
  }

  function handleGuestDownloadICS() {
    const filtered = entries
      .filter(e => {
        if (e.type === 'vacation') return guestVacations
        if (e.type === 'gleittag') return guestGleittage
        if (e.type === 'special') return guestSpecial
        if (e.type === 'note') return guestNotes
        return true
      })
      .map(e => ({
        ...e,
        title: e.type === 'note' && !guestNoteTitles ? null : e.title,
      }))
    const overlayCalEntries = guestSharedOverlays
      ? sharedOverlays
          .filter(o => o.enabled !== false)
          .flatMap(o => sharedOverlayEvents('guest', o))
      : []
    downloadFile(
      createCalendar([...filtered, ...overlayCalEntries], {
        categories: guestCategories,
        busyStatus: guestBusyStatus || null,
      }),
      `urlaubsplaner-${year}.ics`,
      'text/calendar',
    )
  }

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogTitle className="flex items-center gap-2 text-xl font-bold">
          <CalendarDays className="h-5 w-5 text-primary" /> {t('Kalender abonnieren & verbinden', 'Subscribe & connect calendar')}
        </DialogTitle>
        <p className="text-sm text-muted-foreground mb-3">
          {t(
            'Binde deine Urlaubsplanung direkt in Google Kalender, Apple Kalender oder Outlook ein – als Gesamt-Feed oder aufgeteilt in mehrere Kalender mit eigenen Einstellungen.',
            'Connect your vacation plan directly to Google Calendar, Apple Calendar, or Outlook – as one combined feed or split into multiple calendars with custom filters.',
          )}
        </p>

        {isLoggedIn ? (
          <div className="space-y-4 text-sm">
            {error && (
              <p role="alert" className="rounded-lg border border-destructive/30 p-2.5 text-xs text-destructive">
                {error}
              </p>
            )}

            <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                {t('1. Haupt-Kalender-Abo konfigurieren', '1. Configure main calendar feed')}
              </span>
              <CalendarFeedOptions
                prefs={prefs}
                sharedOverlays={sharedOverlays}
                locationReady={locationReady}
                regionLabel={resolvedRegionLabel}
                onUpdate={patch => updatePrefs.mutate(patch)}
                compact
              />
              {!locationReady && (
                <p className="text-[11px] text-muted-foreground">
                  {t(
                    'Wähle zuerst dein Bundesland / deine Region, um Feiertage, Schulferien und Brückentage im Abo einzuschließen.',
                    'Select your state/region first to include public holidays, school holidays, and bridge days in your feed.',
                  )}
                </p>
              )}
            </div>

            {/* Direct Subscription Buttons */}
            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                {t('2. Haupt-Feed direkt mit deinem Kalender verbinden', '2. Connect main feed directly to your calendar')}
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {googleCalendarUrl && (
                  <Button asChild className="w-full justify-start bg-blue-600 hover:bg-blue-700 text-white">
                    <a href={googleCalendarUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-4 w-4" /> {t('In Google Kalender abonnieren', 'Subscribe in Google Calendar')}
                    </a>
                  </Button>
                )}
                {webcalUrl && (
                  <Button asChild variant="secondary" className="w-full justify-start">
                    <a href={webcalUrl}>
                      <ExternalLink className="h-4 w-4" /> {t('In Apple Kalender öffnen', 'Open in Apple Calendar')}
                    </a>
                  </Button>
                )}
                {outlookWebUrl && (
                  <Button asChild variant="outline" className="w-full justify-start">
                    <a href={outlookWebUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="h-4 w-4" /> {t('In Outlook.com abonnieren', 'Subscribe in Outlook.com')}
                    </a>
                  </Button>
                )}
                <Button variant="outline" onClick={copyUrl} className="w-full justify-start">
                  {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                  {copied ? t('Abo-Link kopiert!', 'Feed link copied!') : t('Abo-Link kopieren', 'Copy feed link')}
                </Button>
              </div>
            </div>

            {/* Link Input */}
            <div>
              <label htmlFor="sub-dialog-link" className="block text-xs font-medium text-muted-foreground mb-1">
                {t('Dein persönlicher Haupt-Feed (iCal / Webcal)', 'Your personal main feed (iCal / Webcal)')}
              </label>
              <input
                id="sub-dialog-link"
                readOnly
                value={calendarUrl}
                className="min-h-10 w-full rounded-lg border bg-muted px-3 font-mono text-xs"
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
                {t('Privater Link – bitte nur in deinen eigenen Kalender-Apps eintragen.', 'Private link – only add it to your own calendar apps.')}
              </span>
              <Button variant="ghost" size="sm" disabled={busy} onClick={rotateToken}>
                <RefreshCw className="h-3.5 w-3.5" /> {t('Link erneuern', 'Renew link')}
              </Button>
            </div>

            {/* Outlook Primary Calendar Sync (Power Automate Standard) */}
            <OutlookSyncCard
              calendarToken={token}
              prefs={prefs}
              feeds={customFeeds}
              origin={origin}
              onUpdateMainPrefs={patch => updatePrefs.mutate(patch)}
            />

            {/* Multiple Calendar Feeds Section */}
            <CalendarFeedsList
              feeds={customFeeds}
              sharedOverlays={sharedOverlays}
              origin={origin}
              locationReady={locationReady}
              regionLabel={resolvedRegionLabel}
            />
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2">
              <p className="font-medium text-foreground">
                💡 {t('Live-Synchronisierung mit Google Kalender, Apple & Outlook', 'Live sync with Google Calendar, Apple & Outlook')}
              </p>
              <p className="text-xs text-muted-foreground">
                {t(
                  'Für automatische Kalender-Abos (auch mehrere getrennte Kalender für Urlaub, Ferien oder Team-Übersicht) benötigst du ein kostenloses Konto.',
                  'To use automatic calendar subscriptions (including multiple separate feeds for vacation, school holidays, or team overview), you need a free account.',
                )}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" asChild>
                  <Link href="/register">{t('Kostenloses Konto erstellen', 'Create free account')}</Link>
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <Link href="/login">
                    <LogIn className="h-3.5 w-3.5" /> {t('Anmelden', 'Sign in')}
                  </Link>
                </Button>
              </div>
            </div>

            <div className="space-y-2 rounded-xl border bg-muted/20 p-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground block">
                {t('Oder: Aktuellen Stand als .ics-Kalenderdatei herunterladen', 'Or: Download current plan as .ics calendar file')}
              </span>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5">
                  <span>🌴 {t('Urlaubstage', 'Vacation days')}</span>
                  <Switch checked={guestVacations} onCheckedChange={setGuestVacations} />
                </label>
                <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5">
                  <span>⏰ {t('Gleittage', 'Flex days')}</span>
                  <Switch checked={guestGleittage} onCheckedChange={setGuestGleittage} />
                </label>
                <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5">
                  <span>✨ {t('Sonderurlaub', 'Special leave')}</span>
                  <Switch checked={guestSpecial} onCheckedChange={setGuestSpecial} />
                </label>
                <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5">
                  <span>📝 {t('Notizen', 'Notes')}</span>
                  <Switch checked={guestNotes} onCheckedChange={setGuestNotes} />
                </label>
                <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 col-span-2">
                  <span>🔒 {t('Notiz-Texte', 'Note texts')}</span>
                  <Switch checked={guestNoteTitles} disabled={!guestNotes} onCheckedChange={setGuestNoteTitles} />
                </label>
                {sharedOverlays.length > 0 && (
                  <label className="flex min-h-10 cursor-pointer items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 col-span-2">
                    <span>🤝 {t('Geteilte Pläne', 'Shared plans')} ({sharedOverlays.filter(o => o.enabled !== false).length})</span>
                    <Switch checked={guestSharedOverlays} onCheckedChange={setGuestSharedOverlays} />
                  </label>
                )}
              </div>
              <div className="space-y-2 pt-1 text-xs">
                <div>
                  <span className="font-medium text-foreground block mb-1">
                    {t('Kategorien im .ics-Export (optional)', 'Categories in .ics export (optional)')}
                  </span>
                  <CategoryTagsInput value={guestCategories} onChange={setGuestCategories} compact />
                </div>
                <label className="block space-y-1">
                  <span className="font-medium text-foreground block">
                    {t('Status in Outlook', 'Outlook availability')}
                  </span>
                  <select
                    value={guestBusyStatus}
                    onChange={e => setGuestBusyStatus((e.target.value as CalendarBusyStatus) || '')}
                    className="min-h-8 w-full rounded-lg border bg-background px-2.5 text-xs"
                  >
                    <option value="">{t('Standard', 'Default')}</option>
                    <option value="oof">{t('Abwesend (Out of Office)', 'Out of Office')}</option>
                    <option value="busy">{t('Beschäftigt', 'Busy')}</option>
                    <option value="free">{t('Frei', 'Free')}</option>
                  </select>
                </label>
              </div>
              <Button variant="secondary" onClick={handleGuestDownloadICS} className="w-full mt-2">
                <Download className="h-4 w-4" /> {t(`ICS-Kalenderdatei für ${year} herunterladen`, `Download ICS calendar file for ${year}`)}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
