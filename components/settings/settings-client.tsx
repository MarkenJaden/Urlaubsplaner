'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { Header } from '@/components/layout/header'
import { LanguageFlag } from '@/components/layout/language-toggle'
import { AccountPanel } from '@/components/account/account-panel'
import { CalendarFeedsList } from '@/components/calendar/calendar-feeds-list'
import { CalendarFeedOptions } from '@/components/calendar/calendar-feed-options'
import { OutlookSyncCard } from '@/components/calendar/outlook-sync-card'
import { Button } from '@/components/ui/button'
import { LocationFields } from '@/components/calendar/location-fields'
import { useCountries } from '@/hooks/use-holidays'
import { useHomeRegion } from '@/hooks/use-home-region'
import { useProfile, useUpdatePreferences } from '@/hooks/use-profile'
import { countryChangePatch } from '@/lib/preferences'
import { DEFAULT_WORK_DAYS } from '@/lib/vacation-accounting'
import {
  CalendarDays,
  Copy,
  Check,
  RefreshCw,
  MapPin,
  ExternalLink,
  ShieldCheck,
  Briefcase,
  Globe,
  SlidersHorizontal,
  UserCog,
  Layers,
} from 'lucide-react'
import { useLanguage } from '@/components/i18n/language-provider'
import { WEEKDAY_FULL, WEEKDAY_SHORT } from '@/lib/i18n'
import type { CalendarFeedSubscription, PasskeyInfo, UserPreferences, UserProfile } from '@/types'

const WORK_WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const

function sameDays(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false
  const sortedA = [...a].sort((x, y) => x - y)
  const sortedB = [...b].sort((x, y) => x - y)
  return sortedA.every((v, i) => v === sortedB[i])
}

interface SettingsClientProps {
  calendarToken: string
  initialFeeds?: CalendarFeedSubscription[]
  preferences: Record<string, unknown>
  username?: string | null
  email?: string | null
  hasLocalAccount: boolean
  totpEnabled?: boolean
  initialPasskeys?: PasskeyInfo[]
  googleLinked?: boolean
  githubLinked?: boolean
  googleOAuthEnabled?: boolean
  githubOAuthEnabled?: boolean
}

type SettingsTab = 'planning' | 'feeds' | 'outlook' | 'account'

const VALID_TABS = new Set<SettingsTab>(['planning', 'feeds', 'outlook', 'account'])

function readInitialTab(): SettingsTab {
  if (typeof window === 'undefined') return 'planning'
  const hash = window.location.hash.replace('#', '') as SettingsTab
  return VALID_TABS.has(hash) ? hash : 'planning'
}

export function SettingsClient({
  calendarToken,
  initialFeeds = [],
  preferences,
  username,
  email,
  hasLocalAccount,
  totpEnabled = false,
  initialPasskeys = [],
  googleLinked = false,
  githubLinked = false,
  googleOAuthEnabled = false,
  githubOAuthEnabled = false,
}: SettingsClientProps) {
  const profile = useProfile()
  const { language, setLanguage, t } = useLanguage()
  const prefs = (profile.data?.preferences ?? preferences) as UserPreferences
  const updatePrefs = useUpdatePreferences()
  const queryClient = useQueryClient()
  const [origin, setOrigin] = useState('')
  const [activeTab, setActiveTab] = useState<SettingsTab>('planning')
  const [token, setToken] = useState(calendarToken)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    setOrigin(window.location.origin)
    setActiveTab(readInitialTab())
  }, [])

  function selectTab(tab: SettingsTab) {
    setActiveTab(tab)
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${tab}`)
    }
  }
  const home = useHomeRegion(prefs)
  const { data: countries = [] } = useCountries()
  const workDays = prefs.workDays ?? DEFAULT_WORK_DAYS
  const regionLabel = home.country === 'DE'
    ? t('meines Bundeslands', 'of my state')
    : t('meiner Region', 'of my region')
  const calendarUrl = `${origin}/api/calendar/${profile.data?.calendarToken ?? token}/feed.ics`
  const subscriptionUrl = calendarUrl.replace(/^https?:/, 'webcal:')
  const googleCalendarUrl = origin ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(subscriptionUrl)}` : ''
  const outlookWebUrl = origin ? `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(calendarUrl)}&name=${encodeURIComponent(t('Urlaubsplaner', 'Vacation Planner'))}` : ''
  const feeds = profile.data?.calendarFeeds ?? initialFeeds

  async function copyUrl() {
    try { await navigator.clipboard.writeText(calendarUrl); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { setError(t('Kopieren nicht möglich. Markiere den Link und kopiere ihn manuell.', 'Could not copy. Select the link and copy it manually.')) }
  }
  async function rotateToken() {
    if (!confirm(t('Der bisherige Kalender-Link wird ungültig. Du musst das Abo auf deinen Geräten anschließend mit dem neuen Link einrichten. Fortfahren?', 'The current calendar link will become invalid. You will need to update the subscription on your devices with the new link. Continue?'))) return
    setBusy(true); setError('')
    try {
      const response = await fetch('/api/calendar/token', { method: 'POST' })
      if (!response.ok) throw new Error(t('Kalender-Link konnte nicht erneuert werden.', 'Could not renew calendar link.'))
      const data = await response.json()
      setToken(data.calendarToken)
      queryClient.setQueryData<UserProfile>(['profile'], previous => previous ? { ...previous, calendarToken: data.calendarToken } : previous)
      await queryClient.invalidateQueries({ queryKey: ['profile'] })
    } catch (error) { setError(error instanceof Error ? error.message : t('Verbindung fehlgeschlagen.', 'Connection failed.')) }
    finally { setBusy(false) }
  }

  function toggleWorkDay(day: number) {
    const exists = workDays.includes(day)
    if (exists && workDays.length <= 1) return
    const next = exists
      ? workDays.filter(d => d !== day)
      : [...workDays, day].sort((a, b) => a - b)
    updatePrefs.mutate({ workDays: next })
  }

  const navItems: Array<{
    id: SettingsTab
    label: string
    description: string
    icon: typeof SlidersHorizontal
  }> = [
    {
      id: 'planning',
      label: t('Planung & Region', 'Planning & Region'),
      description: t('Sprache, Bundesland, Arbeitswoche', 'Language, region, workweek'),
      icon: SlidersHorizontal,
    },
    {
      id: 'feeds',
      label: t('Kalender-Abos', 'Calendar Feeds'),
      description: t('Haupt-Feed & getrennte Abos', 'Main feed & separate feeds'),
      icon: Layers,
    },
    {
      id: 'outlook',
      label: t('Arbeits-Outlook Sync', 'Work Outlook Sync'),
      description: t('Hauptkalender, Kategorien & Zeitplan', 'Primary calendar, categories & schedule'),
      icon: Briefcase,
    },
    {
      id: 'account',
      label: t('Konto & Sicherheit', 'Account & Security'),
      description: t('Passwort, 2FA, Passkeys, Verknüpfungen', 'Password, 2FA, passkeys, links'),
      icon: UserCog,
    },
  ]

  return (
    <div className="min-h-screen bg-background">
      <Header isLoggedIn />
      <main className="container mx-auto max-w-5xl space-y-6 px-4 py-6 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-4">
          <div>
            <Link href="/" className="text-sm text-primary hover:underline">
              ← {t('Zurück zum Kalender', 'Back to calendar')}
            </Link>
            <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">
              {t('Einstellungen', 'Settings')}
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {t('Region, Arbeitszeit, Kalender-Abos, Outlook-Sync und Kontosicherheit.', 'Region, workweek, calendar feeds, Outlook sync, and account security.')}
            </p>
          </div>
          <p role="status" className="rounded-full border bg-muted/40 px-3 py-1 text-xs text-muted-foreground">
            {updatePrefs.isPending
              ? t('Einstellungen werden gespeichert…', 'Saving settings…')
              : t('Änderungen werden automatisch gespeichert', 'Changes are saved automatically')}
          </p>
        </div>

        {(error || profile.isError || updatePrefs.isError) && (
          <p role="alert" className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive">
            {error || t('Einstellungen konnten nicht geladen oder gespeichert werden. Prüfe deine Verbindung und Anmeldung.', 'Settings could not be loaded or saved. Check your connection and login.')}{' '}
            <Link className="underline" href="/login">{t('Anmelden', 'Sign in')}</Link>
          </p>
        )}

        {/* Mobile / Tablet Quick Tabs */}
        <nav
          aria-label={t('Einstellungsbereiche', 'Settings sections')}
          className="grid grid-cols-2 gap-2 lg:hidden"
        >
          {navItems.map(item => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                    : 'bg-card text-foreground hover:bg-muted/50'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            )
          })}
        </nav>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[240px_minmax(0,1fr)] lg:items-start">
          {/* Desktop Sticky Sidebar */}
          <aside className="hidden lg:block lg:sticky lg:top-6">
            <nav aria-label={t('Einstellungsbereiche', 'Settings sections')} className="space-y-1.5 rounded-xl border bg-card p-2">
              {navItems.map(item => {
                const Icon = item.icon
                const active = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                      active
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-foreground hover:bg-muted/60'
                    }`}
                  >
                    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${active ? 'text-primary-foreground' : 'text-muted-foreground'}`} />
                    <div className="min-w-0">
                      <div className="text-sm font-medium leading-tight">{item.label}</div>
                      <div className={`mt-0.5 text-[11px] leading-snug ${active ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                        {item.description}
                      </div>
                    </div>
                  </button>
                )
              })}
            </nav>
          </aside>

          {/* Active Tab Content */}
          <div className="min-w-0 space-y-5">
            {activeTab === 'planning' && (
              <div className="space-y-5">
                <section className="rounded-xl border bg-card p-5 sm:p-6">
                  <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
                    <MapPin className="h-5 w-5" /> {t('Meine Region', 'My Region')}
                  </h2>
                  <div className="space-y-3">
                    <LocationFields
                      countries={countries}
                      country={home.country}
                      onCountryChange={country => {
                        if (country !== home.country) updatePrefs.mutate(countryChangePatch(country))
                      }}
                      subdivisions={home.subdivisions}
                      subdivision={home.subdivision}
                      onSubdivisionChange={subdivision => updatePrefs.mutate({ subdivision, holidayGroup: null })}
                      groups={home.region.candidates}
                      holidayGroup={home.region.group}
                      onHolidayGroupChange={holidayGroup => updatePrefs.mutate({ holidayGroup })}
                    />
                  </div>
                  {home.isError && (
                    <Button variant="outline" className="mt-3" onClick={() => home.retry()}>
                      {t('Regionen erneut laden', 'Reload regions')}
                    </Button>
                  )}
                  <p className="mt-3 text-xs text-muted-foreground">
                    {t('Wird mit deinen Geräten synchronisiert und für Ferien und Feiertage im Abo verwendet.', 'Synced across your devices and used for holidays and school breaks in your calendar feed.')}
                  </p>
                </section>

                <section className="space-y-4 rounded-xl border bg-card p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-lg font-semibold">
                      <Briefcase className="h-5 w-5" /> {t(`Meine Arbeitswoche (${workDays.length}-Tage-Woche)`, `My Workweek (${workDays.length}-day week)`)}
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      { label: t('5-Tage (Mo–Fr)', '5-day (Mon–Fri)'), days: [1, 2, 3, 4, 5] },
                      { label: t('4-Tage (Mo–Do)', '4-day (Mon–Thu)'), days: [1, 2, 3, 4] },
                      { label: t('4-Tage (Di–Fr)', '4-day (Tue–Fri)'), days: [2, 3, 4, 5] },
                      { label: t('6-Tage (Mo–Sa)', '6-day (Mon–Sat)'), days: [1, 2, 3, 4, 5, 6] },
                    ] as const).map(preset => {
                      const active = sameDays(workDays, [...preset.days])
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => updatePrefs.mutate({ workDays: [...preset.days] })}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            active ? 'bg-primary text-primary-foreground' : 'border bg-muted/60 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {preset.label}
                        </button>
                      )
                    })}
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {t(
                      'Wähle deine regulären Arbeitstage aus. Nicht ausgewählte Wochentage (z.B. Freitag bis Sonntag bei einer 4-Tage-Woche) werden im Kalender als Wochenende dargestellt, kosten keinen Urlaubstag und werden bei der Brückentage- & Smart-Planung automatisch als freie Tage berücksichtigt.',
                      'Select your regular working days. Unselected weekdays (e.g. Friday–Sunday in a 4-day week) appear as off-days, cost 0 vacation days, and are automatically factored into bridge-day & smart planning.',
                    )}
                  </p>
                  <div className="grid grid-cols-7 gap-2">
                    {WORK_WEEK_ORDER.map(day => {
                      const active = workDays.includes(day)
                      const short = WEEKDAY_SHORT[language][day]
                      const full = WEEKDAY_FULL[language][day]
                      return (
                        <button
                          key={day}
                          type="button"
                          onClick={() => toggleWorkDay(day)}
                          aria-pressed={active}
                          title={`${full}: ${active ? t('Arbeitstag', 'Workday') : t('Frei (Wochenende)', 'Off-day (weekend)')}`}
                          className={`min-h-11 rounded-lg text-sm font-medium transition-colors ${
                            active
                              ? 'bg-primary text-primary-foreground shadow-xs'
                              : 'border border-dashed bg-muted/40 text-muted-foreground hover:bg-muted'
                          }`}
                        >
                          {short}
                        </button>
                      )
                    })}
                  </div>
                </section>

                <section className="space-y-3 rounded-xl border bg-card p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="flex items-center gap-2 text-lg font-semibold">
                      <Globe className="h-5 w-5" /> {t('Sprache / Language', 'Language / Sprache')}
                    </h2>
                    <div className="inline-flex items-center rounded-lg border bg-background p-0.5" role="group" aria-label={t('Sprache wählen', 'Choose language')}>
                      <button
                        type="button"
                        onClick={() => setLanguage('de')}
                        aria-pressed={language === 'de'}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${language === 'de' ? 'bg-primary text-primary-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'}`}
                      >
                        <LanguageFlag language="de" className="h-3 w-4.5" />
                        <span>Deutsch</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setLanguage('en')}
                        aria-pressed={language === 'en'}
                        className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${language === 'en' ? 'bg-primary text-primary-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'}`}
                      >
                        <LanguageFlag language="en" className="h-3 w-4.5" />
                        <span>English</span>
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t('Wird in deinem Konto gespeichert und automatisch auf allen Geräten nach dem Anmelden aktiviert.', 'Saved in your account and automatically applied across all devices when you sign in.')}
                  </p>
                </section>
              </div>
            )}

            {activeTab === 'feeds' && (
              <div className="space-y-5">
                <section className="space-y-5 rounded-xl border bg-card p-5 sm:p-6">
                  <div>
                    <h2 className="flex items-center gap-2 text-lg font-semibold">
                      <CalendarDays className="h-5 w-5" /> {t('Haupt-Kalender-Abo', 'Main Calendar Feed')}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {t(
                        'Wähle, was in deinem persönlichen Kalender-Feed erscheinen soll, und verbinde ihn direkt mit Google, Apple oder Outlook.',
                        'Choose what appears in your personal calendar feed and connect it directly to Google, Apple, or Outlook.',
                      )}
                    </p>
                  </div>

                  <CalendarFeedOptions
                    prefs={prefs}
                    sharedOverlays={prefs.sharedOverlays ?? []}
                    locationReady={home.locationReady}
                    regionLabel={regionLabel}
                    onUpdate={patch => updatePrefs.mutate(patch)}
                  />

                  {!home.locationReady && (
                    <p className="text-xs text-muted-foreground">
                      {t('Wähle zuerst deine Region, um Ferien, Feiertage und Brückentage einzuschließen.', 'Choose your region first to include holidays and bridge days.')}
                    </p>
                  )}
                  {home.region.ambiguous && prefs.feedIncludeSchoolHolidays && (
                    <p className="text-xs text-muted-foreground">
                      {t('Wähle deine Ferienregion, damit das Abo nur deine Schulferien enthält.', 'Choose your school holiday group so the feed only includes your school breaks.')}
                    </p>
                  )}

                  <div className="space-y-3 border-t pt-4">
                    <div className="flex flex-wrap gap-2">
                      {origin && (
                        <Button asChild className="bg-blue-600 hover:bg-blue-700 text-white">
                          <a href={googleCalendarUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="h-4 w-4" /> {t('Google Kalender', 'Google Calendar')}
                          </a>
                        </Button>
                      )}
                      {origin && (
                        <Button asChild variant="secondary">
                          <a href={subscriptionUrl}>
                            <ExternalLink className="h-4 w-4" /> {t('Apple Kalender', 'Apple Calendar')}
                          </a>
                        </Button>
                      )}
                      {origin && (
                        <Button asChild variant="outline">
                          <a href={outlookWebUrl} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="h-4 w-4" /> Outlook.com
                          </a>
                        </Button>
                      )}
                      <Button variant="outline" onClick={copyUrl}>
                        {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                        {copied ? t('Kopiert', 'Copied') : t('Link kopieren', 'Copy link')}
                      </Button>
                    </div>

                    <label className="block text-xs font-medium text-muted-foreground">
                      {t('Dein privater Haupt-Abo-Link', 'Your private main feed URL')}
                      <input
                        aria-label={t('Privater Kalender-Abo-Link', 'Private calendar feed URL')}
                        readOnly
                        value={calendarUrl}
                        className="mt-1 min-h-10 w-full rounded-lg border bg-muted px-3 font-mono text-xs text-foreground"
                      />
                    </label>

                    <details className="rounded-lg border bg-muted/30 px-3 py-2 text-xs">
                      <summary className="cursor-pointer font-medium text-foreground select-none">
                        {t('Anleitung für Google, Apple & Outlook', 'Instructions for Google, Apple & Outlook')}
                      </summary>
                      <div className="mt-2 space-y-1.5 border-t pt-2 text-muted-foreground">
                        <p><strong className="text-foreground">{t('Google Kalender:', 'Google Calendar:')}</strong> {t('Klicke auf „Google Kalender“ und bestätige im neuen Tab „Hinzufügen“.', 'Click "Google Calendar" and confirm "Add" in the new tab.')}</p>
                        <p><strong className="text-foreground">iPhone / Mac:</strong> {t('Klicke auf „Apple Kalender“ oder füge den Link unter Kalender → Kalenderabo hinzufügen ein.', 'Click "Apple Calendar" or paste the URL under Calendar → Add Calendar Subscription.')}</p>
                        <p><strong className="text-foreground">{t('Outlook im Web:', 'Outlook on the web:')}</strong> {t('Klicke auf „Outlook.com“ oder füge den Link unter „Aus dem Internet abonnieren“ ein.', 'Click "Outlook.com" or paste the URL under "Subscribe from web".')}</p>
                        <p>{t('Ferien und Feiertage umfassen das vorherige, aktuelle und nächste Jahr. Änderungen machst du hier im Urlaubsplaner – das Abo ist schreibgeschützt.', 'Holidays cover the previous, current, and next year. Make changes here in Vacation Planner – the feed is read-only.')}</p>
                      </div>
                    </details>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <p className="flex items-start gap-2 text-xs text-muted-foreground">
                        <ShieldCheck className="h-4 w-4 shrink-0" />
                        {t('Privater Link – nur in deinen eigenen Kalender-Apps eintragen.', 'Private link – only paste into your own calendar apps.')}
                      </p>
                      <Button variant="ghost" size="sm" disabled={busy} onClick={rotateToken}>
                        <RefreshCw className="h-3.5 w-3.5" /> {t('Link erneuern', 'Regenerate link')}
                      </Button>
                    </div>
                  </div>
                </section>

                <section className="rounded-xl border bg-card p-5 sm:p-6">
                  <CalendarFeedsList
                    embedded={false}
                    feeds={feeds}
                    sharedOverlays={prefs.sharedOverlays ?? []}
                    origin={origin}
                    locationReady={home.locationReady}
                    regionLabel={regionLabel}
                  />
                </section>
              </div>
            )}

            {activeTab === 'outlook' && (
              <OutlookSyncCard
                calendarToken={profile.data?.calendarToken ?? token}
                prefs={prefs}
                feeds={feeds}
                origin={origin}
                onUpdateMainPrefs={patch => updatePrefs.mutate(patch)}
                defaultExpanded
                standalone
              />
            )}

            {activeTab === 'account' && (
              <AccountPanel
                username={profile.data?.username ?? username}
                email={profile.data?.email ?? email}
                hasLocalAccount={profile.data?.hasLocalAccount ?? hasLocalAccount}
                totpEnabled={profile.data?.totpEnabled ?? totpEnabled}
                passkeys={profile.data?.passkeys ?? initialPasskeys}
                googleLinked={profile.data?.googleLinked ?? googleLinked}
                githubLinked={profile.data?.githubLinked ?? githubLinked}
                googleOAuthEnabled={profile.data?.googleOAuthEnabled ?? googleOAuthEnabled}
                githubOAuthEnabled={profile.data?.githubOAuthEnabled ?? githubOAuthEnabled}
              />
            )}
          </div>
        </div>
      </main>
    </div>
  )
}
