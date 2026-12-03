'use client'

import { useState, useCallback, useEffect, useMemo, useRef } from 'react'
import Link from 'next/link'
import { Header } from '@/components/layout/header'
import { Toolbar, type SharedPlanStatSummary } from '@/components/calendar/toolbar'
import { YearView, type CalendarInteractionMode } from '@/components/calendar/year-view'
import { CompanyCalendarView } from '@/components/calendar/company-calendar-view'
import { LinearYearView } from '@/components/calendar/linear-year-view'
import { QuarterView } from '@/components/calendar/quarter-view'
import { SettingsPanel } from '@/components/calendar/settings-panel'
import { SuggestionsPanel } from '@/components/calendar/suggestions-panel'
import { ClipboardExportDialog } from '@/components/calendar/clipboard-export-dialog'
import { VacationNamesDialog } from '@/components/calendar/vacation-names-dialog'
import { groupEntriesIntoBlocks } from '@/lib/export'
import { ShareDialog, GUEST_OWNED_SHARES_STORAGE_KEY, type StoredShareLink } from '@/components/calendar/share-dialog'
import { SubscribeDialog } from '@/components/calendar/subscribe-dialog'
import { ScorecardDialog } from '@/components/calendar/scorecard-dialog'
import { ApprovalSheetDialog } from '@/components/calendar/approval-sheet-dialog'
import { PrintSummaryHeader, PrintSummaryFooter } from '@/components/calendar/print-summary'
import { ComparisonTimeline } from '@/components/calendar/comparison-timeline'
import { computePlanScorecard } from '@/lib/vacation-scorecard'
import { useVacations, useToggleVacation } from '@/hooks/use-vacations'
import { useHolidays, useCompareHolidays, useCountries, useCountryHolidays } from '@/hooks/use-holidays'
import { useHomeRegion } from '@/hooks/use-home-region'
import { detectBridgeDays } from '@/lib/bridge-days'
import { loadConfig, saveConfig, configToEntries, defaultConfig, applyConfigPatch, mergeImportedEntries, toggleEntry, diffEntries } from '@/lib/config'
import { comparisonRegions, defaultComparisonSelection, localizedName } from '@/lib/holiday-regions'
import { getSubdivisionAliases } from '@/lib/subdivision-aliases'
import {
  christmasPartner,
  holidayDateSet,
  isOffDayKey,
  DEFAULT_WORK_DAYS,
  formatDays,
  formatWorkDaysLabel,
  isStandardFiveDayWeek,
  remainingWorkDays as countRemainingWorkDays,
  summarizeFlex,
  summarizeVacation,
  summarizeCarryover,
  vacationBudget,
  carryoverBudget,
} from '@/lib/vacation-accounting'
import { recalculateSuggestionBlock, type VacationSuggestionBlock } from '@/lib/vacation-suggester'
import { decodeSharePayload, type ImportData } from '@/lib/export'
import { updateAnalyticsContext } from '@/components/analytics/analytics-heartbeat'
import { SEO_REGIONS } from '@/lib/seo-regions'
import {
  X,
  CheckCircle2,
  Share2,
  CalendarPlus,
  Sparkles,
  Users,
  Eye,
  Edit3,
  Keyboard,
  HelpCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  StickyNote,
  Trophy,
  MapPin,
  BarChart3,
  CalendarDays,
  CalendarRange,
  Rows3,
  Table2,
  Undo2,
  ArrowLeftRight,
} from 'lucide-react'
import { useProfile, useUpdatePreferences } from '@/hooks/use-profile'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { parsePreferences, parseEntry, countryChangePatch, mergeSharedOverlays, isValidCalendarView, isValidCalendarYear } from '@/lib/preferences'
import { useLanguage } from '@/components/i18n/language-provider'
import { SHORT_MONTH_NAMES } from '@/lib/i18n'
import { parseISO, format, eachDayOfInterval, differenceInCalendarDays } from 'date-fns'
import type { AppLanguage, CalendarViewMode, EntryType, Holiday, LocalConfig, PartnerPlanningMode, PreferencesPatch, SharedPlanOverlay, UserPreferences } from '@/types'
import type { DayInfo, SharedDayItem } from '@/components/calendar/day-cell'

interface CalendarClientProps {
  userId?: string
  preferences: Record<string, unknown>
  isLoggedIn: boolean
  initialTodayKey?: string
  initialYear?: number
  initialCountry?: string
  initialSubdivision?: string
}

const SHARED_OVERLAYS_STORAGE_KEY = 'urlaubsplaner_shared_overlays_v1'
const GUEST_IMPORT_DISMISSED_KEY = 'urlaubsplaner_guest_import_dismissed_v1'
const OVERLAY_COLORS = ['#0d9488', '#db2777', '#7c3aed', '#ea580c', '#0284c7']

function getDateKey(date: Date): string {
  return format(date, 'yyyy-MM-dd')
}

function getHolidayForDate(holidays: Holiday[], date: Date): Holiday | undefined {
  return holidays.find(h => {
    const start = parseISO(h.startDate)
    const end = parseISO(h.endDate)
    return date >= start && date <= end
  })
}

function getHolidayName(h: Holiday, lang: AppLanguage = 'de'): string {
  return localizedName(h.name, '', lang)
}

function shiftIsoDate(dateStr: string, deltaDays: number, year: number): string {
  const d = parseISO(dateStr)
  const shifted = new Date(d.getTime() + deltaDays * 86400000)
  const minD = new Date(year, 0, 1)
  const maxD = new Date(year, 11, 31)
  const clamped = shifted < minD ? minD : shifted > maxD ? maxD : shifted
  return format(clamped, 'yyyy-MM-dd')
}

type ConfigPatch = PreferencesPatch & { entries?: LocalConfig['entries'] }

type PlannedEntry = { date: string; type: string; title?: string | null }
/** State before an undoable change: one year of a synchronized plan, or the whole guest plan. */
type UndoSnapshot = { scope: number | 'all'; entries: PlannedEntry[] }
const UNDO_LIMIT = 20

const plannedEntry = ({ date, type, title }: PlannedEntry): PlannedEntry => ({ date: date.slice(0, 10), type, ...(title ? { title } : {}) })

function hasVisibleDayInfo(day: DayInfo | null): boolean {
  return Boolean(
    day?.publicHoliday ||
    day?.schoolHoliday ||
    day?.isBridgeDay ||
    day?.entry ||
    day?.comparisonStates?.length ||
    day?.sharedItems?.length ||
    day?.suggestionPreview
  )
}

function DayInfoDetails({ day }: { day: DayInfo }) {
  const { language, dateLocale, t } = useLanguage()
  const viewerHasVacationOrFlex = day.entry?.type === 'vacation' || day.entry?.type === 'gleittag' || day.entry?.type === 'special'
  const partnerHasFree = Boolean(
    day.sharedItems?.some(s => s.type === 'vacation' || s.type === 'gleittag' || s.type === 'special' || s.type === 'off_day'),
  )

  return (
    <>
      <p className="font-semibold">{format(day.date, language === 'en' ? 'yyyy-MM-dd (EEEE)' : 'dd.MM.yyyy (EEEE)', { locale: dateLocale })}</p>
      {day.suggestionPreview && (
        <div className="my-1 rounded-md border border-teal-500/40 bg-teal-500/10 p-1.5 text-xs text-teal-700 dark:text-teal-300">
          <p className="font-semibold">✨ {t('Vorschlag:', 'Suggestion:')} {day.suggestionPreview.label}</p>
          <p>
            {formatDays(day.suggestionPreview.cost, language)} {t('UT', 'd')} → <strong>{day.suggestionPreview.freeDaysGained} {t('Tage frei', 'days off')}</strong> ({day.suggestionPreview.efficiency.toFixed(1)}x {t('Effizienz', 'efficiency')})
          </p>
          <p className="text-[10px] opacity-85">{t('Ziehe ◀ / ▶ an den Enden oder verschiebe den Block direkt im Kalender.', 'Drag ◀ / ▶ on ends to resize or drag the block to move it.')}</p>
        </div>
      )}
      {day.publicHoliday && (
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
            <span>🎉 {day.publicHoliday}</span>
            {day.isPublicHolidayRegional && (
              <span className="text-[10px] rounded bg-emerald-500/15 px-1 py-0.5 text-emerald-700 dark:text-emerald-300 font-semibold">
                {t('Bundesland-Feiertag', 'Regional Holiday')}
              </span>
            )}
          </div>
          {day.entry?.type === 'vacation' && (
            <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              {t('✓ 0 Urlaubstage abgezogen', '✓ 0 vacation days deducted')}
            </p>
          )}
          {day.entry?.type === 'gleittag' && (
            <p className="text-[11px] text-muted-foreground">
              {t('Hinweis: Gleittag fällt auf einen gesetzlichen Feiertag.', 'Note: Flex day falls on a public holiday.')}
            </p>
          )}
        </div>
      )}
      {day.schoolHoliday && (
        <p className="text-sky-600 dark:text-sky-400 font-medium">
          🏫 {t('Eigene Schulferien:', 'School holidays:')} {day.schoolHoliday}
          {day.entry?.type === 'vacation' && <span className="ml-1 text-[11px] text-sky-500 dark:text-sky-300">{t('(im Urlaubszeitraum)', '(during vacation)')}</span>}
        </p>
      )}
      {day.isBridgeDay && day.bridgeDayInfo && (
        <div className="text-orange-500">
          <p>🌉 {t('Brückentag', 'Bridge day')}</p>
          <p className="text-xs">{t('Verbindet', 'Connects')} {day.bridgeDayInfo.connectsBeforeName} {t('mit', 'with')} {day.bridgeDayInfo.connectsAfterName}</p>
          <p className="text-xs font-medium">{t(`1 Tag Urlaub → ${day.bridgeDayInfo.freeDaysGained} Tage frei`, `1 day leave → ${day.bridgeDayInfo.freeDaysGained} days off`)}</p>
        </div>
      )}
      {day.isBridgeDay && !day.bridgeDayInfo && <p className="text-orange-500">🌉 {t('Brückentag', 'Bridge day')}</p>}
      {Boolean(day.comparisonStates?.length) && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t('Ferien-Auslastung', 'Holiday density')} ({day.comparisonStates!.length} {t('Regionen', 'regions')}): {day.comparisonStates!.join(', ')}
        </p>
      )}
      {day.entry && (
        <p
          className={
            day.entry.type === 'vacation'
              ? 'text-blue-500 font-medium'
              : day.entry.type === 'gleittag'
                ? 'text-purple-500 font-medium'
                : day.entry.type === 'special'
                  ? 'text-cyan-600 dark:text-cyan-400 font-medium'
                  : 'text-muted-foreground'
          }
        >
          {day.entry.type === 'vacation'
            ? `🌴 ${t('Geplanter Urlaub', 'Planned vacation')}${day.entry.title ? `: ${day.entry.title}` : ''}`
            : day.entry.type === 'gleittag'
              ? `⏰ ${t('Geplanter Gleittag', 'Planned flex day')}${day.entry.title ? `: ${day.entry.title}` : ''}`
              : day.entry.type === 'special'
                ? `✨ ${t('Sonderurlaub / Frei', 'Special leave / Off')}${day.entry.title ? `: ${day.entry.title}` : ''}`
                : `📝 ${day.entry.title ?? t('Notiz', 'Note')}`}
        </p>
      )}
      {day.noteEntry && day.noteEntry !== day.entry && (
        <p className="text-xs text-muted-foreground">
          📝 {t('Notiz:', 'Note:')} {day.noteEntry.title ?? ''}
        </p>
      )}
      {Boolean(day.sharedItems?.length) && (
        <div className="mt-1.5 border-t pt-1.5 space-y-1">
          {viewerHasVacationOrFlex && partnerHasFree && (
            <p className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              🤝 {t('Gemeinsam frei an diesem Tag', 'Jointly off on this day')}
            </p>
          )}
          {day.sharedItems!.map((shared, i) => (
            <p key={i} className="text-xs flex items-center gap-1.5">
              {shared.type === 'note' ? (
                <StickyNote className="h-3 w-3 shrink-0" style={{ color: shared.color }} aria-hidden="true" />
              ) : (
                <span
                  className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                    shared.type === 'off_day' ? 'border border-dashed bg-transparent' : ''
                  }`}
                  style={
                    shared.type === 'off_day'
                      ? { borderColor: shared.color }
                      : { backgroundColor: shared.color }
                  }
                />
              )}
              <span className="font-medium">{shared.label}:</span>
              <span>
                {shared.type === 'vacation'
                  ? `${t('Urlaub', 'Vacation')}${shared.title ? `: ${shared.title}` : ''}`
                  : shared.type === 'gleittag'
                    ? `${t('Gleittag', 'Flex day')}${shared.title ? `: ${shared.title}` : ''}`
                    : shared.type === 'special'
                      ? `${t('Sonderurlaub / Frei', 'Special leave / Off')}${shared.title ? `: ${shared.title}` : ''}`
                      : shared.type === 'off_day'
                        ? `${t('Regulär frei', 'Regular off-day')} (${shared.title || t('Teilzeit/4-Tage', 'Part-time/4-day')})`
                        : `${t('Notiz', 'Note')}${shared.title ? `: ${shared.title}` : ''}`}
              </span>
            </p>
          ))}
        </div>
      )}
    </>
  )
}

function mapApiShareToOverlay(
  shareToken: string,
  data: Record<string, unknown>,
  color: string,
  enabled: boolean,
): SharedPlanOverlay {
  const id = `token-${shareToken.slice(0, 10)}`
  const rawEntries = Array.isArray(data.entries) ? data.entries : []
  const mappedEntries = rawEntries.map((e: { date: string; type: EntryType; title?: string | null }) => ({
    date: String(e.date).slice(0, 10),
    type: e.type,
    ...(e.title ? { title: e.title } : {}),
  }))
  const ownerName = typeof data.ownerName === 'string' && data.ownerName ? data.ownerName : undefined
  const baseLabel = typeof data.label === 'string' && data.label ? data.label : 'Geteilter Plan'
  const label = ownerName && !baseLabel.includes(ownerName) ? `${baseLabel} (${ownerName})` : baseLabel

  return {
    id,
    label,
    ownerName,
    token: shareToken,
    permission: data.permission === 'edit' ? 'edit' : 'view',
    color,
    enabled,
    country: typeof data.country === 'string' ? data.country : undefined,
    subdivision: typeof data.subdivision === 'string' ? data.subdivision : undefined,
    workDays: Array.isArray(data.workDays) ? (data.workDays as number[]) : undefined,
    vacationDays: typeof data.vacationDays === 'number' ? data.vacationDays : undefined,
    vacationDaysPerYear:
      data.vacationDaysPerYear && typeof data.vacationDaysPerYear === 'object'
        ? (data.vacationDaysPerYear as Record<string, number>)
        : undefined,
    halfDaysChristmas: typeof data.halfDaysChristmas === 'boolean' ? data.halfDaysChristmas : undefined,
    countWeekendsAsVacation:
      typeof data.countWeekendsAsVacation === 'boolean' ? data.countWeekendsAsVacation : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    entries: mappedEntries,
  }
}

function getGuestOwnedShareTokens(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = localStorage.getItem(GUEST_OWNED_SHARES_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(
      parsed
        .map(item => (item && typeof item === 'object' ? (item as { token?: unknown }).token : undefined))
        .filter((token): token is string => typeof token === 'string' && token.length > 0),
    )
  } catch {
    return new Set()
  }
}

export function CalendarClient({
  preferences: serverPrefs,
  isLoggedIn,
  initialTodayKey,
  initialYear,
  initialCountry,
  initialSubdivision,
}: CalendarClientProps) {
  const { language, dateLocale, t } = useLanguage()
  const serverPrefYear = (serverPrefs as UserPreferences | undefined)?.lastOpenedYear
  const serverPrefView = (serverPrefs as UserPreferences | undefined)?.calendarView

  const [todayKey, setTodayKey] = useState(() => initialTodayKey ?? format(new Date(), 'yyyy-MM-dd'))
  const [year, setYear] = useState(
    () =>
      initialYear ??
      (isValidCalendarYear(serverPrefYear)
        ? serverPrefYear
        : Number((initialTodayKey ?? format(new Date(), 'yyyy-MM-dd')).slice(0, 4))),
  )
  const lastServerYearRef = useRef<number | undefined>(isValidCalendarYear(serverPrefYear) ? serverPrefYear : undefined)
  const lastServerViewRef = useRef<CalendarViewMode | undefined>(isValidCalendarView(serverPrefView) ? serverPrefView : undefined)
  const initialUrlYearRef = useRef(Boolean(initialYear))
  const handleYearChangeRef = useRef<(nextYear: number) => void>(() => {})

  // Align todayKey with the browser's local calendar date after hydration and across midnight
  // without causing an SSR/client hydration mismatch when UTC and local dates differ.
  useEffect(() => {
    const syncToday = () => {
      const localToday = format(new Date(), 'yyyy-MM-dd')
      setTodayKey(prev => (prev === localToday ? prev : localToday))
    }
    syncToday()
    const timer = window.setInterval(syncToday, 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const [selectedType, setSelectedType] = useState<EntryType>('vacation')
  const [localConfig, setConfig] = useState<LocalConfig | null>(null)
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [suggestionsInitialPartnerMode, setSuggestionsInitialPartnerMode] = useState<PartnerPlanningMode | undefined>(undefined)
  const [showRenameDialog, setShowRenameDialog] = useState(false)
  const [showClipboardDialog, setShowClipboardDialog] = useState(false)
  const [showShareDialog, setShowShareDialog] = useState(false)
  const [shareDialogTab, setShareDialogTab] = useState<'share' | 'overlays'>('share')
  const [showSubscribeDialog, setShowSubscribeDialog] = useState(false)
  const [showScorecardDialog, setShowScorecardDialog] = useState(false)
  const [showApprovalSheetDialog, setShowApprovalSheetDialog] = useState(false)
  const [printMode, setPrintMode] = useState<'calendar' | 'request'>('calendar')
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => (isValidCalendarView(serverPrefView) ? serverPrefView : 'grid'))
  const [arrivedViaShareLabel, setArrivedViaShareLabel] = useState<string | null>(null)
  const [hoveredDay, setHoveredDay] = useState<DayInfo | null>(null)
  const [activeDayKey, setActiveDayKey] = useState<string | null>(null)
  const [isCompactViewport, setIsCompactViewport] = useState(false)
  const [mobileMode, setMobileMode] = useState<'inspect' | 'edit' | 'range'>('inspect')
  const [rangeAnchorKey, setRangeAnchorKey] = useState<string | null>(null)
  const [mobileNoteDraft, setMobileNoteDraft] = useState('')
  const [mobileEntryTitleDraft, setMobileEntryTitleDraft] = useState('')
  const [mobilePreviewExpanded, setMobilePreviewExpanded] = useState(false)
  const [defaultNoteText, setDefaultNoteText] = useState('')

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 767px)')
    const update = () => setIsCompactViewport(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    setRangeAnchorKey(null)
    setActiveDayKey(null)
  }, [year])

  useEffect(() => {
    if (mobileMode !== 'range') setRangeAnchorKey(null)
  }, [mobileMode])
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([])
  const [undoBusy, setUndoBusy] = useState(false)
  const [sharedOverlays, setSharedOverlays] = useState<SharedPlanOverlay[]>(() => {
    const initial = (serverPrefs as UserPreferences | undefined)?.sharedOverlays
    return Array.isArray(initial) ? initial : []
  })
  const [activeCollab, setActiveCollab] = useState<{
    token: string
    label: string
    ownerName: string
    entries: Array<{ id?: string; date: string; type: EntryType; title?: string | null }>
  } | null>(null)
  const [collabMode, setCollabMode] = useState<'overlay' | 'edit'>('overlay')
  const [guestEntriesCount, setGuestEntriesCount] = useState(0)
  const [guestImportDismissed, setGuestImportDismissed] = useState(false)

  const profile = useProfile(isLoggedIn)
  const updatePreferences = useUpdatePreferences()
  const queryClient = useQueryClient()
  const [importBusy, setImportBusy] = useState(false)
  const [syncMessage, setSyncMessage] = useState('')
  const prefs = profile.data?.preferences ?? serverPrefs

  // Interactive Calendar Suggestion Preview state
  const [previewSuggestions, setPreviewSuggestions] = useState<VacationSuggestionBlock[]>([])
  const [previewOverwrite, setPreviewOverwrite] = useState(false)
  const [selectedPreviewIndex, setSelectedPreviewIndex] = useState(0)

  const persistOverlays = useCallback(
    (next: SharedPlanOverlay[]) => {
      try {
        localStorage.setItem(SHARED_OVERLAYS_STORAGE_KEY, JSON.stringify(next))
      } catch {
        // ignore
      }
      if (isLoggedIn) {
        updatePreferences.mutate({ sharedOverlays: next })
      } else {
        setConfig(prev => {
          const updated = applyConfigPatch(prev ?? loadConfig(), { sharedOverlays: next })
          saveConfig(updated)
          return updated
        })
      }
    },
    [isLoggedIn, updatePreferences],
  )

  useEffect(() => {
    const loaded = loadConfig()
    if (!isLoggedIn) {
      if (initialCountry || initialSubdivision) {
        setConfig({
          ...loaded,
          ...(initialCountry ? { country: initialCountry } : {}),
          ...(initialSubdivision
            ? { subdivision: initialSubdivision, holidayGroup: undefined }
            : initialCountry && initialCountry !== loaded.country
              ? { subdivision: undefined, holidayGroup: undefined }
              : {}),
        })
      } else {
        setConfig(loaded)
      }
      if (!initialYear && isValidCalendarYear(loaded.lastOpenedYear)) {
        setYear(loaded.lastOpenedYear)
      }
      if (isValidCalendarView(loaded.calendarView)) {
        setViewMode(loaded.calendarView)
      }
    } else {
      setGuestEntriesCount(loaded.entries?.length ?? 0)
      try {
        setGuestImportDismissed(localStorage.getItem(GUEST_IMPORT_DISMISSED_KEY) === '1')
      } catch {
        // ignore
      }
    }
  }, [isLoggedIn, initialCountry, initialSubdivision])

  // Load saved shared plan overlays from localStorage and sync with account preferences across devices
  const initialOverlaySyncRef = useRef(false)
  const lastServerOverlaysSigRef = useRef<string | null>(null)
  const serverOverlays = (prefs as UserPreferences | undefined)?.sharedOverlays

  useEffect(() => {
    let localOverlays: SharedPlanOverlay[] = []
    try {
      const raw = localStorage.getItem(SHARED_OVERLAYS_STORAGE_KEY)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) localOverlays = parsed
      }
    } catch {
      // ignore
    }

    if (!isLoggedIn) {
      if (!initialOverlaySyncRef.current) {
        initialOverlaySyncRef.current = true
        const fromConfig = loadConfig().sharedOverlays ?? []
        const ownGuestTokens = getGuestOwnedShareTokens()
        const rawMerged = mergeSharedOverlays(fromConfig, localOverlays)
        const merged = ownGuestTokens.size > 0
          ? rawMerged.filter(o => !o.token || !ownGuestTokens.has(o.token))
          : rawMerged
        if (merged.length > 0) setSharedOverlays(merged)
        if (merged.length !== rawMerged.length) {
          persistOverlays(merged)
        }
      }
      return
    }

    const accountList = Array.isArray(serverOverlays) ? serverOverlays : []
    const serverSig = JSON.stringify(accountList.map(o => [o.id, o.token, o.enabled, o.color, o.label]))

    if (!initialOverlaySyncRef.current) {
      if (profile.isLoading) return
      initialOverlaySyncRef.current = true
      lastServerOverlaysSigRef.current = serverSig
      const ownGuestTokens = getGuestOwnedShareTokens()
      const rawMerged = mergeSharedOverlays(accountList, localOverlays)
      const merged = ownGuestTokens.size > 0
        ? rawMerged.filter(o => !o.token || !ownGuestTokens.has(o.token))
        : rawMerged
      setSharedOverlays(merged)
      try {
        localStorage.setItem(SHARED_OVERLAYS_STORAGE_KEY, JSON.stringify(merged))
      } catch {
        // ignore
      }
      // If this browser had local overlays not yet stored in the account, or self-owned overlays were stripped, sync once
      if (merged.length !== accountList.length) {
        updatePreferences.mutate({ sharedOverlays: merged })
      }
      return
    }

    if (serverSig !== lastServerOverlaysSigRef.current) {
      lastServerOverlaysSigRef.current = serverSig
      setSharedOverlays(accountList)
      try {
        localStorage.setItem(SHARED_OVERLAYS_STORAGE_KEY, JSON.stringify(accountList))
      } catch {
        // ignore
      }
    }
  }, [isLoggedIn, profile.isLoading, serverOverlays, updatePreferences])

  const persistOverlaysRef = useRef(persistOverlays)
  useEffect(() => {
    persistOverlaysRef.current = persistOverlays
  }, [persistOverlays])

  const saveSharedOverlays = useCallback(
    (next: SharedPlanOverlay[]) => {
      if (isLoggedIn) {
        lastServerOverlaysSigRef.current = JSON.stringify(next.map(o => [o.id, o.token, o.enabled, o.color, o.label]))
      }
      setSharedOverlays(next)
      persistOverlays(next)
    },
    [isLoggedIn, persistOverlays],
  )

  const handleAddOverlayByLink = useCallback(async (input: string): Promise<{ ok: boolean; error?: string }> => {
    const trimmed = input.trim()
    if (!trimmed) return { ok: false }
    try {
      let shareSnapshot: string | null = null
      let shareToken: string | null = null

      if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.includes('?')) {
        const url = new URL(trimmed, window.location.origin)
        shareSnapshot = url.searchParams.get('share')
        shareToken = url.searchParams.get('shareToken')
      } else if (trimmed.length > 48 && !trimmed.startsWith('g_')) {
        shareSnapshot = trimmed
      } else {
        shareToken = trimmed
      }

      if (shareSnapshot) {
        const decoded = decodeSharePayload(shareSnapshot)
        if (!decoded || decoded.entries.length === 0) return { ok: false }
        const id = `snapshot-${decoded.label.toLowerCase().replace(/[^a-z0-9]/g, '-')}`
        setSharedOverlays(prev => {
          const exists = prev.find(o => o.id === id)
          const color = exists?.color ?? OVERLAY_COLORS[prev.length % OVERLAY_COLORS.length]
          const nextOverlay: SharedPlanOverlay = {
            id,
            label: decoded.label,
            permission: 'view',
            color,
            enabled: true,
            country: decoded.country,
            subdivision: decoded.subdivision,
            workDays: decoded.workDays,
            vacationDays: decoded.vacationDays,
            entries: decoded.entries,
          }
          const updated = exists ? prev.map(o => o.id === id ? nextOverlay : o) : [...prev, nextOverlay]
          persistOverlays(updated)
          return updated
        })
        return { ok: true }
      }

      if (shareToken) {
        if (getGuestOwnedShareTokens().has(shareToken)) {
          return { ok: false, error: 'Du kannst deinen eigenen Freigabe-Link nicht als fremden Plan hinzufügen.' }
        }
        const res = await fetch(`/api/shares/${encodeURIComponent(shareToken)}?_t=${Date.now()}`, {
          cache: 'no-store',
        })
        const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
        if (!res.ok || !data) {
          if (data?.code === 'SELF_SHARE' || data?.isOwner) {
            return {
              ok: false,
              error: typeof data.error === 'string'
                ? data.error
                : 'Du kannst deinen eigenen Freigabe-Link nicht als fremden Plan hinzufügen.',
            }
          }
          return { ok: false }
        }
        const id = `token-${shareToken.slice(0, 10)}`
        setSharedOverlays(prev => {
          const exists = prev.find(o => o.id === id || o.token === shareToken)
          const color = exists?.color ?? OVERLAY_COLORS[prev.length % OVERLAY_COLORS.length]
          const nextOverlay = mapApiShareToOverlay(shareToken, data, color, true)
          const updated = exists
            ? prev.map(o => (o.id === id || o.token === shareToken ? nextOverlay : o))
            : [...prev, nextOverlay]
          persistOverlays(updated)
          return updated
        })
        if (data.permission === 'edit') {
          setActiveCollab({
            token: shareToken,
            label: typeof data.label === 'string' ? data.label : 'Geteilter Plan',
            ownerName: typeof data.ownerName === 'string' ? data.ownerName : 'Partner',
            entries: (Array.isArray(data.entries) ? data.entries : []) as Array<{
              id?: string
              date: string
              type: EntryType
              title?: string | null
            }>,
          })
        }
        return { ok: true }
      }
      return { ok: false }
    } catch {
      return { ok: false }
    }
  }, [persistOverlays])

  // Handle ?share= and ?shareToken= URL query parameters once on load
  const handledUrlShareRef = useRef(false)
  useEffect(() => {
    if (typeof window === 'undefined' || handledUrlShareRef.current) return
    const params = new URLSearchParams(window.location.search)
    const shareSnapshot = params.get('share')
    const shareToken = params.get('shareToken')
    if (!shareSnapshot && !shareToken) return
    handledUrlShareRef.current = true

    const clearShareParamsFromUrl = () => {
      const nextUrl = new URL(window.location.href)
      nextUrl.searchParams.delete('share')
      nextUrl.searchParams.delete('shareToken')
      window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`)
    }

    if (shareSnapshot) {
      const decoded = decodeSharePayload(shareSnapshot)
      if (decoded && decoded.entries.length > 0) {
        const firstYear = Number(decoded.entries[0]?.date?.slice(0, 4))
        if (firstYear >= 2020 && firstYear <= 2100) {
          handleYearChangeRef.current(firstYear)
        }
        const id = `snapshot-${decoded.label.toLowerCase().replace(/[^a-z0-9]/g, '-')}`
        setSharedOverlays(prev => {
          const exists = prev.find(o => o.id === id)
          const color = exists?.color ?? OVERLAY_COLORS[prev.length % OVERLAY_COLORS.length]
          const nextOverlay: SharedPlanOverlay = {
            id,
            label: decoded.label,
            permission: 'view',
            color,
            enabled: true,
            country: decoded.country,
            subdivision: decoded.subdivision,
            workDays: decoded.workDays,
            vacationDays: decoded.vacationDays,
            entries: decoded.entries,
          }
          const updated = exists ? prev.map(o => o.id === id ? nextOverlay : o) : [...prev, nextOverlay]
          persistOverlaysRef.current(updated)
          return updated
        })
        setArrivedViaShareLabel(decoded.label)
        setSyncMessage(`Geteilter Plan „${decoded.label}“ wurde im Kalender eingeblendet.`)
      }
      clearShareParamsFromUrl()
    }

    if (shareToken) {
      if (getGuestOwnedShareTokens().has(shareToken)) {
        setSyncMessage('Das ist dein eigener Freigabe-Link – er muss nicht zusätzlich eingeblendet werden.')
        clearShareParamsFromUrl()
        return
      }
      void (async () => {
        try {
          const res = await fetch(`/api/shares/${encodeURIComponent(shareToken)}?_t=${Date.now()}`, {
            cache: 'no-store',
          })
          const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
          if (!res.ok || !data) {
            if (data?.code === 'SELF_SHARE' || data?.isOwner) {
              setSyncMessage('Das ist dein eigener Freigabe-Link – er muss nicht zusätzlich eingeblendet werden.')
            }
            return
          }
          const id = `token-${shareToken.slice(0, 10)}`
          setSharedOverlays(prev => {
            const exists = prev.find(o => o.id === id || o.token === shareToken)
            const color = exists?.color ?? OVERLAY_COLORS[prev.length % OVERLAY_COLORS.length]
            const nextOverlay = mapApiShareToOverlay(shareToken, data, color, true)
            const updated = exists
              ? prev.map(o => (o.id === id || o.token === shareToken ? nextOverlay : o))
              : [...prev, nextOverlay]
            persistOverlaysRef.current(updated)
            return updated
          })
          const label = typeof data.label === 'string' ? data.label : 'Geteilter Plan'
          const ownerName = typeof data.ownerName === 'string' ? data.ownerName : 'Partner'
          setArrivedViaShareLabel(`${label} (${ownerName})`)
          if (data.permission === 'edit') {
            setActiveCollab({
              token: shareToken,
              label,
              ownerName,
              entries: (Array.isArray(data.entries) ? data.entries : []) as Array<{
                id?: string
                date: string
                type: EntryType
                title?: string | null
              }>,
            })
            setSyncMessage(`Geteilter Plan „${label}“ von ${ownerName} geladen. Du kannst ihn vergleichen oder direkt gemeinsam bearbeiten!`)
          } else {
            setSyncMessage(`Geteilter Plan „${label}“ von ${ownerName} wurde zum Vergleichen eingeblendet.`)
          }
        } catch {
          // ignore
        } finally {
          clearShareParamsFromUrl()
        }
      })()
    }
  }, [])

  const config = isLoggedIn ? { ...defaultConfig(), ...prefs, entries: [] } as LocalConfig : localConfig
  // Country → subdivision → holiday group (e.g. NL-UT → NL-MI).
  const home = useHomeRegion(config)
  const { country, subdivision, region, locationReady, groupsLoading } = home
  const subdivisionsData = home.subdivisions, groupsData = home.groups
  const storedCompare = config?.compareSubdivisions
  const compareSubdivisions = useMemo(() => [...new Set(storedCompare ?? [])], [storedCompare])
  const selectedCountries = (config?.selectedCountries ?? []).filter(code => code !== country)
  const showHeatmap = config?.showHeatmap ?? false
  const showPublicHolidays = config?.showPublicHolidays ?? true
  const showSchoolHolidays = config?.showSchoolHolidays ?? true
  const showBridgeDays = config?.showBridgeDays ?? true
  const halfDaysChristmas = config?.halfDaysChristmas ?? true
  const countWeekendsAsVacation = config?.countWeekendsAsVacation ?? false
  const workDays = useMemo(() => config?.workDays ?? DEFAULT_WORK_DAYS, [config?.workDays])
  const baseVacationDaysTotal = vacationBudget(config ?? {}, year)
  const carryoverDaysTotal = carryoverBudget(config ?? {}, year)
  const vacationDaysTotal = baseVacationDaysTotal + carryoverDaysTotal

  const { data: countriesData = [] } = useCountries()
  const { data: serverEntries = [], isLoading: entriesLoading, isError: entriesError } = useVacations(year, isLoggedIn)
  const { addMutation, removeMutation, updateTitlesMutation } = useToggleVacation(year, isLoggedIn)

  const baseEntries = useMemo(
    () => isLoggedIn ? serverEntries : (localConfig ? configToEntries(localConfig, year) : []),
    [isLoggedIn, serverEntries, localConfig, year]
  )

  // When collaborative editing mode is active on a shared plan, show and edit that plan's entries
  const entries = useMemo(() => {
    if (activeCollab && collabMode === 'edit') {
      return activeCollab.entries
        .filter(e => e.date.startsWith(`${year}-`))
        .map((e, i) => ({
          id: e.id ?? `collab-${i}`,
          userId: 'shared',
          date: e.date,
          type: e.type,
          title: e.title ?? undefined,
          year,
          createdAt: '',
          updatedAt: '',
        }))
    }
    return baseEntries
  } , [activeCollab, collabMode, baseEntries, year])

  // Sync active region and planned entry count with the global AnalyticsHeartbeat
  useEffect(() => {
    updateAnalyticsContext({
      country,
      subdivision,
      plannedDaysCount: baseEntries.length,
    })
  }, [country, subdivision, baseEntries.length])

  const { data: publicHolidays = [], isError: holidaysError, refetch: refetchHolidays } = useHolidays({
    country, subdivision, year, type: 'public', enabled: locationReady,
  })
  const { data: schoolHolidays = [], isError: schoolError, isLoading: schoolLoading, refetch: refetchSchool } = useHolidays({
    country, subdivision, group: region.group, year, type: 'school', enabled: showSchoolHolidays && locationReady && !groupsLoading,
  })
  const groupCodes = useMemo(() => new Set(groupsData.map(g => g.code)), [groupsData])
  const compareRegions = useMemo(() => compareSubdivisions.map(code => ({ code, kind: groupCodes.has(code) ? 'group' as const : 'subdivision' as const })), [compareSubdivisions, groupCodes])
  const comparison = useCompareHolidays(country, compareRegions, year, (showHeatmap || viewMode === 'timeline') && !groupsLoading)
  const countryHolidayArrays = useCountryHolidays(selectedCountries, year, selectedCountries.length > 0)

  const allCountryHolidays = useMemo(() => countryHolidayArrays.flat(), [countryHolidayArrays])

  const regionName = useCallback((code: string) => localizedName(
    subdivisionsData.find(s => s.code === code)?.name ?? groupsData.find(g => g.code === code)?.name, code, language,
  ), [subdivisionsData, groupsData, language])
  const compareOptions = useMemo(() => comparisonRegions(subdivisionsData, groupsData).map(r => ({ value: r.code, label: regionName(r.code), aliases: getSubdivisionAliases(r.code) })), [subdivisionsData, groupsData, regionName])

  const bridgeDays = useMemo(() => {
    if (!showBridgeDays || publicHolidays.length === 0) return []
    return detectBridgeDays(year, publicHolidays, workDays)
  }, [year, publicHolidays, showBridgeDays, workDays])

  const bridgeDaySet = useMemo(() => new Set(bridgeDays.map(b => b.date)), [bridgeDays])

  const bridgeDayMap = useMemo(() => {
    const map = new Map<string, (typeof bridgeDays)[0]>()
    for (const b of bridgeDays) map.set(b.date, b)
    return map
  }, [bridgeDays])

  const showOtherMonthDays = config?.showOtherMonthDays ?? false

  // One cost definition for "verplant", "verbleibend", over budget and suggestions.
  const holidayDates = useMemo(() => holidayDateSet(publicHolidays), [publicHolidays])
  const summary = useMemo(
    () => summarizeVacation(entries, vacationDaysTotal, { holidayDates, halfDaysChristmas, countWeekendsAsVacation, workDays }),
    [entries, vacationDaysTotal, holidayDates, halfDaysChristmas, countWeekendsAsVacation, workDays]
  )
  const carryoverSummary = useMemo(
    () => summarizeCarryover(entries, carryoverDaysTotal, year, { holidayDates, halfDaysChristmas, countWeekendsAsVacation, workDays }),
    [entries, carryoverDaysTotal, year, holidayDates, halfDaysChristmas, countWeekendsAsVacation, workDays]
  )
  const overBudgetDates = summary.overBudget
  const vacationDaysUsed = summary.used
  const gleittageCount = entries.filter(e => e.type === 'gleittag').length
  const flex = summarizeFlex(gleittageCount, config ?? {}, year)
  const remainingWorkDays = countRemainingWorkDays(year, entries, { holidayDates, countWeekendsAsVacation, workDays }, todayKey)
  const vacationDateSet = useMemo(
    () => new Set(entries.filter(e => e.type === 'vacation').map(e => e.date.split('T')[0])),
    [entries]
  )

  // ── Real-time synchronization of shared plans ──────────────────────────────
  // Server-Sent Events push changes instantly; BroadcastChannel syncs other tabs
  // of the same browser; a short visibility-aware poll covers proxies that buffer SSE.
  const liveTokens = useMemo(
    () => [...new Set(sharedOverlays.map(o => o.token).filter((t): t is string => Boolean(t)))].sort(),
    [sharedOverlays],
  )
  const liveTokensKey = liveTokens.join(',')
  const lastOverlaySignatureRef = useRef(new Map<string, string>())
  const broadcastRef = useRef<BroadcastChannel | null>(null)

  const refreshLiveOverlays = useCallback(async (onlyTokens?: string[]) => {
    const targets = onlyTokens?.length ? onlyTokens.filter(t => liveTokens.includes(t)) : liveTokens
    if (targets.length === 0) return
    const ownGuestTokens = getGuestOwnedShareTokens()
    const selfTokens = new Set<string>(targets.filter(t => ownGuestTokens.has(t)))
    const fetchTargets = targets.filter(t => !selfTokens.has(t))

    const results = await Promise.all(fetchTargets.map(async token => {
      try {
        const res = await fetch(`/api/shares/${encodeURIComponent(token)}?_t=${Date.now()}`, { cache: 'no-store' })
        const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
        if (!res.ok || !data) {
          if (data?.code === 'SELF_SHARE' || data?.isOwner) {
            selfTokens.add(token)
          }
          return null
        }
        return { token, data }
      } catch {
        return null
      }
    }))

    if (selfTokens.size > 0) {
      setSharedOverlays(prev => {
        const updated = prev.filter(o => !o.token || !selfTokens.has(o.token))
        if (updated.length !== prev.length) {
          if (isLoggedIn) {
            lastServerOverlaysSigRef.current = JSON.stringify(updated.map(o => [o.id, o.token, o.enabled, o.color, o.label]))
          }
          persistOverlaysRef.current(updated)
        }
        return updated
      })
      setActiveCollab(prev => (prev && selfTokens.has(prev.token) ? null : prev))
    }

    const fresh = results.filter((r): r is { token: string; data: Record<string, unknown> } => Boolean(r))
    if (fresh.length === 0) return

    // Skip state updates when nothing changed to avoid needless re-renders.
    const changed = fresh.filter(({ token, data }) => {
      const signature = JSON.stringify([data.entries, data.workDays, data.vacationDays, data.vacationDaysPerYear, data.label, data.permission, data.halfDaysChristmas, data.countWeekendsAsVacation])
      if (lastOverlaySignatureRef.current.get(token) === signature) return false
      lastOverlaySignatureRef.current.set(token, signature)
      return true
    })
    if (changed.length === 0) return

    setSharedOverlays(prev => {
      const updated = prev.map(overlay => {
        const match = overlay.token ? changed.find(c => c.token === overlay.token) : undefined
        return match ? mapApiShareToOverlay(match.token, match.data, overlay.color, overlay.enabled) : overlay
      })
      try {
        localStorage.setItem(SHARED_OVERLAYS_STORAGE_KEY, JSON.stringify(updated))
      } catch {
        // ignore
      }
      return updated
    })
    setActiveCollab(prev => {
      if (!prev) return prev
      const match = changed.find(c => c.token === prev.token)
      if (!match) return prev
      return {
        ...prev,
        entries: (Array.isArray(match.data.entries) ? match.data.entries : []) as typeof prev.entries,
      }
    })
  }, [isLoggedIn, liveTokens])

  const refreshLiveOverlaysRef = useRef(refreshLiveOverlays)
  useEffect(() => {
    refreshLiveOverlaysRef.current = refreshLiveOverlays
  }, [refreshLiveOverlays])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const tokens = liveTokensKey ? liveTokensKey.split(',') : []
    const refresh = (only?: string[]) => void refreshLiveOverlaysRef.current(only)
    if (tokens.length > 0) refresh()

    let eventSource: EventSource | null = null
    if ((tokens.length > 0 || isLoggedIn) && typeof EventSource !== 'undefined') {
      eventSource = new EventSource(`/api/shares/stream?tokens=${encodeURIComponent(liveTokensKey)}`)
      eventSource.onmessage = event => {
        try {
          const payload = JSON.parse(event.data) as { type?: string; tokens?: string[]; selfUpdated?: boolean }
          if (payload.type !== 'plan-updated') return
          if (payload.tokens?.length) refresh(payload.tokens)
          if (payload.selfUpdated) {
            void queryClient.invalidateQueries({ queryKey: ['vacations'] })
            void queryClient.invalidateQueries({ queryKey: ['profile'] })
          }
        } catch {
          // ignore malformed events
        }
      }
    }

    let channel: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('urlaubsplaner-live-sync')
      channel.onmessage = event => {
        const data = event.data as { type?: string; tokens?: string[] } | null
        if (data?.type !== 'plan-updated') return
        refresh(data.tokens)
        if (isLoggedIn) void queryClient.invalidateQueries({ queryKey: ['vacations'] })
      }
      broadcastRef.current = channel
    }

    const poll = tokens.length > 0
      ? window.setInterval(() => {
          if (document.visibilityState === 'visible') refresh()
        }, 2500)
      : undefined
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    window.addEventListener('focus', onVisible)
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      eventSource?.close()
      channel?.close()
      if (broadcastRef.current === channel) broadcastRef.current = null
      if (poll) window.clearInterval(poll)
      window.removeEventListener('focus', onVisible)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [liveTokensKey, isLoggedIn, queryClient])

  // Tell other tabs of this browser that our own plan changed.
  const ownPlanSignature = useMemo(
    () => JSON.stringify(baseEntries.map(e => [e.date.slice(0, 10), e.type, e.title ?? ''])),
    [baseEntries],
  )
  const lastOwnPlanSignatureRef = useRef<string | null>(null)
  useEffect(() => {
    if (lastOwnPlanSignatureRef.current === null) {
      lastOwnPlanSignatureRef.current = ownPlanSignature
      return
    }
    if (lastOwnPlanSignatureRef.current === ownPlanSignature) return
    lastOwnPlanSignatureRef.current = ownPlanSignature
    broadcastRef.current?.postMessage({ type: 'plan-updated', ts: Date.now() })
  }, [ownPlanSignature])

  // Guests: push local changes to their own live share links so viewers update instantly.
  const [guestShareVersion, setGuestShareVersion] = useState(0)
  useEffect(() => {
    if (isLoggedIn || !localConfig) return
    let owned: StoredShareLink[] = []
    try {
      const raw = localStorage.getItem(GUEST_OWNED_SHARES_STORAGE_KEY)
      const parsed = raw ? JSON.parse(raw) : []
      if (Array.isArray(parsed)) owned = parsed.filter((s: StoredShareLink) => s?.token?.startsWith('g_') && s.ownerSecret)
    } catch {
      return
    }
    if (owned.length === 0) return
    const { entries: allEntries } = localConfig
    // Only send the fields a viewer needs; the server validates them strictly.
    const guestPreferences = Object.fromEntries(
      Object.entries({
        country: localConfig.country,
        subdivision: localConfig.subdivision,
        holidayGroup: localConfig.holidayGroup,
        workDays: localConfig.workDays,
        vacationDaysPerYear: localConfig.vacationDaysPerYear,
        halfDaysChristmas: localConfig.halfDaysChristmas,
        countWeekendsAsVacation: localConfig.countWeekendsAsVacation,
      }).filter(([, value]) => value !== undefined && value !== null && value !== ''),
    )
    const timer = window.setTimeout(() => {
      for (const share of owned) {
        const sharedEntries = share.includeNotes === false ? allEntries.filter(e => e.type !== 'note') : allEntries
        void fetch(`/api/shares/${encodeURIComponent(share.token)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ownerSecret: share.ownerSecret, entries: sharedEntries, preferences: guestPreferences }),
        }).catch(() => {})
      }
      broadcastRef.current?.postMessage({ type: 'plan-updated', tokens: owned.map(s => s.token), ts: Date.now() })
    }, 400)
    return () => window.clearTimeout(timer)
  }, [isLoggedIn, localConfig, guestShareVersion])

  // Remaining vacation claim and workweek model of every embedded shared plan.
  const sharedPlanSummaries = useMemo<SharedPlanStatSummary[]>(() => sharedOverlays.map(overlay => {
    const overlayWorkDays = overlay.workDays?.length ? overlay.workDays : DEFAULT_WORK_DAYS
    const total = vacationBudget({ vacationDays: overlay.vacationDays, vacationDaysPerYear: overlay.vacationDaysPerYear }, year)
    const yearEntries = overlay.entries
      .filter(e => e.date.startsWith(`${year}-`))
      .map((e, i) => ({
        id: `${overlay.id}-${i}`,
        userId: 'shared',
        date: e.date,
        type: e.type,
        title: e.title ?? undefined,
        year,
        createdAt: '',
        updatedAt: '',
      }))
    // Partner and viewer share the same country in most cases; holidays of the viewer are the best local estimate.
    const partnerSummary = summarizeVacation(yearEntries, total, {
      holidayDates: !overlay.country || overlay.country === country ? holidayDates : new Set<string>(),
      halfDaysChristmas: overlay.halfDaysChristmas ?? true,
      countWeekendsAsVacation: overlay.countWeekendsAsVacation ?? false,
      workDays: overlayWorkDays,
    })
    const isDifferentWorkWeek = overlayWorkDays.length !== workDays.length || overlayWorkDays.some(d => !workDays.includes(d))
    return {
      id: overlay.id,
      label: overlay.label,
      color: overlay.color,
      used: partnerSummary.used,
      total,
      remaining: total - partnerSummary.used,
      workDaysLabel: !isStandardFiveDayWeek(overlayWorkDays) || isDifferentWorkWeek ? formatWorkDaysLabel(overlayWorkDays, language) : undefined,
      isDifferentWorkWeek,
      isLive: Boolean(overlay.token),
    }
  }), [sharedOverlays, year, country, holidayDates, workDays, language])

  const updateConfig = useCallback((patch: ConfigPatch) => {
    if (isLoggedIn) {
      const { entries: _entries, ...preferences } = patch
      updatePreferences.mutate(preferences)
      return
    }
    setConfig(prev => {
      const next = applyConfigPatch(prev ?? loadConfig(), patch)
      saveConfig(next)
      return next
    })
  }, [isLoggedIn, updatePreferences])

  const handleYearChange = useCallback(
    (nextYear: number) => {
      const clamped = Math.min(2100, Math.max(2020, Math.round(nextYear)))
      if (!isValidCalendarYear(clamped)) return
      lastServerYearRef.current = clamped
      initialUrlYearRef.current = false
      setYear(clamped)
      updateConfig({ lastOpenedYear: clamped })
    },
    [updateConfig],
  )

  useEffect(() => {
    handleYearChangeRef.current = handleYearChange
  }, [handleYearChange])

  const handleViewModeChange = useCallback(
    (nextView: CalendarViewMode) => {
      if (!isValidCalendarView(nextView)) return
      lastServerViewRef.current = nextView
      setViewMode(nextView)
      updateConfig({ calendarView: nextView })
    },
    [updateConfig],
  )

  const serverYear = (prefs as UserPreferences | undefined)?.lastOpenedYear
  useEffect(() => {
    if (!isLoggedIn || profile.isLoading) return
    if (isValidCalendarYear(serverYear) && serverYear !== lastServerYearRef.current) {
      lastServerYearRef.current = serverYear
      if (initialUrlYearRef.current) {
        initialUrlYearRef.current = false
        return
      }
      setYear(serverYear)
    }
  }, [isLoggedIn, profile.isLoading, serverYear])

  const serverView = (prefs as UserPreferences | undefined)?.calendarView
  useEffect(() => {
    if (!isLoggedIn || profile.isLoading) return
    if (isValidCalendarView(serverView) && serverView !== lastServerViewRef.current) {
      lastServerViewRef.current = serverView
      setViewMode(serverView)
    }
  }, [isLoggedIn, profile.isLoading, serverView])

  const updateLocalEntries = useCallback((updater: (entries: LocalConfig['entries']) => LocalConfig['entries']) => {
    if (isLoggedIn) return
    setConfig(prev => {
      const base = prev ?? loadConfig()
      const next = { ...base, entries: updater(base.entries) }
      saveConfig(next)
      return next
    })
  }, [isLoggedIn])

  const pushUndo = useCallback((snapshot: UndoSnapshot) => setUndoStack(stack => [...stack.slice(1 - UNDO_LIMIT), snapshot]), [])
  // Before a change to the shown year: the year of a synchronized plan, or the whole guest plan.
  const recordUndo = useCallback(() => pushUndo(isLoggedIn
    ? { scope: year, entries: serverEntries.map(plannedEntry) }
    : { scope: 'all', entries: (localConfig?.entries ?? []).map(plannedEntry) }), [pushUndo, isLoggedIn, year, serverEntries, localConfig])

  const handleUndo = useCallback(async () => {
    const snapshot = undoStack.at(-1)
    if (!snapshot) return
    setUndoStack(stack => stack.slice(0, -1))
    if (!isLoggedIn) { updateLocalEntries(() => snapshot.entries.map(e => ({ date: e.date, type: e.type, ...(e.title ? { title: e.title } : {}) }))); return }
    setUndoBusy(true); setSyncMessage('')
    try {
      const response = await fetch(snapshot.scope === 'all' ? '/api/vacations' : `/api/vacations?year=${snapshot.scope}`)
      if (!response.ok) throw new Error()
      const { remove, add } = diffEntries(await response.json() as Array<PlannedEntry & { id: string }>, snapshot.entries)
      for (const entry of remove) if (!(await fetch(`/api/vacations/${entry.id}`, { method: 'DELETE' })).ok) throw new Error()
      if (add.length && !(await fetch('/api/vacations/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vacations: add }) })).ok) throw new Error()
    } catch { setSyncMessage('Rückgängig machen fehlgeschlagen. Bitte erneut versuchen.') }
    finally { setUndoBusy(false); await queryClient.invalidateQueries({ queryKey: ['vacations'] }) }
  }, [undoStack, isLoggedIn, updateLocalEntries, queryClient])

  const canUndo = undoStack.length > 0 && !undoBusy && !importBusy && !addMutation.isPending && !removeMutation.isPending

  // Keyboard shortcuts: U (Urlaub), G (Gleittag), N (Notiz), P (Planer), Ctrl+Z (Undo)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (showSuggestions || showClipboardDialog || showShareDialog || showSubscribeDialog || showScorecardDialog) {
        return
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (canUndo) {
          e.preventDefault()
          void handleUndo()
        }
        return
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return

      const key = e.key.toLowerCase()
      if (key === 'u' || key === '1') {
        e.preventDefault()
        setSelectedType('vacation')
      } else if (key === 'g' || key === '2') {
        e.preventDefault()
        setSelectedType('gleittag')
      } else if (key === 's' || key === '3') {
        e.preventDefault()
        setSelectedType('special')
      } else if (key === 'n' || key === '4') {
        e.preventDefault()
        setSelectedType('note')
      } else if (key === 'p') {
        e.preventDefault()
        setShowSuggestions(true)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    canUndo,
    handleUndo,
    showSuggestions,
    showClipboardDialog,
    showShareDialog,
    showSubscribeDialog,
    showScorecardDialog,
  ])

  const importSavedData = useCallback(async (vacations: unknown[], preferences?: Record<string, unknown>, successMessage = 'Plan übernommen. Die lokale Kopie bleibt erhalten.') => {
    setImportBusy(true); setSyncMessage('')
    try {
      const response = await fetch('/api/vacations/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vacations, preferences }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['vacations'] }), queryClient.invalidateQueries({ queryKey: ['profile'] })])
      if (successMessage) setSyncMessage(successMessage)
    } catch (error) { setSyncMessage(error instanceof Error ? error.message : 'Import fehlgeschlagen.') }
    finally { setImportBusy(false) }
  }, [queryClient])

  const handleToggle = useCallback((date: Date, type: EntryType, explicitTitle?: string) => {
    const dateKey = getDateKey(date)

    // Collaborative live-edit mode on a shared plan
    if (activeCollab && collabMode === 'edit') {
      const matching = (key: string) => (e: { date: string; type: string }) => e.type === type && e.date.slice(0, 10) === key
      const existing = activeCollab.entries.find(matching(dateKey))
      const title =
        !existing && type === 'note'
          ? (explicitTitle ?? (defaultNoteText || prompt('Notiz-Text (optional):') || undefined))
          : undefined
      void (async () => {
        try {
          const res = await fetch(`/api/shares/${encodeURIComponent(activeCollab.token)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'toggle', date: dateKey, type, title }),
          })
          if (!res.ok) throw new Error()
          broadcastRef.current?.postMessage({ type: 'plan-updated', tokens: [activeCollab.token], ts: Date.now() })
          const refreshed = await fetch(`/api/shares/${encodeURIComponent(activeCollab.token)}?_t=${Date.now()}`, { cache: 'no-store' })
          if (refreshed.ok) {
            const data = await refreshed.json()
            setActiveCollab(prev => prev ? { ...prev, entries: data.entries ?? [] } : null)
          }
        } catch {
          setSyncMessage('Gemeinsame Änderung konnte nicht gespeichert werden.')
        }
      })()
      return
    }

    const matching = (key: string) => (e: { date: string; type: string }) => e.type === type && e.date.slice(0, 10) === key
    // Guests: search all years, days of the neighbouring year can be visible in the grid.
    const existing = isLoggedIn ? entries.find(matching(dateKey)) : localConfig?.entries.find(matching(dateKey))
    const title =
      !existing && type === 'note'
        ? (explicitTitle ?? (defaultNoteText || prompt('Notiz-Text (optional):') || undefined))
        : undefined
    // With half days, 24.12. and 31.12. are planned together.
    const partner = type === 'vacation' && halfDaysChristmas ? christmasPartner(dateKey) : null
    const keys = partner ? [dateKey, partner] : [dateKey]
    recordUndo()
    if (isLoggedIn) {
      for (const key of keys) {
        const saved = entries.find(matching(key))
        if (existing && saved) removeMutation.mutate(saved.id)
        else if (!existing && !saved) addMutation.mutate({ date: `${key}T00:00:00.000Z`, type, title })
      }
    } else {
      updateLocalEntries(current => keys.reduce((next, key) => Boolean(next.find(matching(key))) === Boolean(existing) ? toggleEntry(next, key, type, title) : next, current))
    }
  }, [activeCollab, collabMode, isLoggedIn, entries, localConfig, addMutation, removeMutation, updateLocalEntries, defaultNoteText, halfDaysChristmas, recordUndo])

  // Multi-day Drag-to-Select & Shift+Click range handler for vacation, gleittag, and multi-day notes/events
  const handleSelectRange = useCallback((startDateDateKey: string, endDateDateKey: string, type: EntryType) => {
    const firstKey = startDateDateKey < endDateDateKey ? startDateDateKey : endDateDateKey
    const lastKey = startDateDateKey < endDateDateKey ? endDateDateKey : startDateDateKey
    const allRangeKeys = eachDayOfInterval({
      start: parseISO(firstKey),
      end: parseISO(lastKey),
    }).map(d => format(d, 'yyyy-MM-dd'))

    const collabOverlay = activeCollab && collabMode === 'edit'
      ? sharedOverlays.find(o => o.token === activeCollab.token)
      : undefined
    const effectiveWorkDays = collabOverlay?.workDays?.length ? collabOverlay.workDays : workDays

    // For vacation and gleittag, skip public holidays and non-working weekdays; for special, allow weekends (shift workers) but skip public holidays
    const targetKeys =
      type === 'note'
        ? allRangeKeys
        : type === 'special'
          ? allRangeKeys.filter(k => !holidayDates.has(k))
          : allRangeKeys.filter(k => !holidayDates.has(k) && !isOffDayKey(k, effectiveWorkDays))

    if (targetKeys.length === 0) return

    if (activeCollab && collabMode === 'edit') {
      const existingSet = new Set(
        activeCollab.entries.filter(e => e.type === type).map(e => e.date.slice(0, 10)),
      )
      const allAlreadyPlanned = targetKeys.every(k => existingSet.has(k))

      if (allAlreadyPlanned) {
        void (async () => {
          try {
            const res = await fetch(`/api/shares/${encodeURIComponent(activeCollab.token)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'batch_remove', dates: targetKeys, type }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok) throw new Error(data?.error || 'Fehler beim Entfernen.')
            if (Array.isArray(data?.entries)) {
              setActiveCollab(prev => prev ? { ...prev, entries: data.entries } : null)
            }
            broadcastRef.current?.postMessage({ type: 'plan-updated', tokens: [activeCollab.token], ts: Date.now() })
            void refreshLiveOverlays([activeCollab.token])
          } catch (err) {
            setSyncMessage(err instanceof Error ? err.message : 'Gemeinsame Änderung konnte nicht gespeichert werden.')
          }
        })()
        return
      }

      let noteTitle: string | undefined
      if (type === 'note') {
        const rangeLabel = `${format(parseISO(firstKey), 'dd.MM.')} – ${format(parseISO(lastKey), 'dd.MM.')} (${targetKeys.length} Tage)`
        const entered = defaultNoteText || prompt(`Notiz / Event-Text für ${rangeLabel}:`)
        if (entered === null) return
        noteTitle = entered.trim() || 'Event'
      }

      const missingKeys = targetKeys.filter(k => !existingSet.has(k))
      if (missingKeys.length === 0) return

      void (async () => {
        try {
          const res = await fetch(`/api/shares/${encodeURIComponent(activeCollab.token)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'batch_apply',
              dates: missingKeys,
              type,
              ...(noteTitle ? { title: noteTitle } : {}),
              year,
            }),
          })
          const data = await res.json().catch(() => null)
          if (!res.ok) throw new Error(data?.error || 'Fehler beim Speichern.')
          if (Array.isArray(data?.entries)) {
            setActiveCollab(prev => prev ? { ...prev, entries: data.entries } : null)
          }
          broadcastRef.current?.postMessage({ type: 'plan-updated', tokens: [activeCollab.token], ts: Date.now() })
          void refreshLiveOverlays([activeCollab.token])
        } catch (err) {
          setSyncMessage(err instanceof Error ? err.message : 'Gemeinsame Änderung konnte nicht gespeichert werden.')
        }
      })()
      return
    }

    const sourceList = isLoggedIn ? entries : (localConfig?.entries ?? [])
    const existingSet = new Set(
      sourceList.filter(e => e.type === type).map(e => e.date.slice(0, 10)),
    )
    const allAlreadyPlanned = targetKeys.every(k => existingSet.has(k))

    recordUndo()

    if (allAlreadyPlanned) {
      // Remove the selected range
      const removeSet = new Set(targetKeys)
      if (isLoggedIn) {
        for (const entry of serverEntries) {
          if (entry.type === type && removeSet.has(entry.date.slice(0, 10))) {
            removeMutation.mutate(entry.id)
          }
        }
      } else {
        updateLocalEntries(current =>
          current.filter(e => !(e.type === type && removeSet.has(e.date.slice(0, 10)))),
        )
      }
      return
    }

    // Adding range
    let noteTitle: string | undefined
    if (type === 'note') {
      const rangeLabel = `${format(parseISO(firstKey), 'dd.MM.')} – ${format(parseISO(lastKey), 'dd.MM.')} (${targetKeys.length} Tage)`
      const entered = defaultNoteText || prompt(`Notiz / Event-Text für ${rangeLabel}:`)
      if (entered === null) return
      noteTitle = entered.trim() || 'Event'
    }

    const missingKeys = targetKeys.filter(k => !existingSet.has(k))
    if (missingKeys.length === 0) return

    if (isLoggedIn) {
      void importSavedData(
        missingKeys.map(date => ({ date, type, ...(noteTitle ? { title: noteTitle } : {}) })),
        undefined,
        `${missingKeys.length} ${type === 'vacation' ? 'Urlaubstage' : type === 'gleittag' ? 'Gleittage' : 'Notiz-Tage'} hinzugefügt.`,
      )
    } else {
      updateLocalEntries(current =>
        mergeImportedEntries(
          current,
          missingKeys.map(date => ({ date, type, ...(noteTitle ? { title: noteTitle } : {}) })),
        ),
      )
    }
  }, [activeCollab, collabMode, sharedOverlays, refreshLiveOverlays, year, holidayDates, workDays, isLoggedIn, entries, localConfig, recordUndo, serverEntries, removeMutation, updateLocalEntries, defaultNoteText, importSavedData])

  const handleApplyPartnerSuggestions = useCallback(
    async (token: string, dates: string[], replace = false) => {
      const dateKeys = [...new Set(dates.map(d => d.slice(0, 10)))]
      if (dateKeys.length === 0) return
      const res = await fetch(`/api/shares/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'batch_apply',
          dates: dateKeys,
          type: 'vacation',
          replace,
          year,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        throw new Error(data?.error || 'Partner-Kalender konnte nicht aktualisiert werden.')
      }
      if (Array.isArray(data?.entries)) {
        setActiveCollab(prev => (prev && prev.token === token ? { ...prev, entries: data.entries } : prev))
      }
      broadcastRef.current?.postMessage({ type: 'plan-updated', tokens: [token], ts: Date.now() })
      await refreshLiveOverlays([token])
      setSyncMessage('Urlaubstage wurden auch direkt in den Partner-Kalender übernommen.')
    },
    [year, refreshLiveOverlays],
  )

  const handleApplySuggestions = (dates: string[], type: EntryType, replace = false) => {
    const dateKeys = [...new Set(dates.map(date => date.split('T')[0]))]
    if (dateKeys.length === 0) return
    const wanted = new Set(dateKeys)
    // "Vorhandene überschreiben" replaces this year's vacation days; Gleittage and notes stay.
    const replaced = (entry: { date: string; type: string }) => replace && entry.type === type && entry.date.startsWith(`${year}-`) && !wanted.has(entry.date.slice(0, 10))
    recordUndo()

    if (isLoggedIn) {
      for (const entry of serverEntries) if (replaced(entry)) removeMutation.mutate(entry.id)
      void importSavedData(dateKeys.map(date => ({ date, type })), undefined, 'Vorschläge übernommen.')
      return
    }

    updateLocalEntries(current => mergeImportedEntries(current.filter(entry => !replaced(entry)), dateKeys.map(date => ({ date, type }))))
  }

  const handleRemoveSuggestion = (dates: string[]) => {
    const removed = new Set(dates)
    const isRemoved = (entry: { date: string; type: string }) => entry.type === 'vacation' && removed.has(entry.date.slice(0, 10))
    recordUndo()
    if (isLoggedIn) { for (const entry of serverEntries) if (isRemoved(entry)) removeMutation.mutate(entry.id); return }
    updateLocalEntries(current => current.filter(entry => !isRemoved(entry)))
  }

  const handleImport = (data: ImportData) => {
    if (isLoggedIn) { void importSavedData(data.vacations); return }
    if (data.vacations.some(entry => !parseEntry(entry))) { setSyncMessage('Import enthält ungültige Einträge.'); return }
    updateLocalEntries(current => mergeImportedEntries(current, data.vacations))
  }

  const handleImportConfig = (data: Record<string, unknown>) => {
    const { entries, ...preferences } = data
    const valid = parsePreferences(preferences)
    if (!valid) { setSyncMessage('Ungültige Konfiguration.'); return }
    if (isLoggedIn) { void importSavedData(Array.isArray(entries) ? entries : [], valid as Record<string, unknown>); return }
    updateConfig(valid)
    if (Array.isArray(entries)) handleImport({ vacations: entries })
  }

  const importGuestPlan = () => {
    const { entries, ...preferences } = loadConfig()
    let localOverlays: SharedPlanOverlay[] = []
    try {
      const raw = localStorage.getItem(SHARED_OVERLAYS_STORAGE_KEY)
      const parsed = raw ? JSON.parse(raw) : []
      if (Array.isArray(parsed)) localOverlays = parsed
    } catch {
      // ignore
    }
    const mergedOverlays = mergeSharedOverlays(preferences.sharedOverlays ?? [], localOverlays)
    const prefsWithOverlays = {
      ...preferences,
      ...(mergedOverlays.length > 0 ? { sharedOverlays: mergedOverlays } : {}),
    }
    void importSavedData(entries, prefsWithOverlays as Record<string, unknown>, 'Deine lokal gespeicherten Tage und geteilten Pläne wurden in dein Konto übernommen.')
    setGuestImportDismissed(true)
    try {
      localStorage.setItem(GUEST_IMPORT_DISMISSED_KEY, '1')
    } catch {
      // ignore
    }
  }

  const dismissGuestImport = () => {
    setGuestImportDismissed(true)
    try {
      localStorage.setItem(GUEST_IMPORT_DISMISSED_KEY, '1')
    } catch {
      // ignore
    }
  }

  const handleReset = async () => {
    if (!isLoggedIn) { pushUndo({ scope: 'all', entries: (localConfig?.entries ?? []).map(plannedEntry) }); updateConfig({ entries: [] }); return }
    setSyncMessage('')
    try {
      const before = await fetch('/api/vacations')
      if (!before.ok) throw new Error()
      pushUndo({ scope: 'all', entries: (await before.json() as PlannedEntry[]).map(plannedEntry) })
      const response = await fetch('/api/vacations', { method: 'DELETE' })
      if (!response.ok) throw new Error()
      setSyncMessage('Alle Planungen wurden gelöscht.')
    } catch { setSyncMessage('Planungen konnten nicht gelöscht werden. Bitte erneut versuchen.') }
    finally { await queryClient.invalidateQueries({ queryKey: ['vacations'] }) }
  }

  const handleRetryApi = () => { home.retry(); refetchHolidays(); refetchSchool(); comparison.retry() }

  const existingVacationDates = [...vacationDateSet]
  const existingNoteDates = entries.filter(e => e.type === 'note').map(e => e.date.split('T')[0])

  const combinedPublicHolidays = useMemo(() => {
    if (allCountryHolidays.length === 0) return publicHolidays
    const merged = [...publicHolidays]
    for (const h of allCountryHolidays) {
      if (!merged.some(m => m.id === h.id)) merged.push(h)
    }
    return merged
  }, [publicHolidays, allCountryHolidays])

  const scorecard = useMemo(
    () =>
      computePlanScorecard({
        year,
        entries,
        totalDays: vacationDaysTotal,
        publicHolidays: combinedPublicHolidays,
        halfDaysChristmas,
        countWeekendsAsVacation,
        workDays,
      }),
    [year, entries, vacationDaysTotal, combinedPublicHolidays, halfDaysChristmas, countWeekendsAsVacation, workDays],
  )

  const triggerPrint = useCallback((mode: 'calendar' | 'request') => {
    setPrintMode(mode)
    window.setTimeout(() => {
      window.print()
    }, 60)
  }, [])

  const todayCalendarYear = Number(todayKey.slice(0, 4))
  const todayMonth = Number(todayKey.slice(5, 7))
  const isFourthQuarterCurrentYear = todayMonth >= 10 && year === todayCalendarYear
  const activeRegionLabel = subdivision ? regionName(subdivision) : country

  // Interactive Suggestion Preview Drag & Resize Handler on the Calendar
  const handleDragPreviewBlock = useCallback(
    (
      index: number,
      mode: 'move' | 'resize-start' | 'resize-end',
      targetDateKey: string,
      anchorDateKey: string,
    ) => {
      setPreviewSuggestions(prev => {
        const current = prev[index]
        if (!current || current.vacationDays.length === 0) return prev
        const firstVac = current.vacationDays[0]
        const lastVac = current.vacationDays[current.vacationDays.length - 1]
        let nextStart = firstVac
        let nextEnd = lastVac

        if (mode === 'resize-start') {
          nextStart = targetDateKey <= lastVac ? targetDateKey : lastVac
        } else if (mode === 'resize-end') {
          nextEnd = targetDateKey >= firstVac ? targetDateKey : firstVac
        } else {
          const delta = differenceInCalendarDays(parseISO(targetDateKey), parseISO(anchorDateKey))
          if (delta === 0) return prev
          nextStart = shiftIsoDate(firstVac, delta, year)
          nextEnd = shiftIsoDate(lastVac, delta, year)
        }

        const recalculated = recalculateSuggestionBlock(
          year,
          nextStart,
          nextEnd,
          combinedPublicHolidays,
          schoolHolidays,
          vacationDateSet,
          {
            halfDaysChristmas,
            countWeekendsAsVacation,
            workDays,
            overwrite: previewOverwrite,
          },
          current,
        )
        if (!recalculated) return prev
        return prev.map((b, i) => (i === index ? recalculated : b))
      })
    },
    [year, combinedPublicHolidays, schoolHolidays, vacationDateSet, halfDaysChristmas, countWeekendsAsVacation, workDays, previewOverwrite],
  )

  const handleNudgePreviewBlock = (index: number, mode: 'move' | 'start' | 'end', deltaDays: number) => {
    const current = previewSuggestions[index]
    if (!current || current.vacationDays.length === 0) return
    const firstVac = current.vacationDays[0]
    const lastVac = current.vacationDays[current.vacationDays.length - 1]
    const nextStart = mode === 'move' || mode === 'start' ? shiftIsoDate(firstVac, deltaDays, year) : firstVac
    const nextEnd = mode === 'move' || mode === 'end' ? shiftIsoDate(lastVac, deltaDays, year) : lastVac
    if (nextStart > nextEnd) return
    const recalculated = recalculateSuggestionBlock(
      year,
      nextStart,
      nextEnd,
      combinedPublicHolidays,
      schoolHolidays,
      vacationDateSet,
      {
        halfDaysChristmas,
        countWeekendsAsVacation,
        workDays,
        overwrite: previewOverwrite,
      },
      current,
    )
    if (recalculated) {
      setPreviewSuggestions(prev => prev.map((b, i) => (i === index ? recalculated : b)))
    }
  }

  // Build map of dateKey -> shared plan entries from visible overlays (when not in edit mode for that same token)
  const sharedOverlayMap = useMemo(() => {
    const map = new Map<string, SharedDayItem[]>()
    for (const overlay of sharedOverlays) {
      if (!overlay.enabled) continue
      if (activeCollab && collabMode === 'edit' && overlay.token === activeCollab.token) continue
      const entryDates = new Set<string>()
      for (const e of overlay.entries) {
        const key = e.date.slice(0, 10)
        entryDates.add(key)
        const list = map.get(key) ?? []
        list.push({ label: overlay.label, color: overlay.color, type: e.type, title: e.title ?? undefined })
        map.set(key, list)
      }
      // Different workweek (e.g. partner Mo–Do, viewer Mo–Fr): mark the partner's regular off-days.
      const overlayWorkDays = overlay.workDays?.length ? overlay.workDays : DEFAULT_WORK_DAYS
      const differs = overlayWorkDays.length !== workDays.length || overlayWorkDays.some(d => !workDays.includes(d))
      if (!differs) continue
      const label = formatWorkDaysLabel(overlayWorkDays, language)
      for (const day of eachDayOfInterval({ start: new Date(year, 0, 1), end: new Date(year, 11, 31) })) {
        const key = format(day, 'yyyy-MM-dd')
        if (entryDates.has(key) || !isOffDayKey(key, overlayWorkDays) || isOffDayKey(key, workDays)) continue
        const list = map.get(key) ?? []
        list.push({ label: overlay.label, color: overlay.color, type: 'off_day', title: label })
        map.set(key, list)
      }
    }
    return map
  }, [sharedOverlays, activeCollab, collabMode, workDays, year, language])

  const activeDayInfo = useMemo(() => {
    if (!activeDayKey) return null

    const date = parseISO(activeDayKey)
    const vacation = entries.find(e => e.type === 'vacation' && e.date.split('T')[0] === activeDayKey)
    const gleittag = entries.find(e => e.type === 'gleittag' && e.date.split('T')[0] === activeDayKey)
    const special = entries.find(e => e.type === 'special' && e.date.split('T')[0] === activeDayKey)
    const note = entries.find(e => e.type === 'note' && e.date.split('T')[0] === activeDayKey)
    const entry = vacation ?? gleittag ?? special ?? note
    const publicHoliday = getHolidayForDate(combinedPublicHolidays, date)
    const schoolHoliday = getHolidayForDate(schoolHolidays, date)
    const bridgeDayInfo = bridgeDayMap.get(activeDayKey)
    const sharedItems = sharedOverlayMap.get(activeDayKey)

    const previewIndex = previewSuggestions.findIndex(block =>
      block.startDate && block.endDate && activeDayKey >= block.startDate && activeDayKey <= block.endDate,
    )
    const matchedPreview = previewIndex >= 0 ? previewSuggestions[previewIndex] : undefined
    const firstVac = matchedPreview?.vacationDays[0]
    const lastVac = matchedPreview?.vacationDays[matchedPreview.vacationDays.length - 1]
    const suggestionPreview = matchedPreview
      ? {
          blockIndex: previewIndex,
          label: matchedPreview.label,
          isVacationDay: matchedPreview.vacationDays.includes(activeDayKey),
          isFirstVacationDay: activeDayKey === firstVac,
          isLastVacationDay: activeDayKey === lastVac,
          isSelectedBlock: previewIndex === selectedPreviewIndex,
          cost: matchedPreview.cost,
          freeDaysGained: matchedPreview.freeDaysGained,
          efficiency: matchedPreview.efficiency,
        }
      : undefined

    const day: DayInfo = {
      date,
      comparisonStates: showHeatmap ? comparison.holidays.flatMap((holidays, i) => getHolidayForDate(holidays, date) ? [regionName(compareSubdivisions[i])] : []) : [],
      publicHoliday: publicHoliday ? getHolidayName(publicHoliday, language) : undefined,
      isPublicHolidayRegional: Boolean(publicHoliday && !publicHoliday.nationwide),
      schoolHoliday: schoolHoliday ? getHolidayName(schoolHoliday, language) : undefined,
      isBridgeDay: showBridgeDays && bridgeDaySet.has(activeDayKey),
      bridgeDayInfo,
      entry,
      noteEntry: note,
      sharedItems,
      suggestionPreview,
    }

    return day
  }, [activeDayKey, entries, combinedPublicHolidays, schoolHolidays, bridgeDayMap, bridgeDaySet, showBridgeDays, showHeatmap, comparison.holidays, compareSubdivisions, regionName, sharedOverlayMap, previewSuggestions, selectedPreviewIndex, language])

  const plannedMonthsSet = useMemo(() => {
    const set = new Set<string>()
    for (const e of entries) {
      if (e.date.startsWith(`${year}-`)) {
        set.add(e.date.slice(0, 7))
      }
    }
    return set
  }, [entries, year])

  const handleRangeStep = useCallback((dateKey: string) => {
    if (!rangeAnchorKey) {
      setRangeAnchorKey(dateKey)
      setActiveDayKey(null)
      return
    }
    if (rangeAnchorKey === dateKey) {
      handleToggle(parseISO(dateKey), selectedType)
      setRangeAnchorKey(null)
      return
    }
    handleSelectRange(rangeAnchorKey, dateKey, selectedType)
    setRangeAnchorKey(null)
  }, [rangeAnchorKey, handleToggle, selectedType, handleSelectRange])

  const scrollToMonth = useCallback((targetYear: number, monthIndex: number) => {
    const mm = String(monthIndex + 1).padStart(2, '0')
    if (targetYear !== year) {
      handleYearChange(targetYear)
      window.setTimeout(() => {
        document.getElementById(`month-${targetYear}-${mm}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }, 120)
      return
    }
    document.getElementById(`month-${targetYear}-${mm}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [year, handleYearChange])

  const effectiveInteractionMode: CalendarInteractionMode = isCompactViewport ? mobileMode : 'auto'

  useEffect(() => {
    setMobileNoteDraft(activeDayInfo?.noteEntry?.title ?? '')
    setMobileEntryTitleDraft(activeDayInfo?.entry && activeDayInfo.entry.type !== 'note' ? (activeDayInfo.entry.title ?? '') : '')
  }, [activeDayKey, activeDayInfo?.noteEntry?.title, activeDayInfo?.entry])

  const handleUpdateEntryTitles = useCallback((dates: string[], type: EntryType, title: string | null) => {
    if (dates.length === 0) return
    const normalizedTitle = title?.trim() || null
    const dateSet = new Set(dates.map(d => d.slice(0, 10)))
    recordUndo()
    if (isLoggedIn) {
      updateTitlesMutation?.mutate({ dates: [...dateSet], type, title: normalizedTitle })
    } else {
      updateLocalEntries(current =>
        current.map(e =>
          e.type === type && dateSet.has(e.date.slice(0, 10))
            ? { ...e, title: normalizedTitle ?? undefined }
            : e,
        ),
      )
    }
  }, [isLoggedIn, recordUndo, updateLocalEntries, updateTitlesMutation])

  const hasSyncError = profile.isError || entriesError || updatePreferences.isError || addMutation.isError || removeMutation.isError || Boolean(updateTitlesMutation?.isError)
  const isSavingOrLoading = profile.isLoading || entriesLoading || updatePreferences.isPending || addMutation.isPending || removeMutation.isPending || Boolean(updateTitlesMutation?.isPending)

  const activePreviewBlock = previewSuggestions[selectedPreviewIndex] ?? previewSuggestions[0] ?? null
  const previewTotalCost = useMemo(() => previewSuggestions.reduce((s, b) => s + b.cost, 0), [previewSuggestions])
  const previewTotalFree = useMemo(() => previewSuggestions.reduce((s, b) => s + b.freeDaysGained, 0), [previewSuggestions])
  const previewAvgEff = previewTotalCost > 0 ? previewTotalFree / previewTotalCost : 0

  return (
    <div className="min-h-screen bg-background">
      <Header isLoggedIn={isLoggedIn} />

      <SuggestionsPanel
        open={showSuggestions}
        onClose={() => {
          setShowSuggestions(false)
          setSuggestionsInitialPartnerMode(undefined)
        }}
        initialPartnerMode={suggestionsInitialPartnerMode}
        year={year} country={country} subdivision={subdivision} group={region.group}
        remainingDays={vacationDaysTotal - vacationDaysUsed}
        totalDays={vacationDaysTotal}
        halfDaysChristmas={halfDaysChristmas}
        countWeekendsAsVacation={countWeekendsAsVacation}
        workDays={workDays}
        publicHolidays={combinedPublicHolidays}
        schoolHolidays={schoolHolidays}
        existingVacationDates={existingVacationDates}
        noteDates={existingNoteDates}
        partnerOverlays={sharedOverlays}
        sharedPlanSummaries={sharedPlanSummaries}
        onApply={handleApplySuggestions}
        onApplyPartner={handleApplyPartnerSuggestions}
        onRemove={handleRemoveSuggestion}
        onOpenCalendarPreview={(blocks, overwrite) => {
          setPreviewSuggestions(blocks)
          setPreviewOverwrite(overwrite)
          setSelectedPreviewIndex(0)
          setShowSuggestions(false)
        }}
        busy={importBusy || addMutation.isPending || removeMutation.isPending}
      />

      <ScorecardDialog
        open={showScorecardDialog}
        onClose={() => setShowScorecardDialog(false)}
        regionLabel={activeRegionLabel}
        workDaysLabel={formatWorkDaysLabel(workDays, language)}
        scorecard={scorecard}
        onOpenSuggestions={() => setShowSuggestions(true)}
      />

      <ApprovalSheetDialog
        open={showApprovalSheetDialog}
        onOpenChange={setShowApprovalSheetDialog}
        year={year}
        regionLabel={activeRegionLabel}
        workDaysLabel={formatWorkDaysLabel(workDays, language)}
        scorecard={scorecard}
        carryoverDays={carryoverDaysTotal}
        entries={entries}
        config={config?.approvalSheetConfig}
        isLoggedIn={isLoggedIn}
        onSaveConfig={next => updateConfig({ approvalSheetConfig: next })}
        onTriggerPrint={() => triggerPrint('request')}
      />

      <VacationNamesDialog
        open={showRenameDialog}
        onOpenChange={setShowRenameDialog}
        year={year}
        entries={entries}
        workDays={workDays}
        onSaveBlockTitle={handleUpdateEntryTitles}
      />

      <ClipboardExportDialog
        open={showClipboardDialog}
        onClose={() => setShowClipboardDialog(false)}
        entries={entries}
        year={year}
        vacationDaysUsed={vacationDaysUsed}
        vacationDaysTotal={vacationDaysTotal}
        workDays={workDays}
      />

      <ShareDialog
        open={showShareDialog}
        initialTab={shareDialogTab}
        onClose={() => setShowShareDialog(false)}
        isLoggedIn={isLoggedIn}
        country={country}
        subdivision={subdivision}
        workDays={workDays}
        vacationDaysTotal={vacationDaysTotal}
        preferences={isLoggedIn ? (prefs as Record<string, unknown>) : ((config ?? {}) as unknown as Record<string, unknown>)}
        entries={entries}
        overlays={sharedOverlays}
        sharedPlanSummaries={sharedPlanSummaries}
        onRefreshOverlays={() => refreshLiveOverlays()}
        onGuestShareCreated={() => setGuestShareVersion(v => v + 1)}
        onToggleOverlay={(id, enabled) =>
          saveSharedOverlays(sharedOverlays.map(o => (o.id === id ? { ...o, enabled } : o)))
        }
        onChangeOverlayColor={(id, color) =>
          saveSharedOverlays(sharedOverlays.map(o => (o.id === id ? { ...o, color } : o)))
        }
        onRemoveOverlay={id => {
          const removed = sharedOverlays.find(o => o.id === id)
          if (removed?.token && activeCollab?.token === removed.token) {
            setActiveCollab(null)
            setCollabMode('overlay')
          }
          saveSharedOverlays(sharedOverlays.filter(o => o.id !== id))
        }}
        onAddOverlayByLink={handleAddOverlayByLink}
        activeCollabToken={activeCollab && collabMode === 'edit' ? activeCollab.token : null}
        onSelectCollabToken={token => {
          if (!token) {
            setCollabMode('overlay')
            return
          }
          const match = sharedOverlays.find(o => o.token === token && o.permission === 'edit')
          if (match) {
            setActiveCollab({
              token,
              label: match.label,
              ownerName: match.ownerName ?? match.label,
              entries: match.entries,
            })
            setCollabMode('edit')
          }
        }}
      />

      <SubscribeDialog
        open={showSubscribeDialog}
        onClose={() => setShowSubscribeDialog(false)}
        isLoggedIn={isLoggedIn}
        year={year}
        entries={entries}
        sharedOverlays={sharedOverlays}
        locationReady={locationReady}
        regionLabel={subdivision ? regionName(subdivision) : country}
      />

      <main className="container space-y-3 sm:space-y-4 py-2.5 sm:py-4 pb-24 md:pb-4">
        <h1 className="sr-only">
          {t(`Urlaubsplaner ${year} – Brückentage, Schulferien & Optimale Urlaubsplanung`, `Vacation Planner ${year} – Bridge Days, School Holidays & Smart Planning`)}
        </h1>
        {/* Guest Welcome & Quick Actions Bar */}
        {!isLoggedIn && (
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3 rounded-xl border border-blue-200/80 bg-blue-50/80 dark:border-blue-900/50 dark:bg-blue-950/30 px-3 py-2 sm:px-3.5 sm:py-2.5 text-xs sm:text-sm text-blue-900 dark:text-blue-100 print:hidden">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 sm:mt-0 text-blue-600 dark:text-blue-400" />
              <span className="leading-snug">
                <span className="sm:hidden">
                  {t('Lokal gespeichert.', 'Saved locally.')}{' '}
                  <a href="/login" className="underline font-semibold hover:text-blue-700 dark:hover:text-blue-300">
                    {t('Anmelden', 'Sign in')}
                  </a>{' '}
                  {t('für Sync.', 'to sync.')}
                </span>
                <span className="hidden sm:inline">
                  {t('Dein Plan wird automatisch', 'Your plan is automatically')} <strong>{t('auf diesem Gerät gespeichert', 'saved on this device')}</strong>.{' '}
                  <a href="/login" className="underline font-semibold hover:text-blue-700 dark:hover:text-blue-300">
                    {t('Kostenlos anmelden', 'Sign in for free')}
                  </a>
                  {t(', um ihn auch am Handy oder anderen PCs zu synchronisieren.', ' to sync it across your phone and other computers.')}
                </span>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                className="h-8 sm:h-7 px-2.5 text-xs bg-background/80"
                onClick={() => { setShareDialogTab('share'); setShowShareDialog(true) }}
              >
                <Share2 className="mr-1.5 h-3.5 w-3.5" />
                <span className="sm:hidden">{t('Teilen', 'Share')}</span>
                <span className="hidden sm:inline">{t('Plan teilen', 'Share plan')}</span>
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="h-8 sm:h-7 px-2.5 text-xs bg-background/80"
                onClick={() => setShowSubscribeDialog(true)}
              >
                <CalendarPlus className="mr-1.5 h-3.5 w-3.5" />
                <span className="sm:hidden">{t('Kalender-Abo', 'Calendar Feed')}</span>
                <span className="hidden sm:inline">{t('In Kalender einbinden', 'Add to calendar')}</span>
              </Button>
            </div>
          </div>
        )}

        {/* Logged-in Friendly Account Status & Optional Guest Plan Import */}
        {isLoggedIn && !hasSyncError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card/70 px-3.5 py-2 text-xs text-muted-foreground print:hidden">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>
                {isSavingOrLoading
                  ? t('Änderungen werden gespeichert…', 'Saving changes…')
                  : t('Alle Änderungen werden automatisch in deinem Konto gespeichert', 'All changes are saved automatically to your account')}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {guestEntriesCount > 0 && !guestImportDismissed && (
                <div className="flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-xs text-foreground">
                  <span>{t(`Lokale Gast-Einträge gefunden (${guestEntriesCount}):`, `Local guest entries found (${guestEntriesCount}):`)}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    disabled={importBusy}
                    onClick={importGuestPlan}
                  >
                    {t('In mein Konto übernehmen', 'Import into account')}
                  </Button>
                  <button
                    type="button"
                    onClick={dismissGuestImport}
                    className="text-muted-foreground hover:text-foreground px-1"
                    title={t('Hinweis ausblenden', 'Dismiss notice')}
                    aria-label={t('Hinweis ausblenden', 'Dismiss notice')}
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => { setShareDialogTab('share'); setShowShareDialog(true) }}
              >
                <Share2 className="mr-1 h-3.5 w-3.5" />
                {t('Teilen', 'Share')}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                onClick={() => setShowSubscribeDialog(true)}
              >
                <CalendarPlus className="mr-1 h-3.5 w-3.5" />
                {t('Google / Apple Kalender', 'Google / Apple Calendar')}
              </Button>
            </div>
          </div>
        )}

        {hasSyncError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            <span>{t('Speichern oder Synchronisieren fehlgeschlagen. Prüfe deine Verbindung und Anmeldung.', 'Saving or syncing failed. Check your connection and login.')}</span>
            <Button variant="outline" size="sm" onClick={() => { profile.refetch(); queryClient.invalidateQueries({ queryKey: ['vacations'] }) }}>
              {t('Neu laden', 'Reload')}
            </Button>
          </div>
        )}

        {/* Unified Shared Plans Control Bar */}
        {(sharedOverlays.length > 0 || activeCollab) && (
          <div
            className={`flex flex-col gap-2 rounded-xl border px-3 py-2.5 text-xs print:hidden ${
              collabMode === 'edit' && activeCollab
                ? 'border-2 border-teal-500/60 bg-teal-50/75 dark:bg-teal-950/35'
                : 'bg-muted/40'
            }`}
          >
            {collabMode === 'edit' && activeCollab && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-500/30 pb-2">
                <div className="flex items-center gap-2 font-medium text-teal-900 dark:text-teal-100">
                  <Edit3 className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                  <span>
                    Bearbeitungsmodus aktiv: Änderungen werden direkt in{' '}
                    <strong>„{activeCollab.label}“</strong> gespeichert
                  </span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  className="h-7 px-2.5 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                  onClick={() => setCollabMode('overlay')}
                >
                  <Eye className="mr-1 h-3.5 w-3.5" />
                  Zurück zu meinem Plan
                </Button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-muted-foreground flex items-center gap-1">
                  <Users className="h-3.5 w-3.5" /> {t('Eingeblendete Pläne:', 'Shared plans:')}
                </span>
                {sharedOverlays.map(overlay => {
                  const isEditingThis = collabMode === 'edit' && activeCollab?.token === overlay.token
                  const canEdit = overlay.permission === 'edit' && Boolean(overlay.token)
                  return (
                    <div
                      key={overlay.id}
                      className={`inline-flex items-center gap-1 rounded-full border p-0.5 transition-opacity ${
                        isEditingThis
                          ? 'border-teal-500 bg-background shadow-xs opacity-100'
                          : overlay.enabled
                            ? 'bg-background shadow-xs opacity-100'
                            : 'bg-background/60 opacity-60'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          saveSharedOverlays(
                            sharedOverlays.map(o => (o.id === overlay.id ? { ...o, enabled: !o.enabled } : o))
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-medium"
                      >
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: overlay.color }} />
                        <span>{overlay.label}</span>
                        <span className="text-[10px] text-muted-foreground">
                          ({overlay.enabled ? t('sichtbar', 'visible') : t('ausgeblendet', 'hidden')})
                        </span>
                      </button>

                      {canEdit && (
                        <div className="inline-flex items-center rounded-full bg-muted/70 p-0.5 text-[11px]" role="group" aria-label={t(`Modus für ${overlay.label}`, `Mode for ${overlay.label}`)}>
                          <button
                            type="button"
                            onClick={() => setCollabMode('overlay')}
                            aria-pressed={!isEditingThis}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium transition-colors ${
                              !isEditingThis
                                ? 'bg-background text-foreground shadow-2xs'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            <span>{t('Vergleichen', 'Compare')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveCollab({
                                token: overlay.token!,
                                label: overlay.label,
                                ownerName: overlay.ownerName ?? overlay.label,
                                entries: overlay.entries,
                              })
                              setCollabMode('edit')
                            }}
                            aria-pressed={isEditingThis}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium transition-colors ${
                              isEditingThis
                                ? 'bg-teal-600 text-white shadow-2xs'
                                : 'text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            <Edit3 className="h-3 w-3" aria-hidden="true" />
                            <span>{t('Bearbeiten', 'Edit')}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
                {entries.length === 0 && collabMode !== 'edit' && (
                  <span className="text-teal-700 dark:text-teal-300 font-medium">
                    {t('· Deinen Plan danebenlegen? Klicke Tage im Kalender an oder starte den Paar-Optimierer:', '· Compare your own plan? Click days on the calendar or run the Partner Optimizer:')}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  className="h-7 px-2.5 text-xs gap-1"
                  onClick={() => {
                    setSuggestionsInitialPartnerMode('plan_both')
                    setShowSuggestions(true)
                  }}
                >
                  <Sparkles className="h-3 w-3 text-teal-600" />
                  {t('Gemeinsam planen', 'Plan together')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => {
                    setShareDialogTab('overlays')
                    setShowShareDialog(true)
                  }}
                >
                  {t('Verwalten', 'Manage')}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Guided 1-Click Partner Welcome Card when opening a shared link */}
        {arrivedViaShareLabel && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-emerald-500/45 bg-emerald-500/10 p-3.5 text-sm print:hidden">
            <div className="space-y-0.5">
              <p className="font-semibold text-foreground">
                👋 Geteilter Urlaubsplan „{arrivedViaShareLabel}“ ist eingeblendet!
              </p>
              <p className="text-xs text-muted-foreground">
                Wähle in einem Klick, wie du deinen Urlaub für {year} danebenlegen oder gemeinsam abstimmen möchtest:
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                className="h-8 text-xs gap-1.5 bg-teal-600 hover:bg-teal-700 text-white"
                onClick={() => {
                  setArrivedViaShareLabel(null)
                  setSuggestionsInitialPartnerMode('align_to_partner')
                  setShowSuggestions(true)
                }}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Meinen Plan passend dazu optimieren
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 text-xs gap-1.5 bg-background"
                onClick={() => {
                  setArrivedViaShareLabel(null)
                  handleViewModeChange('timeline')
                }}
              >
                <BarChart3 className="h-3.5 w-3.5 text-primary" />
                Vergleichs-Timeline &amp; Überschneidungen
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-8 px-2 text-xs"
                onClick={() => setArrivedViaShareLabel(null)}
                aria-label="Willkommenskarte schließen"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {/* Compact Quick-Start & Q4 Next-Year Planning Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/20 bg-gradient-to-r from-primary/5 via-card to-teal-500/5 px-2.5 py-2 sm:px-3 text-xs print:hidden">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 font-semibold text-foreground shrink-0">
              <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span className="hidden sm:inline">{t('Region:', 'Region:')}</span>
            </span>
            {subdivisionsData.length > 0 ? (
              <select
                aria-label={t('Schnellauswahl Bundesland oder Region', 'Quick select state or region')}
                value={subdivision ?? ''}
                onChange={e => updateConfig({ subdivision: e.target.value || undefined, holidayGroup: null })}
                className="h-8 sm:h-7 max-w-[11.5rem] sm:max-w-none rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground"
              >
                <option value="">{country === 'DE' ? t('Bundesland wählen…', 'Select state…') : t('Region wählen…', 'Select region…')}</option>
                {subdivisionsData.map(s => (
                  <option key={s.code} value={s.code}>
                    {localizedName(s.name, s.code, language)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-medium">{activeRegionLabel}</span>
            )}
            {isFourthQuarterCurrentYear && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 font-medium text-emerald-800 dark:text-emerald-200">
                <span>🎯 {t(`Jetzt schon für ${year + 1} vorplanen:`, `Plan ahead for ${year + 1}:`)}</span>
                <button
                  type="button"
                  onClick={() => handleYearChange(year + 1)}
                  className="underline font-semibold hover:text-emerald-600"
                >
                  {t(`Zu ${year + 1} wechseln`, `Switch to ${year + 1}`)}
                </button>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex flex-wrap items-center rounded-lg border bg-background p-0.5" role="group" aria-label={t('Ansicht wechseln', 'Switch view')}>
              {(
                [
                  { id: 'grid', label: t('Jahresgitter', 'Year Grid'), shortLabel: t('Gitter', 'Grid'), title: t('12 Monate als kompaktes Kalender-Gitter', '12 months as compact calendar grid'), icon: CalendarDays },
                  { id: 'company', label: t('Betriebskalender', 'Company Calendar'), shortLabel: t('Betrieb', 'Company'), title: t('Klassischer Betriebskalender (12 × 31 Matrix mit KW & Arbeitstagen)', 'Classic company calendar (12 × 31 matrix with week numbers & workdays)'), icon: Table2 },
                  { id: 'linear', label: t('Monatszeilen', 'Month Rows'), shortLabel: t('Zeilen', 'Rows'), title: t('12 horizontale Monatszeilen für lange Urlaubsblöcke', '12 horizontal month rows for multi-week leave blocks'), icon: Rows3 },
                  { id: 'quarter', label: t('Quartal', 'Quarter'), shortLabel: t('Quartal', 'Quarter'), title: t('Fokussierte Quartalsansicht (3 Monate)', 'Focused quarterly view (3 months)'), icon: CalendarRange },
                  { id: 'timeline', label: t('Timeline', 'Timeline'), shortLabel: t('Timeline', 'Timeline'), title: t('Vergleichs-Timeline & Ferien-Check', 'Comparison Timeline & Holiday Check'), icon: BarChart3 },
                ] as const
              ).map(opt => {
                const Icon = opt.icon
                const active = viewMode === opt.id
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleViewModeChange(opt.id)}
                    aria-pressed={active}
                    title={opt.title}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-primary text-primary-foreground shadow-2xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="sm:hidden">{opt.shortLabel}</span>
                    <span className="hidden sm:inline">{opt.label}</span>
                  </button>
                )
              })}
            </div>
            {isFourthQuarterCurrentYear && (
              <Button
                type="button"
                size="sm"
                className="h-8 sm:h-7 px-2.5 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                onClick={() => {
                  handleYearChange(year + 1)
                  setShowSuggestions(true)
                }}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {t(`${year + 1} optimal planen`, `Plan ${year + 1} optimally`)}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 sm:h-7 px-2 sm:px-2.5 text-xs gap-1"
              onClick={() => setShowApprovalSheetDialog(true)}
            >
              <StickyNote className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span className="sm:hidden">{t('Antrag', 'Request')}</span>
              <span className="hidden sm:inline">{t('Urlaubsantrag (Vorschau & PDF)', 'Leave Request (Preview & PDF)')}</span>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 sm:h-7 px-2 sm:px-2.5 text-xs gap-1"
              onClick={() => setShowScorecardDialog(true)}
            >
              <Trophy className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
              <span className="sm:hidden">{t(`Score (${scorecard.totalFreeDaysInBlocks}T)`, `Score (${scorecard.totalFreeDaysInBlocks}d)`)}</span>
              <span className="hidden sm:inline">{t(`Urlaubs-Score (${scorecard.totalFreeDaysInBlocks}T frei)`, `Vacation Score (${scorecard.totalFreeDaysInBlocks}d off)`)}</span>
            </Button>
          </div>
        </div>

        {syncMessage && (
          <div role="status" className="flex items-center justify-between rounded-lg border bg-card p-3 text-sm">
            <span>{syncMessage}</span>
            <button
              type="button"
              onClick={() => setSyncMessage('')}
              className="text-muted-foreground hover:text-foreground"
              aria-label={t('Meldung schließen', 'Close message')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {(schoolLoading || comparison.isLoading) && <p role="status" className="text-sm text-muted-foreground">{t('Schulferien werden geladen…', 'Loading school holidays…')}</p>}
        {locationReady && showSchoolHolidays && !schoolLoading && !schoolError && schoolHolidays.length === 0 && <p role="status" className="text-sm text-muted-foreground">{country === 'DE' ? t('Für dieses Bundesland und Jahr sind noch keine Schulferien verfügbar.', 'No school holidays are available yet for this state and year.') : t('Für diese Region und Jahr sind noch keine Schulferien verfügbar.', 'No school holidays are available yet for this region and year.')}</p>}
        {showSchoolHolidays && region.ambiguous && <p role="status" className="text-sm text-muted-foreground">{t('Hier gelten mehrere Ferienregionen. Wähle deine Ferienregion, damit nur deine Schulferien angezeigt werden.', 'Multiple school holiday regions apply here. Select yours so only your school holidays are shown.')}</p>}
        {!locationReady && <p className="text-sm text-muted-foreground">{country === 'DE' ? t('Wähle dein Bundesland, um Feiertage und Schulferien zu laden.', 'Select your state to load public and school holidays.') : t('Wähle deine Region oder Ferienregion, um Feiertage und Schulferien zu laden.', 'Select your region to load public and school holidays.')}</p>}
        {showHeatmap && <p className="text-sm text-muted-foreground">{t('Ferienvergleich:', 'Holiday comparison:')} {country === 'DE' && compareSubdivisions.length === 16 ? t('Alle 16 Bundesländer', 'All 16 German states') : compareSubdivisions.length ? compareSubdivisions.map(regionName).join(', ') : t('Wähle Vergleichsregionen aus.', 'Select comparison regions.')}</p>}

        <SettingsPanel
          country={country}
          onCountryChange={(code) => { if (code !== country) updateConfig(countryChangePatch(code)) }}
          subdivisions={subdivisionsData}
          subdivision={subdivision}
          onSubdivisionChange={(code) => updateConfig({ subdivision: code, holidayGroup: null })}
          groups={region.candidates}
          holidayGroup={region.group}
          onHolidayGroupChange={(code) => updateConfig({ holidayGroup: code })}
          compareOptions={compareOptions}
          compareSubdivisions={compareSubdivisions}
          onCompareChange={(codes) => updateConfig({ compareSubdivisions: codes, showHeatmap: codes.length > 0 })}
          defaultCompareSelection={defaultComparisonSelection(subdivisionsData, groupsData)}
          countries={countriesData}
          selectedCountries={selectedCountries}
          onCountriesChange={(codes) => updateConfig({ selectedCountries: codes })}
          vacationDaysTotal={baseVacationDaysTotal}
          onVacationDaysChange={(n) => updateConfig({ vacationDaysPerYear: { [year]: n } })}
          carryoverDaysTotal={carryoverDaysTotal}
          onCarryoverDaysChange={(n) => updateConfig({ carryoverDaysPerYear: { [year]: n } })}
          carryoverExpiringDays={carryoverSummary.expiringAfterMarch31}
          workDays={workDays}
          onWorkDaysChange={(days) => updateConfig({ workDays: days })}
          halfDaysChristmas={halfDaysChristmas}
          onHalfDaysChange={(v) => updateConfig({ halfDaysChristmas: v })}
          vacationDaysUsed={vacationDaysUsed}
          gleittageCount={gleittageCount}
          flex={flex}
          flexHoursPerDay={config?.flexHoursPerDay ?? 8}
          onFlexUnitChange={(unit) => updateConfig({ flexUnit: unit })}
          onFlexHoursPerDayChange={(hours) => updateConfig({ flexHoursPerDay: hours })}
          onFlexBudgetChange={(amount) => updateConfig({ flexBudgetPerYear: { [year]: amount } })}
          remainingWorkDays={remainingWorkDays}
          defaultNoteText={defaultNoteText}
          onDefaultNoteTextChange={setDefaultNoteText}
          apiError={home.isError || holidaysError || schoolError || comparison.isError}
          onRetryApi={handleRetryApi}
          onOpenSubscribe={() => setShowSubscribeDialog(true)}
          onOpenShare={() => { setShareDialogTab('share'); setShowShareDialog(true) }}
          onOpenApprovalSheet={() => setShowApprovalSheetDialog(true)}
        />

        <Toolbar
          year={year} onYearChange={handleYearChange}
          workDays={workDays}
          selectedType={selectedType} onTypeChange={setSelectedType}
          showHeatmap={showHeatmap} onToggleHeatmap={(v) => updateConfig({ showHeatmap: v })}
          showPublicHolidays={showPublicHolidays} onTogglePublicHolidays={(v) => updateConfig({ showPublicHolidays: v })}
          showSchoolHolidays={showSchoolHolidays} onToggleSchoolHolidays={(v) => updateConfig({ showSchoolHolidays: v })}
          showBridgeDays={showBridgeDays} onToggleBridgeDays={(v) => updateConfig({ showBridgeDays: v })}
          vacationDaysUsed={vacationDaysUsed} vacationDaysTotal={vacationDaysTotal}
          workDaysLabel={!isStandardFiveDayWeek(workDays) ? formatWorkDaysLabel(workDays) : undefined}
          sharedPlanSummaries={sharedPlanSummaries.filter(s => sharedOverlays.find(o => o.id === s.id)?.enabled)}
          flex={flex} remainingWorkDays={remainingWorkDays}
          canUndo={canUndo}
          onUndo={() => void handleUndo()}
          entries={entries} holidayDates={holidayDates} preferences={isLoggedIn ? (prefs as Record<string, unknown>) : ((config ?? {}) as unknown as Record<string, unknown>)}
          localConfig={isLoggedIn ? null : config}
          onOpenSuggestions={() => setShowSuggestions(true)}
          onOpenRename={() => setShowRenameDialog(true)}
          onOpenClipboardExport={() => setShowClipboardDialog(true)}
          onOpenShare={() => { setShareDialogTab('share'); setShowShareDialog(true) }}
          onOpenSubscribe={() => setShowSubscribeDialog(true)}
          onOpenScorecard={() => setShowScorecardDialog(true)}
          onPrintCalendar={() => triggerPrint('calendar')}
          onPrintRequestSheet={() => setShowApprovalSheetDialog(true)}
          onImport={handleImport}
          onImportConfig={handleImportConfig}
          onReset={handleReset}
        />

                {/* Interactive Calendar Suggestion Preview & Live Drag Bar */}
        {previewSuggestions.length > 0 && (
          <div className="sticky top-[3.25rem] sm:top-14 z-40 rounded-xl border-2 border-teal-500/70 bg-card/95 p-2.5 sm:p-3 shadow-lg backdrop-blur space-y-2 sm:space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <Badge className="bg-teal-600 text-white hover:bg-teal-600">
                  <Sparkles className="mr-1 h-3 w-3" />
                  <span className="sm:hidden">{t('Vorschau', 'Preview')}</span>
                  <span className="hidden sm:inline">{t('Interaktive Kalender-Vorschau', 'Interactive Calendar Preview')}</span>
                </Badge>
                <span className="font-medium">
                  <span className="hidden sm:inline">{t('Gesamt:', 'Total:')} </span>
                  <strong>{formatDays(previewTotalCost, language)} {t('UT', 'd')}</strong> →{' '}
                  <strong className="text-teal-600 dark:text-teal-400">{previewTotalFree} {t('freie Tage', 'days off')}</strong>{' '}
                  <span className="hidden sm:inline">(Ø {previewAvgEff.toFixed(1)}x {t('Effizienz', 'efficiency')})</span>
                </span>
                <span className="hidden lg:inline text-muted-foreground">
                  · {t('Ziehe ◀ / ▶ an den Enden im Kalender zum Kürzen/Verlängern oder ziehe die Mitte zum Verschieben!', 'Drag ◀ / ▶ on ends to resize or drag the middle to move!')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 sm:h-7 px-2 text-xs md:hidden"
                  onClick={() => setMobilePreviewExpanded(v => !v)}
                >
                  {mobilePreviewExpanded ? t('Weniger ▲', 'Less ▲') : t('Details ▼', 'Details ▼')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 sm:h-7 px-2 text-xs"
                  onClick={() => setShowSuggestions(true)}
                >
                  <SlidersHorizontal className="mr-1 h-3.5 w-3.5" />
                  {t('Optionen', 'Options')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="h-8 sm:h-7 px-2.5 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                  onClick={() => {
                    const allDates = [...new Set(previewSuggestions.flatMap(s => s.vacationDays))]
                    handleApplySuggestions(allDates, 'vacation', previewOverwrite)
                    setPreviewSuggestions([])
                  }}
                >
                  <Check className="mr-1 h-3.5 w-3.5" />
                  {t(`Alle ${previewSuggestions.length} übernehmen`, `Apply all ${previewSuggestions.length}`)}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 sm:h-7 px-2 text-xs"
                  onClick={() => setPreviewSuggestions([])}
                >
                  <X className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{t('Beenden', 'Close')}</span>
                </Button>
              </div>
            </div>

            {/* Block Selector Pills */}
            <div className={`${mobilePreviewExpanded ? 'flex' : 'hidden'} md:flex mobile-scroller items-center gap-1.5 overflow-x-auto border-t pt-2 md:flex-wrap`}>
              {previewSuggestions.map((b, idx) => {
                const active = idx === selectedPreviewIndex
                return (
                  <button
                    key={b.id ?? idx}
                    type="button"
                    onClick={() => setSelectedPreviewIndex(idx)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 sm:py-1 transition-colors ${
                      active
                        ? 'border-teal-600 bg-teal-600/15 font-semibold text-teal-800 dark:text-teal-200 ring-1 ring-teal-500'
                        : 'bg-background hover:bg-muted'
                    }`}
                  >
                    <span>{b.label}</span>
                    <span className="text-[10px] text-muted-foreground">
                      ({formatDays(b.cost, language)} {t('UT', 'd')} → {b.freeDaysGained}{t('T', 'd')} · {b.efficiency.toFixed(1)}x)
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Active Block Live Inspector & Controls */}
            {activePreviewBlock && (
              <div className={`${mobilePreviewExpanded ? 'flex' : 'hidden'} md:flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-2.5 py-2 sm:px-3`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-teal-700 dark:text-teal-300">
                    {activePreviewBlock.label}:
                  </span>
                  <span>
                    {format(parseISO(activePreviewBlock.startDate), language === 'en' ? 'yyyy-MM-dd' : 'dd.MM.yyyy')} – {format(parseISO(activePreviewBlock.endDate), language === 'en' ? 'yyyy-MM-dd' : 'dd.MM.yyyy')}
                  </span>
                  <Badge variant="secondary" className="text-[11px]">
                    {formatDays(activePreviewBlock.cost, language)} {t('Urlaubstage', 'vacation days')} → {activePreviewBlock.freeDaysGained} {t('Tage frei', 'days off')} ({activePreviewBlock.efficiency.toFixed(1)}x)
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex items-center rounded border bg-background px-1 py-0.5 gap-0.5">
                    <span className="text-muted-foreground px-1">{t('Start:', 'Start:')}</span>
                    <button type="button" onClick={() => handleNudgePreviewBlock(selectedPreviewIndex, 'start', -1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-muted rounded px-1.5 font-bold">{t('−1T', '−1d')}</button>
                    <button type="button" onClick={() => handleNudgePreviewBlock(selectedPreviewIndex, 'start', 1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-muted rounded px-1.5 font-bold">{t('+1T', '+1d')}</button>
                  </div>
                  <div className="inline-flex items-center rounded border bg-background px-1 py-0.5 gap-0.5">
                    <button type="button" onClick={() => handleNudgePreviewBlock(selectedPreviewIndex, 'move', -1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-muted rounded px-1.5 flex items-center justify-center" aria-label={t('Block 1 Tag vor', 'Move block 1 day earlier')}><ChevronLeft className="h-3.5 w-3.5" /></button>
                    <span className="text-muted-foreground px-1">{t('Verschieben', 'Move')}</span>
                    <button type="button" onClick={() => handleNudgePreviewBlock(selectedPreviewIndex, 'move', 1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-muted rounded px-1.5 flex items-center justify-center" aria-label={t('Block 1 Tag zurück', 'Move block 1 day later')}><ChevronRight className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="inline-flex items-center rounded border bg-background px-1 py-0.5 gap-0.5">
                    <span className="text-muted-foreground px-1">{t('Ende:', 'End:')}</span>
                    <button type="button" onClick={() => handleNudgePreviewBlock(selectedPreviewIndex, 'end', -1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-muted rounded px-1.5 font-bold">{t('−1T', '−1d')}</button>
                    <button type="button" onClick={() => handleNudgePreviewBlock(selectedPreviewIndex, 'end', 1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-muted rounded px-1.5 font-bold">{t('+1T', '+1d')}</button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 px-2.5 text-xs bg-teal-600 hover:bg-teal-700 text-white"
                    onClick={() => {
                      handleApplySuggestions(activePreviewBlock.vacationDays, 'vacation', false)
                      setPreviewSuggestions(prev => prev.filter((_, i) => i !== selectedPreviewIndex))
                      setSelectedPreviewIndex(0)
                    }}
                  >
                    <Check className="mr-1 h-3.5 w-3.5" />
                    {t('Übernehmen', 'Apply')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    onClick={() => {
                      setPreviewSuggestions(prev => prev.filter((_, i) => i !== selectedPreviewIndex))
                      setSelectedPreviewIndex(0)
                    }}
                  >
                    <X className="mr-1 h-3.5 w-3.5" />
                    {t('Verwerfen', 'Discard')}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <PrintSummaryHeader
          year={year}
          regionLabel={activeRegionLabel}
          workDaysLabel={formatWorkDaysLabel(workDays)}
          scorecard={scorecard}
          carryoverDays={carryoverDaysTotal}
          entries={entries}
          approvalConfig={config?.approvalSheetConfig}
          mode={printMode}
        />

        {entriesLoading ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 print:hidden">
            {Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="h-48 rounded-lg bg-muted animate-pulse" />
            ))}
          </div>
        ) : viewMode === 'timeline' ? (
          <div className="print:hidden">
            <ComparisonTimeline
              year={year}
              todayKey={todayKey}
              entries={entries}
              workDays={workDays}
              publicHolidays={combinedPublicHolidays}
              schoolHolidays={schoolHolidays}
              homeRegionLabel={activeRegionLabel}
              compareHolidays={comparison.holidays}
              compareLabels={compareSubdivisions.map(code => localizedName(subdivisionsData.find((s: { code: string }) => s.code === code)?.name, code, language))}
              overlays={sharedOverlays}
              selectedType={selectedType}
              onToggle={handleToggle}
              onOpenSuggestions={() => setShowSuggestions(true)}
            />
          </div>
        ) : viewMode === 'company' ? (
          <div className={printMode === 'request' ? 'print:hidden' : ''}>
            <CompanyCalendarView
              year={year}
              todayKey={todayKey}
              entries={entries}
              publicHolidays={combinedPublicHolidays}
              schoolHolidays={schoolHolidays}
              workDays={workDays}
              halfDaysChristmas={halfDaysChristmas}
              countWeekendsAsVacation={countWeekendsAsVacation}
              regionLabel={activeRegionLabel}
              compareHolidays={comparison.holidays}
              compareLabels={compareSubdivisions.map(code => localizedName(subdivisionsData.find((s: { code: string }) => s.code === code)?.name, code, language))}
              showHeatmap={showHeatmap}
              showPublicHolidays={showPublicHolidays}
              showSchoolHolidays={showSchoolHolidays}
              bridgeDaySet={bridgeDaySet}
              bridgeDayMap={bridgeDayMap}
              showBridgeDays={showBridgeDays}
              overBudgetDates={overBudgetDates}
              overlays={sharedOverlays}
              previewSuggestions={previewSuggestions}
              selectedPreviewIndex={selectedPreviewIndex}
              onSelectPreviewBlock={setSelectedPreviewIndex}
              onDragPreviewBlock={handleDragPreviewBlock}
              onToggle={handleToggle}
              onSelectRange={handleSelectRange}
              selectedType={selectedType}
              onHover={setHoveredDay}
              onSelectDate={(date) => setActiveDayKey(getDateKey(date))}
              selectedDayKey={activeDayKey}
              rangeAnchorKey={rangeAnchorKey}
              interactionMode={effectiveInteractionMode}
              onRangeStep={handleRangeStep}
            />
          </div>
        ) : viewMode === 'linear' ? (
          <div className={printMode === 'request' ? 'print:hidden' : ''}>
            <LinearYearView
              year={year}
              todayKey={todayKey}
              entries={entries}
              publicHolidays={combinedPublicHolidays}
              schoolHolidays={schoolHolidays}
              workDays={workDays}
              halfDaysChristmas={halfDaysChristmas}
              countWeekendsAsVacation={countWeekendsAsVacation}
              compareHolidays={comparison.holidays}
              compareLabels={compareSubdivisions.map(code => localizedName(subdivisionsData.find((s: { code: string }) => s.code === code)?.name, code, language))}
              showHeatmap={showHeatmap}
              showPublicHolidays={showPublicHolidays}
              showSchoolHolidays={showSchoolHolidays}
              bridgeDaySet={bridgeDaySet}
              bridgeDayMap={bridgeDayMap}
              showBridgeDays={showBridgeDays}
              overBudgetDates={overBudgetDates}
              overlays={sharedOverlays}
              previewSuggestions={previewSuggestions}
              selectedPreviewIndex={selectedPreviewIndex}
              onSelectPreviewBlock={setSelectedPreviewIndex}
              onDragPreviewBlock={handleDragPreviewBlock}
              onToggle={handleToggle}
              onSelectRange={handleSelectRange}
              selectedType={selectedType}
              onHover={setHoveredDay}
              onSelectDate={(date) => setActiveDayKey(getDateKey(date))}
              selectedDayKey={activeDayKey}
              rangeAnchorKey={rangeAnchorKey}
              interactionMode={effectiveInteractionMode}
              onRangeStep={handleRangeStep}
            />
          </div>
        ) : viewMode === 'quarter' ? (
          <div className={printMode === 'request' ? 'print:hidden' : ''}>
            <QuarterView
              year={year}
              todayKey={todayKey}
              entries={entries}
              publicHolidays={combinedPublicHolidays}
              schoolHolidays={schoolHolidays}
              workDays={workDays}
              halfDaysChristmas={halfDaysChristmas}
              countWeekendsAsVacation={countWeekendsAsVacation}
              compareHolidays={comparison.holidays}
              compareLabels={compareSubdivisions.map(code => localizedName(subdivisionsData.find((s: { code: string }) => s.code === code)?.name, code, language))}
              showHeatmap={showHeatmap}
              showPublicHolidays={showPublicHolidays}
              showSchoolHolidays={showSchoolHolidays}
              bridgeDaySet={bridgeDaySet}
              bridgeDayMap={bridgeDayMap}
              showBridgeDays={showBridgeDays}
              showOtherMonthDays={showOtherMonthDays}
              overBudgetDates={overBudgetDates}
              overlays={sharedOverlays}
              previewSuggestions={previewSuggestions}
              selectedPreviewIndex={selectedPreviewIndex}
              onSelectPreviewBlock={setSelectedPreviewIndex}
              onDragPreviewBlock={handleDragPreviewBlock}
              onToggle={handleToggle}
              onSelectRange={handleSelectRange}
              selectedType={selectedType}
              onHover={setHoveredDay}
              onSelectDate={(date) => setActiveDayKey(getDateKey(date))}
              selectedDayKey={activeDayKey}
              rangeAnchorKey={rangeAnchorKey}
              interactionMode={effectiveInteractionMode}
              onRangeStep={handleRangeStep}
            />
          </div>
        ) : (
          <div className={printMode === 'request' ? 'print:hidden' : ''}>
            {/* Mobile Month Jump Strip */}
            <div className="md:hidden -mx-1 px-1 pb-2 print:hidden">
              <div className="mobile-scroller flex items-center gap-1.5 overflow-x-auto pb-1" role="navigation" aria-label={t('Monatsschnellnavigation', 'Month quick navigation')}>
                <button
                  type="button"
                  onClick={() => scrollToMonth(Number(todayKey.slice(0, 4)), Number(todayKey.slice(5, 7)) - 1)}
                  className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/15"
                >
                  {t('Heute', 'Today')}
                </button>
                {SHORT_MONTH_NAMES[language].map((label, idx) => {
                  const mm = `${year}-${String(idx + 1).padStart(2, '0')}`
                  const hasPlanned = plannedMonthsSet.has(mm)
                  return (
                    <button
                      key={mm}
                      type="button"
                      onClick={() => scrollToMonth(year, idx)}
                      className={`inline-flex min-h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                        hasPlanned
                          ? 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                          : 'border-border bg-card text-foreground hover:bg-muted'
                      }`}
                    >
                      <span>{label}</span>
                      {hasPlanned && <span className="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400" aria-hidden="true" />}
                    </button>
                  )
                })}
              </div>
            </div>

            <YearView
              year={year} todayKey={todayKey} entries={entries}
              publicHolidays={combinedPublicHolidays} schoolHolidays={schoolHolidays}
              workDays={workDays}
              compareHolidays={comparison.holidays}
              compareLabels={compareSubdivisions.map(code => localizedName(subdivisionsData.find((s: { code: string }) => s.code === code)?.name, code, language))}
              showHeatmap={showHeatmap} showPublicHolidays={showPublicHolidays} showSchoolHolidays={showSchoolHolidays}
              bridgeDaySet={bridgeDaySet} bridgeDayMap={bridgeDayMap}
              showBridgeDays={showBridgeDays} showOtherMonthDays={showOtherMonthDays}
              overBudgetDates={overBudgetDates}
              overlays={sharedOverlays}
              previewSuggestions={previewSuggestions}
              selectedPreviewIndex={selectedPreviewIndex}
              onSelectPreviewBlock={setSelectedPreviewIndex}
              onDragPreviewBlock={handleDragPreviewBlock}
              onToggle={handleToggle}
              onSelectRange={handleSelectRange}
              selectedType={selectedType}
              onHover={setHoveredDay}
              onSelectDate={(date) => setActiveDayKey(getDateKey(date))}
              selectedDayKey={activeDayKey}
              rangeAnchorKey={rangeAnchorKey}
              interactionMode={effectiveInteractionMode}
              onRangeStep={handleRangeStep}
            />
          </div>
        )}

        {hoveredDay && (
          <div className={`pointer-events-none fixed bottom-4 ${hoveredDay.anchorX !== undefined && hoveredDay.anchorX > window.innerWidth / 2 ? 'left-4' : 'right-4'} z-50 hidden max-w-xs rounded-lg border border-border bg-card p-3 text-sm text-card-foreground shadow-lg supports-[bottom:env(safe-area-inset-bottom)]:bottom-[calc(1rem+env(safe-area-inset-bottom))] md:block`}>
            <DayInfoDetails day={hoveredDay} />
          </div>
        )}

        {activeDayInfo && (
          <div
            role="dialog"
            aria-label={t('Tagesdetails und Schnellaktionen', 'Day details and quick actions')}
            className="fixed inset-x-3 z-50 rounded-xl border border-border bg-card p-3 pr-11 text-sm text-card-foreground shadow-xl bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:hidden space-y-2.5 max-h-[65dvh] overflow-y-auto print:hidden"
          >
            <div>
              <DayInfoDetails day={activeDayInfo} />
              {!hasVisibleDayInfo(activeDayInfo) && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {isOffDayKey(getDateKey(activeDayInfo.date), workDays) ? t('Arbeitsfreier Tag', 'Non-working day') : t('Regulärer Arbeitstag', 'Regular workday')}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2">
              {([
                { type: 'vacation' as const, label: t('Urlaub', 'Vacation'), activeClass: 'bg-blue-600 text-white border-blue-600' },
                { type: 'gleittag' as const, label: t('Gleittag', 'Flex day'), activeClass: 'bg-purple-600 text-white border-purple-600' },
                { type: 'special' as const, label: t('Sonderurlaub', 'Special leave'), activeClass: 'bg-cyan-600 text-white border-cyan-600' },
              ]).map(opt => {
                const isActive = activeDayInfo.entry?.type === opt.type
                return (
                  <button
                    key={opt.type}
                    type="button"
                    onClick={() => handleToggle(activeDayInfo.date, opt.type)}
                    className={`inline-flex min-h-9 items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                      isActive ? opt.activeClass : 'border-border bg-background text-foreground hover:bg-muted'
                    }`}
                  >
                    {opt.label}
                    {isActive && <span className="text-[10px] opacity-90">✕</span>}
                  </button>
                )
              })}
              <button
                type="button"
                onClick={() => {
                  setMobileMode('range')
                  setRangeAnchorKey(getDateKey(activeDayInfo.date))
                  setActiveDayKey(null)
                }}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                {t('Zeitraum ab hier', 'Range from here')}
              </button>
            </div>

            {activeDayInfo.entry && activeDayInfo.entry.type !== 'note' && (() => {
              const activeEntry = activeDayInfo.entry
              const activeKey = getDateKey(activeDayInfo.date)
              const matchingBlock = groupEntriesIntoBlocks(
                entries.filter(e => e.type === activeEntry.type),
                { workDays, splitByTitle: true },
              ).find(b => b.dates.includes(activeKey))
              const targetDates = matchingBlock?.dates ?? [activeKey]
              const isDirty = mobileEntryTitleDraft.trim() !== (activeEntry.title ?? '').trim()
              return (
                <form
                  className="flex items-center gap-1.5 border-t border-border/70 pt-2"
                  onSubmit={e => {
                    e.preventDefault()
                    handleUpdateEntryTitles(targetDates, activeEntry.type, mobileEntryTitleDraft.trim() || null)
                  }}
                >
                  <input
                    type="text"
                    maxLength={500}
                    value={mobileEntryTitleDraft}
                    onChange={e => setMobileEntryTitleDraft(e.target.value)}
                    placeholder={t('Urlaub benennen (z.B. Fuerteventura)…', 'Label vacation (e.g. Summer trip)…')}
                    aria-label={t('Bezeichnung für diesen Zeitraum', 'Label for this range')}
                    className="min-h-9 flex-1 min-w-0 rounded-lg border border-input bg-background px-2.5 text-xs"
                  />
                  <Button type="submit" size="sm" variant={isDirty ? 'default' : 'secondary'} className="h-9 px-2.5 text-xs shrink-0">
                    {targetDates.length > 1 ? t(`Speichern (${targetDates.length}T)`, `Save (${targetDates.length}d)`) : t('Speichern', 'Save')}
                  </Button>
                </form>
              )
            })()}

            <div className="flex items-center gap-1.5 border-t border-border/70 pt-2">
              {activeDayInfo.noteEntry ? (
                <>
                  <span className="flex-1 truncate text-xs text-muted-foreground">
                    📝 {activeDayInfo.noteEntry.title || t('Notiz', 'Note')}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-9 px-2.5 text-xs text-destructive"
                    onClick={() => handleToggle(activeDayInfo.date, 'note')}
                  >
                    {t('Notiz entfernen', 'Remove note')}
                  </Button>
                </>
              ) : (
                <form
                  className="flex flex-1 items-center gap-1.5"
                  onSubmit={e => {
                    e.preventDefault()
                    handleToggle(activeDayInfo.date, 'note', mobileNoteDraft.trim() || t('Notiz', 'Note'))
                  }}
                >
                  <input
                    type="text"
                    value={mobileNoteDraft}
                    onChange={e => setMobileNoteDraft(e.target.value)}
                    placeholder={t('Notiz hinzufügen (z.B. Arzt, Reise)…', 'Add note (e.g. Doctor, Trip)…')}
                    aria-label={t('Notiz für diesen Tag', 'Note for this day')}
                    className="min-h-9 flex-1 min-w-0 rounded-lg border border-input bg-background px-2.5 text-xs"
                  />
                  <Button type="submit" size="sm" variant="secondary" className="h-9 px-2.5 text-xs shrink-0">
                    {t('Notiz +', 'Note +')}
                  </Button>
                </form>
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveDayKey(null)}
              className="absolute right-1.5 top-1.5 inline-flex h-10 w-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              aria-label={t('Tagesinfo schließen', 'Close day info')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Single-Row Sticky Mobile Bottom Dock */}
        {viewMode !== 'timeline' && (
          <div
            className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom,0px))] md:hidden print:hidden shadow-[0_-4px_16px_rgba(0,0,0,0.08)]"
            role="region"
            aria-label={t('Mobile Kalendermodus-Leiste', 'Mobile calendar mode bar')}
          >
            {mobileMode === 'range' && rangeAnchorKey ? (
              <div className="flex items-center justify-between gap-2 min-h-10">
                <span className="text-xs font-medium text-foreground truncate">
                  <strong>{t('Start', 'Start')} {format(parseISO(rangeAnchorKey), language === 'en' ? 'MMM d' : 'dd.MM.', { locale: dateLocale })}</strong> → {t('Endtag im Kalender tippen', 'Tap end date on calendar')}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-9 px-2.5 text-xs shrink-0"
                  onClick={() => setRangeAnchorKey(null)}
                >
                  {t('Abbrechen', 'Cancel')}
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-1">
                <div className="inline-flex items-center rounded-lg border border-border bg-muted/40 p-0.5 shrink-0" role="group" aria-label={t('Touch-Modus', 'Touch mode')}>
                  <button
                    type="button"
                    onClick={() => setMobileMode('inspect')}
                    aria-pressed={mobileMode === 'inspect'}
                    className={`inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
                      mobileMode === 'inspect' ? 'bg-primary text-primary-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('Ansehen', 'Inspect')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileMode('edit')}
                    aria-pressed={mobileMode === 'edit'}
                    className={`inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
                      mobileMode === 'edit' ? 'bg-primary text-primary-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Edit3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('Tippen', 'Tap')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileMode('range')}
                    aria-pressed={mobileMode === 'range'}
                    className={`inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
                      mobileMode === 'range' ? 'bg-primary text-primary-foreground shadow-2xs' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t('Zeitraum', 'Range')}</span>
                  </button>
                </div>

                <div className="flex items-center gap-1 min-w-0">
                  <select
                    aria-label={t('Aktiver Eintragstyp', 'Active entry type')}
                    value={selectedType}
                    onChange={e => setSelectedType(e.target.value as EntryType)}
                    className="h-9 max-w-[5.25rem] rounded-md border border-input bg-background px-1.5 text-[11px] font-medium text-foreground"
                  >
                    <option value="vacation">{t('Urlaub', 'Vacation')}</option>
                    <option value="gleittag">{t('Gleittag', 'Flex day')}</option>
                    <option value="special">{t('Sonder', 'Special')}</option>
                    <option value="note">{t('Notiz', 'Note')}</option>
                  </select>
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    disabled={!canUndo}
                    onClick={() => void handleUndo()}
                    className="h-9 w-9 shrink-0"
                    aria-label={t('Rückgängig', 'Undo')}
                  >
                    <Undo2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Color & Heatmap Legend */}
        <div className={`rounded-xl border bg-card p-3.5 space-y-3 ${printMode === 'request' ? 'print:hidden' : 'print:p-2 print:text-[10px]'}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-sm bg-blue-600 shadow-2xs" /> {t('Urlaub', 'Vacation')}</span>
              <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-sm bg-red-600" /> {t('Über Budget', 'Over budget')}</span>
              <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-sm bg-purple-600" /> {t('Gleittag', 'Flex day')}</span>
              <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-sm bg-cyan-600 shadow-2xs" /> {t('Sonderurlaub / Frei', 'Special leave / Off')}</span>
              <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-sm bg-slate-500 dark:bg-slate-600 flex items-center justify-center"><StickyNote className="h-2.5 w-2.5 text-amber-200 fill-amber-300/40" /></span> {t('Notiz', 'Note')}</span>
              <span className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-sm bg-emerald-100 ring-1 ring-inset ring-emerald-700/50 dark:ring-white/80 border border-emerald-400 dark:bg-emerald-500/35 dark:border-emerald-500/60" />
                <span>{t('Feiertag', 'Public holiday')}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-sm bg-emerald-100 ring-1 ring-inset ring-emerald-700/50 dark:ring-white/80 border border-emerald-400 border-b-2 border-b-emerald-600 dark:bg-emerald-500/35 dark:border-b-white/90" />
                <span>{t('Regionaler Feiertag', 'Regional holiday')}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="relative w-3.5 h-3.5 rounded-sm bg-blue-600 ring-1 ring-inset ring-white">
                  <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-emerald-400 ring-1 ring-white dark:ring-slate-900" />
                </span>
                <span>{t('Feiertag im Urlaub (0 UT)', 'Holiday during leave (0 d)')}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="relative w-3.5 h-3.5 rounded-sm bg-blue-600 ring-1 ring-inset ring-white">
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 text-emerald-950 ring-1 ring-white dark:ring-slate-900 flex items-center justify-center text-[7px] font-extrabold leading-none">★</span>
                </span>
                <span>{t('Regionaler Feiertag im Urlaub (0 UT)', 'Regional holiday during leave (0 d)')}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-sm bg-blue-600 border-b-[3px] border-b-amber-300 dark:border-b-amber-400" />
                <span>{t('Urlaub in Schulferien', 'Leave during school break')}</span>
              </span>
              {!showHeatmap && (
                <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-sm bg-amber-100/85 border border-amber-300 border-b-2 border-b-amber-400 dark:bg-amber-400/20 dark:border-amber-400/50" /> {t('Eigene Schulferien', 'School holidays')}</span>
              )}
              <span className="flex items-center gap-1.5">
                <span className="w-4 h-3.5 rounded-sm bg-orange-50 ring-1 ring-inset ring-orange-400 border-l-[3px] border-l-emerald-500 dark:bg-orange-500/20 flex items-center justify-center text-[8px] font-bold text-orange-600 dark:text-orange-300">←</span>
                <span>{t('Brückentag (Pfeil zeigt zum Feiertag)', 'Bridge day (arrow points to holiday)')}</span>
              </span>
              {sharedOverlays.some(o => o.enabled) && (
                <>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3.5 h-1.5 rounded-full bg-teal-500" />
                    <span>{t('Geteilter Urlaub', 'Shared vacation')}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3.5 h-1 border-t-2 border-dashed border-teal-500" />
                    <span>{t('Partner regulär frei', 'Partner regular off-day')}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="inline-flex items-center justify-center rounded-[4px] border-[1.5px] border-teal-500 bg-card p-[1px]">
                      <StickyNote className="h-2.5 w-2.5 text-teal-500 fill-teal-500/25" />
                    </span>
                    <span>{t('Geteilte Notiz', 'Shared note')}</span>
                  </span>
                </>
              )}
              <span className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-sm bg-muted/60 opacity-45 grayscale border" /> {t('Vergangener Tag', 'Past day')}</span>
            </div>
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-muted-foreground">
              <Keyboard className="h-3.5 w-3.5" />
              <span>
                {t('Mehrfachauswahl:', 'Multi-select:')} <strong>{t('Gedrückt halten & ziehen', 'Click & drag')}</strong> {t('oder', 'or')} <kbd className="rounded border bg-muted px-1 py-0.5">Shift</kbd>+{t('Klick', 'Click')} · {t('Kürzel:', 'Keys:')} <kbd className="rounded border bg-muted px-1 py-0.5">U</kbd> <kbd className="rounded border bg-muted px-1 py-0.5">G</kbd> <kbd className="rounded border bg-muted px-1 py-0.5">S</kbd> <kbd className="rounded border bg-muted px-1 py-0.5">N</kbd> <kbd className="rounded border bg-muted px-1 py-0.5">P</kbd>
              </span>
            </div>
          </div>

          {showHeatmap && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-foreground">{t('Ferien-Heatmap (Wie viele Regionen haben frei?):', 'Holiday heatmap (How many regions are on break?):')}</span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-sm bg-lime-200 border border-lime-400 dark:bg-lime-500/30" />
                  <span>{t('Wenig (1–25 %)', 'Low (1–25%)')}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-sm bg-amber-300 border border-amber-500 dark:bg-amber-500/40" />
                  <span>{t('Mittel (26–50 %)', 'Medium (26–50%)')}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-sm bg-orange-400 border border-orange-600 dark:bg-orange-500/55" />
                  <span>{t('Viele (51–75 %)', 'High (51–75%)')}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-sm bg-rose-500 border border-rose-700 dark:bg-rose-500/70" />
                  <span>{t('Sehr viele (> 75 %)', 'Very high (> 75%)')}</span>
                </span>
              </div>
              <div className="flex items-center gap-1.5 font-medium text-foreground/85">
                <span className="w-3.5 h-3.5 rounded-sm ring-1 ring-inset ring-foreground/45 border-b-2 border-b-foreground/65 dark:ring-white/60 dark:border-b-white/75 bg-amber-200 dark:bg-amber-500/30" />
                <span>{t('Unterlinie = Eigene Schulferien & regionale Feiertage', 'Underline = Own school holidays & regional holidays')}</span>
              </div>
            </div>
          )}
        </div>

        <PrintSummaryFooter />

        {/* Helpful Ratgeber & SEO FAQ Section */}
        <details className="group rounded-xl border bg-card/60 p-4 text-sm print:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between font-medium text-foreground">
            <span className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 text-primary" aria-hidden="true" />
              {t(`Tipps zur optimalen Urlaubsplanung ${year}, Brückentage nach Bundesland & Häufige Fragen`, `Smart Vacation Planning Tips ${year}, Bridge Days & FAQ`)}
            </span>
            <span className="text-xs text-muted-foreground group-open:rotate-180 transition-transform" aria-hidden="true">▼</span>
          </summary>
          <div className="mt-4 space-y-5 text-xs text-muted-foreground leading-relaxed border-t pt-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-1.5">
                <h2 className="font-semibold text-foreground flex items-center gap-1.5 text-xs">
                  <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  {t('Maximale freie Tage durch Brückentage & 4-Tage-Woche', 'Maximum time off via Bridge Days & custom workweeks')}
                </h2>
                <p>
                  {t(
                    'Mit dem Button „Planen“ (Taste P) analysiert der smarte Algorithmus alle gesetzlichen Feiertage, deine individuellen Arbeitstage (z.B. 5-Tage- oder 4-Tage-Woche) und Schulferien. Du kannst die Vorschläge anschließend direkt auf dem Kalender verschieben oder an den Enden länger/kürzer ziehen.',
                    'Click "Plan" (key P) to analyze public holidays, your custom working days (e.g. 5-day or 4-day week), and school breaks. You can drag or resize the suggested blocks directly on the calendar.',
                  )}
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-foreground flex items-center gap-1.5 text-xs">
                  <Share2 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  {t('Mehrfachauswahl & gemeinsam planen', 'Multi-select & collaborative planning')}
                </h2>
                <p>
                  {t(
                    'Halte die Maustaste auf einem Tag gedrückt und ziehe über mehrere Tage (oder nutze Shift + Klick), um ganze Zeiträume als Urlaub, Gleittag oder mehrtägige Notiz/Event einzutragen. Über „Teilen“ kannst du Pläne mit Familie oder Kollegen vergleichen und gemeinsam bearbeiten.',
                    'Click and drag across days (or Shift + click) to mark ranges as vacation, flex days, or multi-day notes. Use "Share" to compare or co-edit plans with family or colleagues.',
                  )}
                </p>
              </div>
              <div className="space-y-1.5">
                <h2 className="font-semibold text-foreground flex items-center gap-1.5 text-xs">
                  <CalendarPlus className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  {t('Mehrere Kalender-Abos für Google, Apple & Outlook', 'Calendar feeds for Google, Apple & Outlook')}
                </h2>
                <p>
                  {t(
                    'Binde deinen Urlaubsplan per Direkt-Button in Google Kalender, Apple Kalender oder Outlook ein. Mit einem kostenlosen Konto kannst du mehrere getrennte Kalender-Feeds mit eigenen Filtern anlegen – z. B. einen Feed fürs Büro ohne private Notizen und einen privaten Feed mit Feiertagen & Schulferien.',
                    'Subscribe directly in Google Calendar, Apple Calendar, or Outlook. With a free account, create multiple filtered feeds — e.g. one for work without private notes and one personal feed with holidays.',
                  )}
                </p>
              </div>
            </div>

            <div className="border-t pt-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold text-foreground text-xs">
                  {t(`Brückentage & Schulferien ${year} nach Bundesland (Direktübersicht)`, `Bridge Days & School Holidays ${year} by German State`)}
                </h2>
                <div className="flex items-center gap-2">
                  <Link href={`/brueckentage/${year}`} className="text-primary underline font-medium">
                    {t(`Alle Brückentage ${year}`, `All bridge days ${year}`)}
                  </Link>
                  <span>·</span>
                  <Link href={`/brueckentage/${year + 1}`} className="text-primary underline font-medium">
                    {t(`Vorschau ${year + 1}`, `Preview ${year + 1}`)}
                  </Link>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SEO_REGIONS.map(r => (
                  <Link
                    key={r.slug}
                    href={`/brueckentage/${year}/${r.slug}`}
                    className="rounded-md border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary hover:text-primary transition-colors"
                  >
                    {r.name} {year}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </details>
      </main>
    </div>
  )
}
