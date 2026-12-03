'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLanguage } from '@/components/i18n/language-provider'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import {
  X,
  Plus,
  Trash2,
  Sparkles,
  Calendar,
  Flame,
  Sun,
  Compass,
  SlidersHorizontal,
  Ban,
  Map as MapIcon,
  ChevronLeft,
  ChevronRight,
  Users,
  Zap,
  Copy,
  Check,
  Edit3,
  Eye,
} from 'lucide-react'
import type { VacationSuggestionBlock, PlanningPreferences, PeriodPreference } from '@/lib/vacation-suggester'
import { DEFAULT_PREFERENCES, recalculateSuggestionBlock } from '@/lib/vacation-suggester'
import { format, getISOWeek, parseISO } from 'date-fns'
import type {
  AppLanguage,
  EntryType,
  OptimizationGoal,
  SchoolHolidayStrategy,
  NoteHandling,
  PlanStartMode,
  ExcludedDateRange,
  Holiday,
  SharedPlanOverlay,
  PartnerPlanningMode,
  PartnerAlignStrength,
  PartnerOffWeekdayMode,
} from '@/types'
import { formatDays, formatWorkDaysLabel, isStandardFiveDayWeek, DEFAULT_WORK_DAYS } from '@/lib/vacation-accounting'
import type { SharedPlanStatSummary } from '@/components/calendar/toolbar'

const DE_MONTH_NAMES = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
const EN_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function weekLabel(dates: string[], lang: AppLanguage): string {
  const prefix = lang === 'en' ? 'Wk' : 'KW'
  const weeks = [...new Set(dates.map(d => getISOWeek(parseISO(d))))]
  if (weeks.length === 0) return ''
  return weeks.length === 1 ? `${prefix} ${weeks[0]}` : `${prefix} ${weeks[0]}–${weeks[weeks.length - 1]}`
}

function shiftIsoDate(dateStr: string, deltaDays: number, year: number): string {
  const d = parseISO(dateStr)
  const shifted = new Date(d.getTime() + deltaDays * 86400000)
  const minD = new Date(year, 0, 1)
  const maxD = new Date(year, 11, 31)
  const clamped = shifted < minD ? minD : shifted > maxD ? maxD : shifted
  return format(clamped, 'yyyy-MM-dd')
}

interface SuggestionsPanelProps {
  open: boolean
  onClose: () => void
  year: number
  country: string
  subdivision?: string
  group?: string
  remainingDays: number
  totalDays: number
  halfDaysChristmas: boolean
  countWeekendsAsVacation?: boolean
  workDays?: number[]
  publicHolidays?: Holiday[]
  schoolHolidays?: Holiday[]
  existingVacationDates: string[]
  noteDates: string[]
  partnerOverlays?: SharedPlanOverlay[]
  sharedPlanSummaries?: SharedPlanStatSummary[]
  initialPartnerMode?: PartnerPlanningMode
  onApply: (dates: string[], type: EntryType, replace: boolean) => void
  onApplyPartner?: (token: string, dates: string[], replace: boolean) => Promise<void>
  onRemove: (dates: string[]) => void
  onOpenCalendarPreview?: (blocks: VacationSuggestionBlock[], overwrite: boolean) => void
  busy?: boolean
}

export function SuggestionsPanel({
  open,
  onClose,
  year,
  country,
  subdivision,
  group,
  remainingDays,
  totalDays,
  halfDaysChristmas,
  countWeekendsAsVacation = false,
  workDays = DEFAULT_WORK_DAYS,
  publicHolidays = [],
  schoolHolidays = [],
  existingVacationDates,
  noteDates,
  partnerOverlays = [],
  sharedPlanSummaries = [],
  initialPartnerMode,
  onApply,
  onApplyPartner,
  onRemove,
  onOpenCalendarPreview,
  busy = false,
}: SuggestionsPanelProps) {
  const { language, isEn, dateLocale, t } = useLanguage()
  const MONTH_NAMES = isEn ? EN_MONTH_NAMES : DE_MONTH_NAMES
  const [prefs, setPrefs] = useState<PlanningPreferences>({
    ...DEFAULT_PREFERENCES,
    halfDaysChristmas,
    countWeekendsAsVacation,
    workDays,
  })
  const [overwrite, setOverwrite] = useState(false)
  const [partnerMode, setPartnerMode] = useState<PartnerPlanningMode>('align_to_partner')
  const [partnerStrength, setPartnerStrength] = useState<PartnerAlignStrength>('balanced')
  const [partnerOffWeekdayMode, setPartnerOffWeekdayMode] = useState<PartnerOffWeekdayMode>('bonus_only')
  const [partnerBudgetInput, setPartnerBudgetInput] = useState<string>('')
  const [fillSoloAfterJoint, setFillSoloAfterJoint] = useState<boolean>(true)
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('')
  const [suggestions, setSuggestions] = useState<VacationSuggestionBlock[]>([])
  const [loading, setLoading] = useState(false)
  const [partnerApplying, setPartnerApplying] = useState(false)
  const [copiedPartnerKey, setCopiedPartnerKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [addedByBlock, setAddedByBlock] = useState<Record<number, string[]>>({})
  const [expandedBlock, setExpandedBlock] = useState<number | null>(null)

  // Inclusion rule builder state
  const [ruleMode, setRuleMode] = useState<'months' | 'dates'>('months')
  const [ruleType, setRuleType] = useState<'must_have' | 'nice_to_have'>('must_have')
  const [ruleMonths, setRuleMonths] = useState<number[]>([7, 8])
  const [ruleDurationMode, setRuleDurationMode] = useState<'min' | 'exact'>('min')
  const [ruleDays, setRuleDays] = useState<number>(10)
  const [ruleStartDate, setRuleStartDate] = useState<string>(`${year}-07-13`)
  const [ruleEndDate, setRuleEndDate] = useState<string>(`${year}-07-24`)
  const [ruleLabel, setRuleLabel] = useState<string>('')

  // Excluded date range builder state
  const [excludeStart, setExcludeStart] = useState<string>(`${year}-05-04`)
  const [excludeEnd, setExcludeEnd] = useState<string>(`${year}-05-08`)
  const [excludeLabel, setExcludeLabel] = useState<string>('')

  const pickedSingle = Object.keys(addedByBlock).length > 0
  const used = totalDays - remainingDays
  const availableBudget = Math.max(0, (overwrite ? totalDays : remainingDays) - (prefs.reserveDaysToKeep ?? 0))

  const lastPlannedVacationDate = useMemo(() => {
    const sorted = [...existingVacationDates].filter(d => d.startsWith(`${year}-`)).sort()
    return sorted.length > 0 ? sorted[sorted.length - 1] : null
  }, [existingVacationDates, year])

  useEffect(() => {
    if (open) {
      setPrefs(p => ({
        ...p,
        halfDaysChristmas,
        countWeekendsAsVacation,
        workDays,
        customStartDate: p.customStartDate?.startsWith(`${year}-`) ? p.customStartDate : `${year}-01-01`,
        customEndDate: p.customEndDate?.startsWith(`${year}-`) ? p.customEndDate : `${year}-12-31`,
      }))
      setRuleStartDate(`${year}-07-13`)
      setRuleEndDate(`${year}-07-24`)
      setExcludeStart(`${year}-05-04`)
      setExcludeEnd(`${year}-05-08`)
      if (initialPartnerMode) setPartnerMode(initialPartnerMode)
    }
  }, [open, halfDaysChristmas, countWeekendsAsVacation, workDays, year, initialPartnerMode])

  const existingVacationSet = useMemo(() => new Set(existingVacationDates), [existingVacationDates])

  const getMissingVacationDays = (suggestion: VacationSuggestionBlock): string[] => {
    return suggestion.vacationDays.filter(date => !existingVacationSet.has(date))
  }

  const updateGoal = (goal: OptimizationGoal) => {
    setPrefs(p => ({
      ...p,
      goal,
      optimizeForEfficiency: goal === 'max_efficiency',
      distributeEvenly: goal === 'distributed' ? true : p.distributeEvenly,
    }))
  }

  const updateSchoolStrategy = (schoolStrategy: SchoolHolidayStrategy) => {
    setPrefs(p => ({
      ...p,
      schoolStrategy,
      preferSchoolHolidays: schoolStrategy === 'prefer',
      avoidSchoolHolidays: schoolStrategy === 'avoid' || schoolStrategy === 'avoid_heatmap',
      avoidAllStatesSchoolHolidays: schoolStrategy === 'avoid_heatmap',
    }))
  }

  const updatePlanStartMode = (planStartMode: PlanStartMode) => {
    setPrefs(p => ({
      ...p,
      planStartMode,
      planFromToday: planStartMode === 'today',
      customStartDate:
        planStartMode === 'custom_date' && !p.customStartDate
          ? `${year}-${String(new Date().getMonth() + 1).padStart(2, '0')}-01`
          : p.customStartDate,
    }))
  }

  const toggleAvoidMonth = (monthNumber: number) => {
    setPrefs(p => {
      const current = p.avoidMonths ?? []
      const next = current.includes(monthNumber)
        ? current.filter(m => m !== monthNumber)
        : [...current, monthNumber].sort((a, b) => a - b)
      return {
        ...p,
        avoidMonths: next,
        preferredMonths: (p.preferredMonths ?? []).filter(m => !next.includes(m)),
      }
    })
  }

  const togglePreferredMonth = (monthNumber: number) => {
    setPrefs(p => {
      const current = p.preferredMonths ?? []
      const next = current.includes(monthNumber)
        ? current.filter(m => m !== monthNumber)
        : [...current, monthNumber].sort((a, b) => a - b)
      return {
        ...p,
        preferredMonths: next,
        avoidMonths: (p.avoidMonths ?? []).filter(m => !next.includes(m)),
      }
    })
  }

  const applyQuickPreset = (presetId: 'balanced' | 'bridges' | 'family' | 'two_big' | 'mini') => {
    if (presetId === 'balanced') {
      setPrefs(p => ({
        ...p,
        goal: 'balanced',
        optimizeForEfficiency: false,
        schoolStrategy: 'neutral',
        preferSchoolHolidays: false,
        avoidSchoolHolidays: false,
        avoidAllStatesSchoolHolidays: false,
        preferBridgeDays: true,
        allowSingleDayBridges: true,
        distributeEvenly: true,
        requireMainVacationDays: null,
        minDaysPerBlock: 1,
        maxDaysPerBlock: null,
      }))
    } else if (presetId === 'bridges') {
      setPrefs(p => ({
        ...p,
        goal: 'max_efficiency',
        optimizeForEfficiency: true,
        preferBridgeDays: true,
        allowSingleDayBridges: true,
        distributeEvenly: false,
        requireMainVacationDays: null,
        minDaysPerBlock: 1,
        maxDaysPerBlock: null,
      }))
    } else if (presetId === 'family') {
      setPrefs(p => ({
        ...p,
        goal: 'balanced',
        optimizeForEfficiency: false,
        schoolStrategy: 'prefer',
        preferSchoolHolidays: true,
        avoidSchoolHolidays: false,
        avoidAllStatesSchoolHolidays: false,
        preferBridgeDays: true,
        requireMainVacationDays: 8,
        minDaysPerBlock: 1,
        maxDaysPerBlock: null,
      }))
    } else if (presetId === 'two_big') {
      setPrefs(p => ({
        ...p,
        goal: 'long_breaks',
        optimizeForEfficiency: false,
        distributeEvenly: true,
        requireMainVacationDays: 8,
        minDaysPerBlock: 3,
        maxDaysPerBlock: null,
      }))
    } else if (presetId === 'mini') {
      setPrefs(p => ({
        ...p,
        goal: 'mini_breaks',
        optimizeForEfficiency: false,
        distributeEvenly: true,
        allowSingleDayBridges: true,
        preferBridgeDays: true,
        requireMainVacationDays: null,
        minDaysPerBlock: 1,
        maxDaysPerBlock: 4,
      }))
    }
  }

  const toggleRuleMonth = (monthNumber: number) => {
    setRuleMonths(prev =>
      prev.includes(monthNumber) ? prev.filter(m => m !== monthNumber) : [...prev, monthNumber].sort((a, b) => a - b),
    )
  }

  const handleAddRule = () => {
    if (ruleMode === 'months') {
      if (ruleMonths.length === 0) return
      const newRule: PeriodPreference = {
        id: String(Date.now()),
        type: ruleType,
        months: ruleMonths,
        minDuration: ruleDays,
        exactDays: ruleDurationMode === 'exact' ? ruleDays : null,
        label: ruleLabel.trim() || `${ruleType === 'must_have' ? t('Pflichturlaub', 'Required leave') : t('Wunschurlaub', 'Preferred leave')} (${ruleMonths.map(m => MONTH_NAMES[m - 1]).join('/')})`,
      }
      setPrefs(p => ({ ...p, periodPreferences: [...p.periodPreferences, newRule] }))
      setRuleLabel('')
    } else {
      if (!ruleStartDate || !ruleEndDate || ruleStartDate > ruleEndDate) return
      const newRule: PeriodPreference = {
        id: String(Date.now()),
        type: 'exact_range',
        months: [parseISO(ruleStartDate).getMonth() + 1],
        startDate: ruleStartDate,
        endDate: ruleEndDate,
        minDuration: ruleDays,
        exactDays: ruleDurationMode === 'exact' ? ruleDays : null,
        label:
          ruleLabel.trim() ||
          `${t('Fester Zeitraum', 'Fixed period')} (${format(parseISO(ruleStartDate), isEn ? 'MMM d' : 'dd.MM.', { locale: dateLocale })}–${format(parseISO(ruleEndDate), isEn ? 'MMM d' : 'dd.MM.', { locale: dateLocale })})`,
      }
      setPrefs(p => ({ ...p, periodPreferences: [...p.periodPreferences, newRule] }))
      setRuleLabel('')
    }
  }

  const handleRemoveRule = (index: number) => {
    setPrefs(p => ({
      ...p,
      periodPreferences: p.periodPreferences.filter((_, i) => i !== index),
    }))
  }

  const handleAddExcludeRange = () => {
    if (!excludeStart || !excludeEnd || excludeStart > excludeEnd) return
    const item: ExcludedDateRange = {
      id: String(Date.now()),
      startDate: excludeStart,
      endDate: excludeEnd,
      label:
        excludeLabel.trim() ||
        `${t('Sperrzeitraum', 'Blocked period')} (${format(parseISO(excludeStart), isEn ? 'MMM d' : 'dd.MM.', { locale: dateLocale })}–${format(parseISO(excludeEnd), isEn ? 'MMM d' : 'dd.MM.', { locale: dateLocale })})`,
    }
    setPrefs(p => ({
      ...p,
      excludedDateRanges: [...(p.excludedDateRanges ?? []), item],
    }))
    setExcludeLabel('')
  }

  const handleRemoveExcludeRange = (index: number) => {
    setPrefs(p => ({
      ...p,
      excludedDateRanges: (p.excludedDateRanges ?? []).filter((_, i) => i !== index),
    }))
  }

  const activePartners = useMemo(() => partnerOverlays.filter(o => o.enabled), [partnerOverlays])
  const selectedPartner = useMemo(
    () => activePartners.find(p => p.id === selectedPartnerId) ?? activePartners[0] ?? null,
    [activePartners, selectedPartnerId],
  )
  const selectedPartnerSummary = useMemo(
    () => (selectedPartner ? sharedPlanSummaries.find(s => s.id === selectedPartner.id) ?? null : null),
    [selectedPartner, sharedPlanSummaries],
  )
  const effectivePartnerRemaining = useMemo(() => {
    if (partnerBudgetInput.trim() !== '' && Number.isFinite(Number(partnerBudgetInput))) {
      return Math.max(0, Number(partnerBudgetInput))
    }
    if (selectedPartnerSummary) {
      return overwrite ? selectedPartnerSummary.total : Math.max(0, selectedPartnerSummary.remaining)
    }
    return selectedPartner?.vacationDays ?? 30
  }, [partnerBudgetInput, selectedPartnerSummary, selectedPartner, overwrite])

  const partnerHasDifferentWorkWeek = useMemo(() => {
    if (!selectedPartner) return false
    const pw = selectedPartner.workDays?.length ? selectedPartner.workDays : DEFAULT_WORK_DAYS
    return !isStandardFiveDayWeek(pw) || pw.length !== workDays.length || pw.some(d => !workDays.includes(d))
  }, [selectedPartner, workDays])

  const effectivePartnerMode: PartnerPlanningMode =
    activePartners.length > 0 && selectedPartner ? partnerMode : 'off'

  const handleGenerate = async () => {
    setLoading(true)
    setError(null)
    setAddedByBlock({})
    try {
      const requestPrefs: PlanningPreferences = {
        ...prefs,
        partnerOptions: {
          mode: effectivePartnerMode,
          strength: partnerStrength,
          offWeekdayMode: partnerOffWeekdayMode,
          maxLongWeekendsOnPartnerOffDay: 3,
          partnerBudget: effectivePartnerMode === 'plan_both' ? effectivePartnerRemaining : null,
          partnerReserveDays: 0,
          fillSoloAfterJoint,
        },
      }
      const params = new URLSearchParams({
        country,
        year: String(year),
        remainingDays: String(Math.max(0, overwrite ? totalDays : remainingDays)),
        overwrite: String(overwrite),
        preferences: JSON.stringify(requestPrefs),
        existingDates: existingVacationDates.join(','),
        noteDates: noteDates.join(','),
      })
      if (subdivision) params.set('subdivision', subdivision)
      if (group) params.set('group', group)
      if (effectivePartnerMode !== 'off' && selectedPartner) {
        params.set('partnerMode', effectivePartnerMode)
        if (effectivePartnerMode === 'align_to_partner') {
          params.set('alignWithPartner', 'true')
        }
        const pDates = selectedPartner.entries
          .filter(e => (e.type === 'vacation' || e.type === 'gleittag' || e.type === 'special') && e.date.startsWith(`${year}-`))
          .map(e => e.date.slice(0, 10))
        if (pDates.length > 0) params.set('partnerDates', [...new Set(pDates)].join(','))
        if (selectedPartner.workDays?.length) params.set('partnerWorkDays', selectedPartner.workDays.join(','))
        if (selectedPartner.country) params.set('partnerCountry', selectedPartner.country)
        if (selectedPartner.subdivision) params.set('partnerSubdivision', selectedPartner.subdivision)
        if (selectedPartner.halfDaysChristmas !== undefined) {
          params.set('partnerHalfDaysChristmas', String(selectedPartner.halfDaysChristmas))
        }
        params.set('partnerRemainingDays', String(effectivePartnerRemaining))
        params.set('partnerLabel', selectedPartner.label)
      }
      const res = await fetch(`/api/suggestions?${params}`)
      if (!res.ok) {
        throw new Error(
          res.status === 502
            ? t('Feiertage konnten nicht geladen werden. Bitte erneut versuchen.', 'Could not load holidays. Please try again.')
            : t('Fehler beim Laden der Vorschläge', 'Error loading suggestions'),
        )
      }
      setSuggestions(await res.json())
    } catch (e) {
      setError(e instanceof Error ? e.message : t('Unbekannter Fehler', 'Unknown error'))
    } finally {
      setLoading(false)
    }
  }

  const handleAdjustBlock = (idx: number, mode: 'move' | 'start' | 'end', deltaDays: number) => {
    const current = suggestions[idx]
    if (!current || current.vacationDays.length === 0) return
    const firstVac = current.vacationDays[0]
    const lastVac = current.vacationDays[current.vacationDays.length - 1]
    const nextStart = mode === 'move' || mode === 'start' ? shiftIsoDate(firstVac, deltaDays, year) : firstVac
    const nextEnd = mode === 'move' || mode === 'end' ? shiftIsoDate(lastVac, deltaDays, year) : lastVac
    if (nextStart > nextEnd) return

    const updated = recalculateSuggestionBlock(
      year,
      nextStart,
      nextEnd,
      publicHolidays,
      schoolHolidays,
      existingVacationSet,
      {
        halfDaysChristmas: prefs.halfDaysChristmas,
        countWeekendsAsVacation: prefs.countWeekendsAsVacation,
        workDays: prefs.workDays,
        overwrite,
      },
      current,
    )
    if (updated) {
      setSuggestions(prev => prev.map((b, i) => (i === idx ? updated : b)))
    }
  }

  const handleApplyAll = () => {
    if (pickedSingle && !confirm(t('Bist du sicher, dass du alle Vorschläge übernehmen willst?', 'Are you sure you want to apply all suggestions?'))) return
    setAddedByBlock(added => Object.fromEntries(suggestions.flatMap((s, i) => {
      const dates = added[i] ?? getMissingVacationDays(s)
      return dates.length > 0 ? [[i, dates]] : []
    })))
    if (overwrite) {
      if (!confirm(t(
        `Bisherige Urlaubstage in ${year} werden durch die Vorschläge ersetzt. Gleittage und Notizen bleiben erhalten. Fortfahren?`,
        `Existing vacation days in ${year} will be replaced with the suggestions. Flex days and notes will remain. Continue?`,
      ))) return
      onApply([...new Set(suggestions.flatMap(s => s.vacationDays))], 'vacation', true)
      return
    }
    const allDates = [...new Set(suggestions.flatMap(getMissingVacationDays))]
    if (allDates.length === 0) return
    onApply(allDates, 'vacation', false)
  }

  const handleApplyOne = (idx: number) => {
    const missingDates = getMissingVacationDays(suggestions[idx])
    if (missingDates.length === 0) return
    setAddedByBlock(added => ({ ...added, [idx]: missingDates }))
    onApply(missingDates, 'vacation', false)
  }

  const handleRemoveOne = (idx: number) => {
    const dates = addedByBlock[idx]
    if (!dates) return
    setAddedByBlock(({ [idx]: _removed, ...rest }) => rest)
    onRemove(dates)
  }

  const totalSuggestedCost = useMemo(() => suggestions.reduce((sum, s) => sum + s.cost, 0), [suggestions])
  const totalPartnerSuggestedCost = useMemo(() => suggestions.reduce((sum, s) => sum + (s.partnerCost ?? 0), 0), [suggestions])
  const hasPartnerSuggestedDays = useMemo(() => suggestions.some(s => (s.partnerVacationDays?.length ?? 0) > 0), [suggestions])
  const totalFreeDaysGained = useMemo(() => suggestions.reduce((sum, s) => sum + s.freeDaysGained, 0), [suggestions])
  const avgEfficiency = totalSuggestedCost > 0 ? totalFreeDaysGained / totalSuggestedCost : 0

  const handleApplyAllWithPartner = async () => {
    handleApplyAll()
    if (
      selectedPartner?.permission === 'edit' &&
      selectedPartner.token &&
      onApplyPartner &&
      hasPartnerSuggestedDays
    ) {
      const pDates = [...new Set(suggestions.flatMap(s => s.partnerVacationDays ?? []))]
      if (pDates.length > 0) {
        setPartnerApplying(true)
        try {
          await onApplyPartner(selectedPartner.token, pDates, overwrite)
        } catch (err) {
          setError(err instanceof Error ? err.message : t('Partner-Kalender konnte nicht aktualisiert werden.', 'Could not update partner calendar.'))
        } finally {
          setPartnerApplying(false)
        }
      }
    }
  }

  const handleApplyOneBoth = async (idx: number) => {
    handleApplyOne(idx)
    const pDates = suggestions[idx]?.partnerVacationDays ?? []
    if (
      pDates.length > 0 &&
      selectedPartner?.permission === 'edit' &&
      selectedPartner.token &&
      onApplyPartner
    ) {
      setPartnerApplying(true)
      try {
        await onApplyPartner(selectedPartner.token, pDates, false)
      } catch (err) {
        setError(err instanceof Error ? err.message : t('Partner-Kalender konnte nicht aktualisiert werden.', 'Could not update partner calendar.'))
      } finally {
        setPartnerApplying(false)
      }
    }
  }

  const handleCopyPartnerDates = async (dates: string[], key: string) => {
    if (dates.length === 0) return
    const formatted = dates.map(d => format(parseISO(d), isEn ? 'yyyy-MM-dd (EEE)' : 'dd.MM.yyyy (EE)', { locale: dateLocale })).join('\n')
    try {
      await navigator.clipboard.writeText(formatted)
      setCopiedPartnerKey(key)
      setTimeout(() => setCopiedPartnerKey(null), 2000)
    } catch {
      // ignore clipboard errors
    }
  }

  const activeAdvancedCount =
    (prefs.avoidMonths?.length ?? 0) +
    (prefs.preferredMonths?.length ?? 0) +
    (prefs.excludedDateRanges?.length ?? 0) +
    (prefs.planStartMode && prefs.planStartMode !== 'today' ? 1 : 0) +
    (prefs.maxBlocks ? 1 : 0) +
    (prefs.minEfficiency ? 1 : 0) +
    (prefs.requireMainVacationDays ? 1 : 0)

  return (
    <Dialog open={open} onOpenChange={v => !v && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogTitle className="mb-1 pr-10 text-xl font-bold leading-tight tracking-normal flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-primary" /> {t(`Smart-Urlaubsplaner ${year}`, `Smart Vacation Planner ${year}`)}
        </DialogTitle>
        <p className="text-sm text-muted-foreground mb-3">
          {t(
            `Hole das absolute Maximum aus deinen Urlaubstagen (${(prefs.workDays ?? DEFAULT_WORK_DAYS).length}-Tage-Woche), Feiertagen, Brückentagen und Wunschzeiträumen heraus.`,
            `Get the absolute maximum out of your vacation days (${(prefs.workDays ?? DEFAULT_WORK_DAYS).length}-day workweek), public holidays, bridge days, and preferred periods.`,
          )}
        </p>

        {/* Budget Status Bar */}
        <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm">
          <div>
            {t('Bisher verplant:', 'Planned so far:')} <strong>{formatDays(used, language)}</strong> {t('von', 'of')} {formatDays(totalDays, language)} {t('Tagen', 'days')} ·{' '}
            <span className={remainingDays < 0 ? 'font-medium text-destructive' : 'text-muted-foreground'}>
              {formatDays(remainingDays, language)} {t('frei verfügbar', 'remaining')}
            </span>
          </div>
          <Badge variant="outline" className="font-mono text-xs">
            {t('Für Optimierung:', 'Optimization budget:')} {formatDays(availableBudget, language)} {t('Tage', 'days')}
          </Badge>
        </div>

        {/* Schnell-Vorlagen (Presets) */}
        <div className="mb-4 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mr-1">
            {t('Schnell-Vorlagen:', 'Quick presets:')}
          </span>
          {([
            { id: 'balanced', label: t('✨ Ausgewogen', '✨ Balanced') },
            { id: 'bridges', label: t('🔥 Brückentag-Profi', '🔥 Bridge-day Pro') },
            { id: 'family', label: t('🏫 Familien-Plan', '🏫 Family Plan') },
            { id: 'two_big', label: t('☀️ 2× Großer Urlaub', '☀️ 2× Long Holidays') },
            { id: 'mini', label: t('⚡ Kurztrips', '⚡ Short Trips') },
          ] as const).map(preset => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyQuickPreset(preset.id)}
              className="rounded-full border bg-background px-2.5 py-1 text-[11px] font-medium hover:border-primary hover:text-primary transition-colors"
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Paar- & Gemeinsam-Optimierer (wenn Partner-Plan eingeblendet ist) */}
        {activePartners.length > 0 && selectedPartner && (
          <fieldset className="mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs space-y-3">
            <legend className="px-1 font-semibold text-foreground flex items-center gap-1.5">
              <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>{t('Gemeinsame Urlaubsplanung', 'Joint vacation planning')}</span>
            </legend>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3 flex-1">
                {([
                  { id: 'off' as const, title: t('Nur für mich', 'Just for me'), sub: t('Partner ausblenden', 'Ignore partner plan') },
                  { id: 'align_to_partner' as const, title: t(`An ${selectedPartner.label} anpassen`, `Align with ${selectedPartner.label}`), sub: t('Nur dein Kalender', 'Your calendar only') },
                  { id: 'plan_both' as const, title: t('Für BEIDE optimieren', 'Optimize for BOTH'), sub: t('Gemeinsamer Jahresplan', 'Joint annual plan') },
                ]).map(opt => {
                  const active = partnerMode === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPartnerMode(opt.id)}
                      aria-pressed={active}
                      className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        active ? 'border-emerald-600 bg-background font-medium ring-1 ring-emerald-600' : 'bg-background/60 hover:bg-background'
                      }`}
                    >
                      <div className="text-xs font-semibold text-foreground">{opt.title}</div>
                      <div className="text-[10px] text-muted-foreground">{opt.sub}</div>
                    </button>
                  )
                })}
              </div>
              {activePartners.length > 1 && (
                <select
                  aria-label={t('Partner-Plan für Optimierung auswählen', 'Select partner plan for optimization')}
                  value={selectedPartner.id}
                  onChange={e => setSelectedPartnerId(e.target.value)}
                  disabled={partnerMode === 'off'}
                  className="min-h-9 rounded-md border bg-background px-2.5 py-1 text-xs"
                >
                  {activePartners.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {partnerMode === 'align_to_partner' && (
              <div className="space-y-2 rounded-lg border bg-background/80 p-2.5">
                <p className="text-[11px] text-muted-foreground">
                  {t(
                    'Plant nur deinen eigenen Kalender und richtet deine Urlaubsblöcke bevorzugt nach',
                    'Plans only your own calendar and aligns your vacation blocks with',
                  )}{' '}
                  <strong>{selectedPartner.label}</strong>
                  {t('s bereits eingetragenem Urlaub und Feiertagen aus.', '’s existing vacation days and holidays.')}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5">
                    <span className="text-muted-foreground font-medium">{t('Ausrichtung:', 'Alignment:')}</span>
                    <select
                      value={partnerStrength}
                      onChange={e => setPartnerStrength(e.target.value as PartnerAlignStrength)}
                      className="rounded border bg-background px-2 py-1 text-xs"
                    >
                      <option value="gentle">{t('Locker (Brücken vorrangig)', 'Gentle (prioritize bridge days)')}</option>
                      <option value="balanced">{t('Ausgewogen', 'Balanced')}</option>
                      <option value="strong">{t('Stark (Überschneidungen priorisieren)', 'Strong (prioritize overlap)')}</option>
                    </select>
                  </label>

                  {partnerHasDifferentWorkWeek && (
                    <label className="flex items-center gap-1.5">
                      <span className="text-muted-foreground font-medium">
                        {t('Freie Wochentage', 'Off weekdays')} ({formatWorkDaysLabel(selectedPartner.workDays, language)}):
                      </span>
                      <select
                        value={partnerOffWeekdayMode}
                        onChange={e => setPartnerOffWeekdayMode(e.target.value as PartnerOffWeekdayMode)}
                        className="rounded border bg-background px-2 py-1 text-xs"
                      >
                        <option value="bonus_only">{t('Nur als Bonus bei echten Urlauben', 'Bonus only inside longer breaks')}</option>
                        <option value="allow_few_weekends">{t('Max. 3 lange Wochenenden vorschlagen', 'Suggest up to 3 long weekends')}</option>
                        <option value="ignore">{t('Ignorieren (kein extra Bonus)', 'Ignore (no extra bonus)')}</option>
                      </select>
                    </label>
                  )}
                </div>
              </div>
            )}

            {partnerMode === 'plan_both' && (
              <div className="space-y-2 rounded-lg border bg-background/80 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-muted-foreground">
                    {t('Berechnet einen', 'Calculates a')}{' '}
                    <strong>{t(`gemeinsamen Urlaubsplan für dich & ${selectedPartner.label}`, `joint vacation plan for you & ${selectedPartner.label}`)}</strong>{' '}
                    {t('unter Berücksichtigung beider Budgets und Arbeitswochen', 'considering both budgets and workweeks')} ({formatWorkDaysLabel(selectedPartner.workDays, language)}).
                  </p>
                  {selectedPartner.permission === 'edit' && selectedPartner.token ? (
                    <Badge variant="default" className="text-[10px] bg-emerald-600 text-white gap-1">
                      <Edit3 className="h-3 w-3" /> {t('Direkt in beide Kalender übernehmbar', 'Can apply directly to both calendars')}
                    </Badge>
                  ) : (
                    <Badge variant="secondary" className="text-[10px] gap-1">
                      <Eye className="h-3 w-3" /> {t('Nur Lesezugriff (Partner-Tage kopierbar)', 'View only (partner dates copyable)')}
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5">
                    <span className="text-muted-foreground font-medium">{t('Budget', 'Budget')} {selectedPartner.label}:</span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={partnerBudgetInput}
                      placeholder={String(effectivePartnerRemaining)}
                      onChange={e => setPartnerBudgetInput(e.target.value)}
                      className="w-16 rounded border bg-background px-2 py-1 text-center text-xs"
                    />
                    <span className="text-muted-foreground">{t('UT', 'VD')}</span>
                  </label>

                  {partnerHasDifferentWorkWeek && (
                    <label className="flex items-center gap-1.5">
                      <span className="text-muted-foreground font-medium">
                        {t('Freie Wochentage', 'Off weekdays')} ({formatWorkDaysLabel(selectedPartner.workDays, language)}):
                      </span>
                      <select
                        value={partnerOffWeekdayMode}
                        onChange={e => setPartnerOffWeekdayMode(e.target.value as PartnerOffWeekdayMode)}
                        className="rounded border bg-background px-2 py-1 text-xs"
                      >
                        <option value="bonus_only">{t('Kein Einzel-Freitag-Spam', 'Avoid single-day spam')}</option>
                        <option value="allow_few_weekends">{t('Max. 3 lange Wochenenden', 'Up to 3 long weekends')}</option>
                        <option value="ignore">{t('Ignorieren', 'Ignore')}</option>
                      </select>
                    </label>
                  )}

                  <label className="flex cursor-pointer items-center gap-1.5">
                    <Switch checked={fillSoloAfterJoint} onCheckedChange={setFillSoloAfterJoint} />
                    <span className="text-muted-foreground">{t('Rest-Budget danach alleine verplanen', 'Allocate remaining solo budget afterwards')}</span>
                  </label>
                </div>
              </div>
            )}
          </fieldset>
        )}

        {/* 1. Optimierungs-Strategie */}
        <div className="mb-4 space-y-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('1. Optimierungs-Ziel', '1. Optimization goal')}</span>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {([
              { id: 'balanced', icon: Sparkles, title: t('Smart & Ausgewogen', 'Smart & Balanced'), desc: t('Top-Brückentage + Haupturlaub', 'Top bridge days + main break') },
              { id: 'max_efficiency', icon: Flame, title: t('Max. freie Tage', 'Max days off'), desc: t('Höchste Effizienz pro Tag', 'Highest efficiency per day') },
              { id: 'long_breaks', icon: Sun, title: t('Lange Auszeiten', 'Long breaks'), desc: t('Fokus auf 1–3 Wochen am Stück', 'Focus on 1–3 week blocks') },
              { id: 'distributed', icon: Compass, title: t('Regelmäßige Pausen', 'Regular breaks'), desc: t('Gleichmäßig übers Jahr verteilt', 'Evenly spread across year') },
              { id: 'mini_breaks', icon: Zap, title: t('Viele Kurztrips', 'Mini breaks'), desc: t('Verlängerte Wochenenden (3–5T)', 'Long weekends (3–5d)') },
            ] as const).map(item => {
              const Icon = item.icon
              const active = (prefs.goal ?? 'balanced') === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => updateGoal(item.id)}
                  aria-pressed={active}
                  className={`flex flex-col items-start rounded-lg border p-2.5 text-left transition-colors ${
                    active ? 'border-primary bg-primary/10 ring-1 ring-primary' : 'hover:bg-muted/60'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                    <Icon className="h-3.5 w-3.5 text-primary" /> {item.title}
                  </span>
                  <span className="mt-0.5 text-[11px] text-muted-foreground">{item.desc}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* 2. Schulferien-Strategie */}
        <div className="mb-4 space-y-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('2. Umgang mit Schulferien', '2. School holiday strategy')}</span>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {([
              { id: 'neutral', label: t('Neutral / Egal', 'Neutral / Any'), sub: t('Nicht gewichten', 'No weighting') },
              { id: 'prefer', label: t('Ferien bevorzugen', 'Prefer holidays'), sub: t('Ideal für Familien', 'Great for families') },
              { id: 'avoid', label: t('Eigene Ferien meiden', 'Avoid own holidays'), sub: t('Nebensaison nutzen', 'Use off-peak') },
              { id: 'avoid_heatmap', label: t('Bundesweit meiden', 'Avoid nationwide'), sub: t('Wenig Ferien-Andrang', 'Low travel crowd') },
            ] as const).map(opt => {
              const active = (prefs.schoolStrategy ?? 'neutral') === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateSchoolStrategy(opt.id)}
                  aria-pressed={active}
                  className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                    active ? 'border-primary bg-primary/10 font-medium ring-1 ring-primary' : 'hover:bg-muted/60'
                  }`}
                >
                  <div>{opt.label}</div>
                  <div className="text-[10px] text-muted-foreground">{opt.sub}</div>
                </button>
              )
            })}
          </div>
        </div>

        {/* 3. Pflicht- & Wunschzeiträume (Einschlüsse) */}
        <div className="mb-4 rounded-xl border bg-muted/20 p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" /> {t('3. Wunsch- & Pflicht-Zeiträume einschließen (Optional)', '3. Include required & preferred periods (Optional)')}
            </span>
            <div className="flex gap-1 text-xs">
              <button
                type="button"
                onClick={() => setRuleMode('months')}
                className={`rounded px-2 py-1 ${ruleMode === 'months' ? 'bg-primary text-primary-foreground font-medium' : 'bg-muted text-muted-foreground'}`}
              >
                {t('Bestimmte Monate', 'Specific months')}
              </button>
              <button
                type="button"
                onClick={() => setRuleMode('dates')}
                className={`rounded px-2 py-1 ${ruleMode === 'dates' ? 'bg-primary text-primary-foreground font-medium' : 'bg-muted text-muted-foreground'}`}
              >
                {t('Exakter Zeitraum / Tage', 'Exact date range')}
              </button>
            </div>
          </div>

          {ruleMode === 'months' ? (
            <div className="space-y-2.5 text-xs">
              <div className="flex flex-wrap gap-1">
                {MONTH_NAMES.map((name, idx) => {
                  const m = idx + 1
                  const active = ruleMonths.includes(m)
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => toggleRuleMonth(m)}
                      className={`rounded px-2 py-1 font-medium transition-colors ${
                        active ? 'bg-primary text-primary-foreground' : 'border bg-background hover:bg-muted'
                      }`}
                    >
                      {name}
                    </button>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label={t('Priorität', 'Priority')}
                  value={ruleType}
                  onChange={e => setRuleType(e.target.value as 'must_have' | 'nice_to_have')}
                  className="rounded border bg-background px-2 py-1.5 text-xs"
                >
                  <option value="must_have">{t('Muss (Pflicht)', 'Must have')}</option>
                  <option value="nice_to_have">{t('Wunsch (Bevorzugt)', 'Nice to have')}</option>
                </select>
                <select
                  aria-label={t('Dauer-Art', 'Duration type')}
                  value={ruleDurationMode}
                  onChange={e => setRuleDurationMode(e.target.value as 'min' | 'exact')}
                  className="rounded border bg-background px-2 py-1.5 text-xs"
                >
                  <option value="min">{t('Mindestens', 'At least')}</option>
                  <option value="exact">{t('Genau', 'Exactly')}</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={ruleDays}
                  onChange={e => setRuleDays(Math.max(1, Number(e.target.value)))}
                  aria-label={t('Anzahl Urlaubstage', 'Number of vacation days')}
                  className="w-16 rounded border bg-background px-2 py-1.5 text-center text-xs"
                />
                <span className="text-muted-foreground">{t('Urlaubstage', 'vacation days')}</span>
                <input
                  type="text"
                  placeholder={t('Bezeichnung (z.B. Sommerurlaub)', 'Label (e.g. Summer trip)')}
                  value={ruleLabel}
                  onChange={e => setRuleLabel(e.target.value)}
                  className="min-w-0 w-full sm:w-auto sm:min-w-[140px] sm:flex-1 rounded border bg-background px-2.5 py-2 sm:px-2 sm:py-1.5 text-xs"
                />
                <Button type="button" size="sm" variant="secondary" onClick={handleAddRule} className="w-full sm:w-auto min-h-9 sm:min-h-0">
                  <Plus className="h-3.5 w-3.5" /> {t('Einschließen', 'Include')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">{t('Von:', 'From:')}</span>
                <input
                  type="date"
                  value={ruleStartDate}
                  onChange={e => setRuleStartDate(e.target.value)}
                  className="rounded border bg-background px-2 py-1.5 text-xs"
                />
              </label>
              <label className="flex items-center gap-1">
                <span className="text-muted-foreground">{t('Bis:', 'To:')}</span>
                <input
                  type="date"
                  value={ruleEndDate}
                  onChange={e => setRuleEndDate(e.target.value)}
                  className="rounded border bg-background px-2 py-1.5 text-xs"
                />
              </label>
              <select
                aria-label={t('Zeitraum-Modus', 'Range mode')}
                value={ruleDurationMode}
                onChange={e => setRuleDurationMode(e.target.value as 'min' | 'exact')}
                className="rounded border bg-background px-2 py-1.5 text-xs"
              >
                <option value="min">{t('Kompletter Zeitraum frei', 'Entire range off')}</option>
                <option value="exact">{t('Genau X Urlaubstage darin', 'Exactly X vacation days inside')}</option>
              </select>
              {ruleDurationMode === 'exact' && (
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={ruleDays}
                  onChange={e => setRuleDays(Math.max(1, Number(e.target.value)))}
                  className="w-14 rounded border bg-background px-2 py-1.5 text-center text-xs"
                />
              )}
              <input
                type="text"
                placeholder={t('Name (z.B. Betriebsferien)', 'Name (e.g. Company shutdown)')}
                value={ruleLabel}
                onChange={e => setRuleLabel(e.target.value)}
                className="min-w-0 w-full sm:w-auto sm:min-w-[130px] sm:flex-1 rounded border bg-background px-2.5 py-2 sm:px-2 sm:py-1.5 text-xs"
              />
              <Button type="button" size="sm" variant="secondary" onClick={handleAddRule} className="w-full sm:w-auto min-h-9 sm:min-h-0">
                <Plus className="h-3.5 w-3.5" /> {t('Einschließen', 'Include')}
              </Button>
            </div>
          )}

          {prefs.periodPreferences.length > 0 && (
            <div className="space-y-1.5 pt-1">
              {prefs.periodPreferences.map((r, idx) => (
                <div key={r.id ?? idx} className="flex items-center justify-between gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant={r.type === 'nice_to_have' ? 'secondary' : 'default'} className="text-[10px]">
                      {r.type === 'exact_range'
                        ? t('Fester Zeitraum', 'Fixed range')
                        : r.type === 'must_have'
                          ? t('Pflicht', 'Required')
                          : t('Wunsch', 'Preferred')}
                    </Badge>
                    <span className="font-medium">{r.label}</span>
                    <span className="text-muted-foreground">
                      {r.type === 'exact_range'
                        ? r.exactDays
                          ? t(`(${r.exactDays} Tage in ${r.startDate} – ${r.endDate})`, `(${r.exactDays} days in ${r.startDate} – ${r.endDate})`)
                          : `(${r.startDate} ${t('bis', 'to')} ${r.endDate})`
                        : t(
                            `(${r.exactDays ? `Genau ${r.exactDays}` : `Mind. ${r.minDuration}`} Urlaubstage in ${r.months.map(m => MONTH_NAMES[m - 1]).join(', ')})`,
                            `(${r.exactDays ? `Exactly ${r.exactDays}` : `Min. ${r.minDuration}`} vacation days in ${r.months.map(m => MONTH_NAMES[m - 1]).join(', ')})`,
                          )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveRule(idx)}
                    className="text-muted-foreground hover:text-destructive p-1"
                    aria-label={t('Vorgabe entfernen', 'Remove rule')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 4. Grund-Toggles */}
        <div className="mb-4 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          {([
            { key: 'preferBridgeDays', label: t('Brückentage bevorzugen', 'Prefer bridge days') },
            { key: 'distributeEvenly', label: t('Gleichmäßig verteilen', 'Distribute evenly') },
            { key: 'halfDaysChristmas', label: t('½ Tage Heiligabend/Silvester', '½ days Dec 24 & Dec 31') },
            { key: 'allowSingleDayBridges', label: t('Einzelne Brückentage erlauben', 'Allow single bridge days') },
          ] as const).map(({ key, label }) => (
            <label key={key} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-1 text-xs sm:text-sm">
              <Switch
                checked={Boolean(prefs[key])}
                onCheckedChange={v => setPrefs(p => ({ ...p, [key]: v }))}
              />
              <span className="min-w-0">{label}</span>
            </label>
          ))}
          <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-1 text-xs sm:text-sm">
            <Switch checked={overwrite} onCheckedChange={setOverwrite} />
            <span className="min-w-0">{t('Vorhandene überschreiben', 'Overwrite existing days')}</span>
          </label>
        </div>

        {/* 5. Aufklappbare Erweiterte Profi-Konfiguration (<details> / <summary>) */}
        <details className="group mb-4 rounded-xl border bg-muted/20 p-3 text-xs">
          <summary className="flex cursor-pointer list-none items-center justify-between font-semibold text-foreground">
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-primary" />
              {t('Erweiterte Konfiguration: Planungs-Startdatum, Sperrzeiträume, Blockgrößen & Effizienz', 'Advanced configuration: Start date, blackout dates, block sizes & efficiency')}
              {activeAdvancedCount > 0 && (
                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                  {activeAdvancedCount} {t('aktiv', 'active')}
                </span>
              )}
            </span>
            <span className="text-muted-foreground transition-transform group-open:rotate-180">▼</span>
          </summary>

          <div className="mt-3.5 space-y-4 border-t pt-3.5">
            {/* A. Planungs-Zeitfenster / Startpunkt */}
            <div className="space-y-2">
              <span className="font-semibold text-foreground block">
                {t('Ab wann soll der Algorithmus das Maximum herausholen?', 'When should the optimizer start planning?')}
              </span>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                {([
                  { id: 'today', label: t('Ab heute', 'From today'), sub: t('Standard für laufendes Jahr', 'Default for current year') },
                  { id: 'year_start', label: t('Ab Jahresbeginn', 'From Jan 1'), sub: isEn ? `Jan 1 – Dec 31, ${year}` : `01.01.${year} – 31.12.${year}` },
                  {
                    id: 'after_last_vacation',
                    label: t('Nach letztem Urlaub', 'After last planned leave'),
                    sub: lastPlannedVacationDate
                      ? t(
                          `Ab nach dem ${format(parseISO(lastPlannedVacationDate), 'dd.MM.', { locale: dateLocale })}`,
                          `After ${format(parseISO(lastPlannedVacationDate), 'MMM d', { locale: dateLocale })}`,
                        )
                      : t('Noch kein Urlaub geplant', 'No vacation planned yet'),
                  },
                  { id: 'custom_date', label: t('Ab Wunsch-Datum', 'Custom date'), sub: t('Freier Start- & Endtag', 'Custom start & end date') },
                ] as const).map(opt => {
                  const active = (prefs.planStartMode ?? 'today') === opt.id
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updatePlanStartMode(opt.id)}
                      aria-pressed={active}
                      className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        active ? 'border-primary bg-primary/10 font-medium ring-1 ring-primary' : 'bg-background hover:bg-muted/60'
                      }`}
                    >
                      <div>{opt.label}</div>
                      <div className="text-[10px] text-muted-foreground">{opt.sub}</div>
                    </button>
                  )
                })}
              </div>

              {(prefs.planStartMode === 'custom_date' || prefs.customEndDate) && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-background p-2.5">
                  <label className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">{t('Startdatum:', 'Start date:')}</span>
                    <input
                      type="date"
                      min={`${year}-01-01`}
                      max={`${year}-12-31`}
                      value={prefs.customStartDate ?? `${year}-01-01`}
                      onChange={e => setPrefs(p => ({ ...p, planStartMode: 'custom_date', customStartDate: e.target.value }))}
                      className="rounded border bg-background px-2 py-1"
                    />
                  </label>
                  <label className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">{t('Planen bis (optional):', 'Plan until (optional):')}</span>
                    <input
                      type="date"
                      min={`${year}-01-01`}
                      max={`${year}-12-31`}
                      value={prefs.customEndDate ?? `${year}-12-31`}
                      onChange={e => setPrefs(p => ({ ...p, customEndDate: e.target.value || null }))}
                      className="rounded border bg-background px-2 py-1"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* B. Exakte Sperrzeiträume & Tage ausschließen */}
            <div className="space-y-2">
              <span className="font-semibold text-foreground flex items-center gap-1.5">
                <Ban className="h-3.5 w-3.5 text-destructive" />
                {t('Genaue Tage oder Zeiträume ausschließen (Urlaubssperre / wichtige Termine)', 'Exclude exact days or ranges (blackout periods / key events)')}
              </span>
              <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-background p-2.5">
                <label className="flex items-center gap-1">
                  <span className="text-muted-foreground">{t('Von:', 'From:')}</span>
                  <input
                    type="date"
                    value={excludeStart}
                    onChange={e => {
                      setExcludeStart(e.target.value)
                      if (e.target.value > excludeEnd) setExcludeEnd(e.target.value)
                    }}
                    className="rounded border bg-background px-2 py-1"
                  />
                </label>
                <label className="flex items-center gap-1">
                  <span className="text-muted-foreground">{t('Bis:', 'To:')}</span>
                  <input
                    type="date"
                    value={excludeEnd}
                    onChange={e => setExcludeEnd(e.target.value)}
                    className="rounded border bg-background px-2 py-1"
                  />
                </label>
                <input
                  type="text"
                  placeholder={t('Grund (z.B. Projekt-Phase, Messe)', 'Reason (e.g. Project freeze, Conference)')}
                  value={excludeLabel}
                  onChange={e => setExcludeLabel(e.target.value)}
                  className="min-w-0 w-full sm:w-auto sm:min-w-[140px] sm:flex-1 rounded border bg-background px-2.5 py-2 sm:px-2 sm:py-1 text-xs"
                />
                <Button type="button" size="sm" variant="outline" onClick={handleAddExcludeRange} className="h-9 sm:h-7 w-full sm:w-auto text-xs">
                  <Plus className="h-3.5 w-3.5" /> {t('Zeitraum sperren', 'Block range')}
                </Button>
              </div>

              {(prefs.excludedDateRanges?.length ?? 0) > 0 && (
                <div className="space-y-1">
                  {prefs.excludedDateRanges!.map((ex, idx) => (
                    <div key={ex.id ?? idx} className="flex items-center justify-between rounded border border-destructive/30 bg-destructive/5 px-2.5 py-1">
                      <span>
                        <strong>{ex.label}</strong>: {format(parseISO(ex.startDate), isEn ? 'yyyy-MM-dd' : 'dd.MM.yyyy', { locale: dateLocale })} – {format(parseISO(ex.endDate), isEn ? 'yyyy-MM-dd' : 'dd.MM.yyyy', { locale: dateLocale })}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveExcludeRange(idx)}
                        className="text-muted-foreground hover:text-destructive p-0.5"
                        aria-label={t('Sperrzeitraum löschen', 'Delete blackout period')}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div>
                <span className="block text-muted-foreground mb-1">{t('Oder ganze Monate ausschließen:', 'Or exclude entire months:')}</span>
                <div className="flex flex-wrap gap-1">
                  {MONTH_NAMES.map((name, idx) => {
                    const m = idx + 1
                    const avoided = (prefs.avoidMonths ?? []).includes(m)
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => toggleAvoidMonth(m)}
                        className={`rounded px-2 py-1 font-medium transition-colors ${
                          avoided ? 'bg-destructive text-destructive-foreground' : 'border bg-background hover:bg-muted'
                        }`}
                      >
                        {avoided ? `✕ ${name}` : name}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <span className="block text-muted-foreground mb-1">{t('Bevorzugte Reisemonate (weiche Priorität):', 'Preferred travel months (soft priority):')}</span>
                <div className="flex flex-wrap gap-1">
                  {MONTH_NAMES.map((name, idx) => {
                    const m = idx + 1
                    const preferred = (prefs.preferredMonths ?? []).includes(m)
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => togglePreferredMonth(m)}
                        className={`rounded px-2 py-1 font-medium transition-colors ${
                          preferred ? 'bg-emerald-600 text-white' : 'border bg-background hover:bg-muted'
                        }`}
                      >
                        {preferred ? `★ ${name}` : name}
                      </button>
                    )
                  })}
                </div>
              </div>

              <p className="text-[11px] text-muted-foreground">
                {t(
                  'Hinweis: Pflicht-Zeiträume (Abschnitt 3) haben immer Vorrang vor Sperrzeiträumen und ausgeschlossenen Monaten.',
                  'Note: Required periods (section 3) always take priority over blocked ranges and excluded months.',
                )}
              </p>
            </div>

            {/* C. Block-Längen, Reserve, Mindestabstand, Mindest-Effizienz & Haupturlaub */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <label className="space-y-1">
                <span className="text-muted-foreground block">{t('Min. Tage/Block', 'Min days/block')}</span>
                <input
                  type="number" min={1} max={30}
                  value={prefs.minDaysPerBlock}
                  onChange={e => setPrefs(p => ({ ...p, minDaysPerBlock: Math.max(1, Number(e.target.value)) }))}
                  className="min-h-9 w-full rounded border bg-background px-2 py-1 text-center"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground block">{t('Max. Tage/Block', 'Max days/block')}</span>
                <input
                  type="number" min={1} max={60}
                  value={prefs.maxDaysPerBlock ?? ''}
                  placeholder="∞"
                  onChange={e => setPrefs(p => ({ ...p, maxDaysPerBlock: e.target.value ? Number(e.target.value) : null }))}
                  className="min-h-9 w-full rounded border bg-background px-2 py-1 text-center"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground block">{t('Reserve zurückhalten', 'Keep reserve days')}</span>
                <input
                  type="number" min={0} max={30}
                  value={prefs.reserveDaysToKeep ?? 0}
                  onChange={e => setPrefs(p => ({ ...p, reserveDaysToKeep: Math.max(0, Number(e.target.value)) }))}
                  className="min-h-9 w-full rounded border bg-background px-2 py-1 text-center"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground block">{t('Mindestabstand (Tage)', 'Min gap (days)')}</span>
                <input
                  type="number" min={0} max={120}
                  value={prefs.minGapDaysBetweenBlocks ?? 14}
                  onChange={e => setPrefs(p => ({ ...p, minGapDaysBetweenBlocks: Math.max(0, Number(e.target.value)) }))}
                  className="min-h-9 w-full rounded border bg-background px-2 py-1 text-center"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground block">{t('Max. Anzahl Urlaube', 'Max number of breaks')}</span>
                <input
                  type="number" min={1} max={25}
                  value={prefs.maxBlocks ?? ''}
                  placeholder="∞"
                  onChange={e => setPrefs(p => ({ ...p, maxBlocks: e.target.value ? Math.max(1, Number(e.target.value)) : null }))}
                  className="min-h-9 w-full rounded border bg-background px-2 py-1 text-center"
                />
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground block">{t('Min. Effizienz-Faktor', 'Min efficiency factor')}</span>
                <select
                  value={prefs.minEfficiency ?? ''}
                  onChange={e => setPrefs(p => ({ ...p, minEfficiency: e.target.value ? Number(e.target.value) : null }))}
                  className="min-h-9 w-full rounded border bg-background px-2 py-1"
                >
                  <option value="">{t('Alle zulassen', 'Allow all')}</option>
                  <option value="1.5">{t('Mind. 1,5x', 'Min 1.5x')}</option>
                  <option value="2">{t('Mind. 2,0x', 'Min 2.0x')}</option>
                  <option value="2.5">{t('Mind. 2,5x', 'Min 2.5x')}</option>
                  <option value="3">{t('Mind. 3,0x (nur Top-Brücken)', 'Min 3.0x (top bridges only)')}</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground block">{t('Haupturlaub erzwingen', 'Enforce main break')}</span>
                <select
                  value={prefs.requireMainVacationDays ?? ''}
                  onChange={e => setPrefs(p => ({ ...p, requireMainVacationDays: e.target.value ? Number(e.target.value) : null }))}
                  className="min-h-9 w-full rounded border bg-background px-2 py-1"
                >
                  <option value="">{t('Automatisch', 'Automatic')}</option>
                  <option value="5">{t('Mind. 1 Woche (5 UT)', 'Min 1 week (5 VD)')}</option>
                  <option value="8">{t('Mind. 2 Wochen (8+ UT)', 'Min 2 weeks (8+ VD)')}</option>
                  <option value="12">{t('Mind. 3 Wochen (12+ UT)', 'Min 3 weeks (12+ VD)')}</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-muted-foreground block">{t('Notizen im Kalender', 'Calendar notes')}</span>
                <select
                  value={prefs.noteHandling}
                  onChange={e => setPrefs(p => ({ ...p, noteHandling: e.target.value as NoteHandling }))}
                  className="min-h-9 w-full rounded border bg-background px-2 py-1"
                >
                  <option value="avoid">{t('Bei Urlaub meiden', 'Avoid on vacation')}</option>
                  <option value="prefer">{t('Für Urlaub bevorzugen', 'Prefer for vacation')}</option>
                  <option value="ignore">{t('Ignorieren', 'Ignore')}</option>
                </select>
              </label>
            </div>
          </div>
        </details>

        <Button onClick={handleGenerate} disabled={loading} className="w-full mb-4">
          {loading
            ? t('Optimaler Plan wird berechnet…', 'Calculating optimal plan…')
            : t('✨ Optimalen Urlaubsplan berechnen', '✨ Calculate optimal vacation plan')}
        </Button>

        {error && <p className="text-destructive text-sm mb-3">{error}</p>}

        {suggestions.length > 0 && (
          <>
            {/* Gesamt-Zusammenfassung + Interaktive Kalender-Vorschau Button */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-primary/5 p-3 text-sm">
              <div>
                <span className="font-semibold text-primary">{t('Ergebnis:', 'Result:')}</span>{' '}
                {t('Aus', 'From')} <strong>{formatDays(totalSuggestedCost, language)} {t('Urlaubstagen', 'vacation days')}</strong>
                {hasPartnerSuggestedDays && selectedPartner && (
                  <span>
                    {' '}
                    (+ <strong>{formatDays(totalPartnerSuggestedCost, language)} {t('UT', 'VD')}</strong> {t('von', 'from')} {selectedPartner.label})
                  </span>
                )}{' '}
                {t('holst du', 'you get')}{' '}
                <strong className="text-green-600 dark:text-green-400">{totalFreeDaysGained} {t('freie Tage', 'days off')}</strong> {t('heraus!', 'in total!')}
                <span className="ml-2 text-xs text-muted-foreground">
                  (Ø {avgEfficiency.toFixed(1)}x {t('Effizienz', 'efficiency')} · {suggestions.length} {suggestions.length === 1 ? t('Zeitraum', 'period') : t('Zeiträume', 'periods')})
                </span>
              </div>
              {onOpenCalendarPreview && (
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  className="bg-teal-600 hover:bg-teal-700 text-white gap-1.5"
                  onClick={() => onOpenCalendarPreview(suggestions, overwrite)}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  {t('Auf Kalender interaktiv ziehen & prüfen', 'Preview & drag interactively on calendar')}
                </Button>
              )}
            </div>

            <div className="space-y-2.5 mb-4">
              {suggestions.map((s, i) => {
                const isApplied = s.vacationDays.length > 0 && getMissingVacationDays(s).length === 0
                const removable = isApplied && Boolean(addedByBlock[i])
                const isExpanded = expandedBlock === i
                const partnerDays = s.partnerVacationDays ?? []
                const hasPartnerDays = partnerDays.length > 0
                const partnerCanEdit = Boolean(selectedPartner?.permission === 'edit' && selectedPartner?.token && onApplyPartner)
                const spanText = s.startDate && s.endDate
                  ? `${format(parseISO(s.startDate), isEn ? 'MMM d, yyyy' : 'dd.MM.yyyy', { locale: dateLocale })} – ${format(parseISO(s.endDate), isEn ? 'MMM d, yyyy' : 'dd.MM.yyyy', { locale: dateLocale })}`
                  : ''

                return (
                  <div key={s.id ?? i} className="flex flex-col gap-2.5 rounded-lg border bg-card p-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold">{s.label}</span>
                        <span className="text-xs text-muted-foreground">{weekLabel(s.vacationDays.length > 0 ? s.vacationDays : partnerDays, language)}</span>
                        <Badge variant={s.efficiency >= 2 ? 'default' : 'secondary'} className="text-xs">
                          {s.efficiency.toFixed(1)}x {t('Effizienz', 'efficiency')}
                        </Badge>
                        {s.highlights?.map(tag => (
                          <Badge key={tag} variant="outline" className="text-[10px]">
                            {tag}
                          </Badge>
                        ))}
                        {s.inSchoolHolidays && !(s.highlights ?? []).includes('Schulferien') && (
                          <Badge variant="outline" className="text-[11px] border-amber-400 text-amber-700 dark:text-amber-300">
                            🏫 {t('In den Schulferien', 'During school holidays')}
                          </Badge>
                        )}
                        {Boolean(s.partnerFreeOverlapDays && s.partnerFreeOverlapDays > 0) && (
                          <Badge variant="outline" className="text-[11px] border-emerald-500/50 text-emerald-700 dark:text-emerald-300">
                            🤝 {s.partnerFreeOverlapDays} {t('Tage gemeinsam frei', 'shared days off')}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs font-medium text-foreground/90 mb-0.5">
                        {hasPartnerDays && selectedPartner ? (
                          <>
                            {t('Du', 'You')}: {formatDays(s.cost, language)} {t('UT', 'VD')} · {selectedPartner.label}: {formatDays(s.partnerCost ?? 0, language)} {t('UT', 'VD')} →{' '}
                            <span className="text-green-600 dark:text-green-400 font-semibold">{s.freeDaysGained} {t('Tage gemeinsam frei', 'shared days off')}</span>
                          </>
                        ) : (
                          <>
                            {formatDays(s.cost, language)} {t(`Urlaubstag${s.cost !== 1 ? 'e' : ''}`, `vacation day${s.cost !== 1 ? 's' : ''}`)} →{' '}
                            <span className="text-green-600 dark:text-green-400 font-semibold">{s.freeDaysGained} {t('freie Tage am Stück', 'consecutive days off')}</span>
                          </>
                        )}
                        {spanText && <span className="text-muted-foreground font-normal"> ({spanText})</span>}
                      </p>
                      {s.reason && (
                        <p className="text-xs text-muted-foreground mb-1.5">{s.reason}</p>
                      )}

                      {/* Quick interactive resize/move controls right inside the dialog */}
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] pt-0.5">
                        {s.vacationDays.length > 0 && (
                          <>
                            <div className="inline-flex items-center rounded border bg-muted/40 px-1 py-0.5 gap-0.5" title={t('Starttag verschieben', 'Shift start day')}>
                              <span className="text-muted-foreground px-1">{t('Start:', 'Start:')}</span>
                              <button type="button" onClick={() => handleAdjustBlock(i, 'start', -1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-background rounded px-1.5 font-bold" title={t('1 Tag früher starten', 'Start 1 day earlier')}>{t('−1T', '−1d')}</button>
                              <button type="button" onClick={() => handleAdjustBlock(i, 'start', 1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-background rounded px-1.5 font-bold" title={t('1 Tag später starten', 'Start 1 day later')}>{t('+1T', '+1d')}</button>
                            </div>
                            <div className="inline-flex items-center rounded border bg-muted/40 px-1 py-0.5 gap-0.5" title={t('Gesamten Block verschieben', 'Shift entire block')}>
                              <button type="button" onClick={() => handleAdjustBlock(i, 'move', -1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-background rounded px-1.5 flex items-center justify-center" title={t('Block 1 Tag nach vorne schieben', 'Move block 1 day earlier')}><ChevronLeft className="h-3 w-3" /></button>
                              <span className="text-muted-foreground px-1">{t('Schieben', 'Shift')}</span>
                              <button type="button" onClick={() => handleAdjustBlock(i, 'move', 1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-background rounded px-1.5 flex items-center justify-center" title={t('Block 1 Tag nach hinten schieben', 'Move block 1 day later')}><ChevronRight className="h-3 w-3" /></button>
                            </div>
                            <div className="inline-flex items-center rounded border bg-muted/40 px-1 py-0.5 gap-0.5" title={t('Endtag verschieben', 'Shift end day')}>
                              <span className="text-muted-foreground px-1">{t('Ende:', 'End:')}</span>
                              <button type="button" onClick={() => handleAdjustBlock(i, 'end', -1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-background rounded px-1.5 font-bold" title={t('1 Tag kürzer', '1 day shorter')}>{t('−1T', '−1d')}</button>
                              <button type="button" onClick={() => handleAdjustBlock(i, 'end', 1)} className="min-h-8 min-w-8 sm:min-h-0 sm:min-w-0 hover:bg-background rounded px-1.5 font-bold" title={t('1 Tag länger', '1 day longer')}>{t('+1T', '+1d')}</button>
                            </div>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setExpandedBlock(isExpanded ? null : i)}
                          className="ml-1 text-primary hover:underline"
                        >
                          {isExpanded
                            ? t('Tage ausblenden ▲', 'Hide days ▲')
                            : t(`Alle ${s.vacationDays.length + partnerDays.length} Tage ▼`, `All ${s.vacationDays.length + partnerDays.length} days ▼`)}
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
                          {s.vacationDays.length > 0 && (
                            <ul className="text-xs text-muted-foreground space-y-0.5 border-l-2 border-primary/30 pl-2">
                              {hasPartnerDays && (
                                <li className="font-semibold text-foreground">{t(`Deine Tage (${s.vacationDays.length}):`, `Your days (${s.vacationDays.length}):`)}</li>
                              )}
                              {s.vacationDays.map(d => (
                                <li key={d}>{format(parseISO(d), isEn ? 'yyyy-MM-dd (EEEE)' : 'dd.MM.yyyy (EEEE)', { locale: dateLocale })} · {t('KW', 'Wk')} {getISOWeek(parseISO(d))}</li>
                              ))}
                            </ul>
                          )}
                          {hasPartnerDays && selectedPartner && (
                            <ul className="text-xs text-muted-foreground space-y-0.5 border-l-2 border-emerald-500/40 pl-2">
                              <li className="font-semibold text-foreground">
                                {t(`Tage für ${selectedPartner.label} (${partnerDays.length}):`, `Days for ${selectedPartner.label} (${partnerDays.length}):`)}
                              </li>
                              {partnerDays.map(d => (
                                <li key={d}>{format(parseISO(d), isEn ? 'yyyy-MM-dd (EEEE)' : 'dd.MM.yyyy (EEEE)', { locale: dateLocale })} · {t('KW', 'Wk')} {getISOWeek(parseISO(d))}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col gap-1.5 w-full sm:w-auto shrink-0">
                      {hasPartnerDays && partnerCanEdit ? (
                        <>
                          <Button
                            size="sm"
                            variant={isApplied ? 'secondary' : 'default'}
                            onClick={() => void handleApplyOneBoth(i)}
                            disabled={busy || partnerApplying || isApplied}
                            className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            {isApplied ? t('✓ Übernommen', '✓ Applied') : t('Beide übernehmen', 'Apply both')}
                          </Button>
                          {!isApplied && s.vacationDays.length > 0 && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleApplyOne(i)}
                              disabled={busy}
                              className="w-full sm:w-auto text-xs"
                            >
                              {t('Nur meine', 'Only mine')}
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          {s.vacationDays.length > 0 && (
                            <Button
                              size="sm"
                              variant={isApplied ? 'secondary' : 'default'}
                              onClick={() => removable ? handleRemoveOne(i) : handleApplyOne(i)}
                              disabled={busy || (isApplied && !removable)}
                              aria-pressed={isApplied}
                              title={removable ? t('Klicken, um den Vorschlag wieder zu entfernen', 'Click to remove this suggestion') : undefined}
                              className="w-full sm:w-auto shrink-0"
                            >
                              {removable
                                ? <>{t('✓ Übernommen', '✓ Applied')} <X className="h-3.5 w-3.5" /></>
                                : isApplied
                                  ? t('✓ Bereits geplant', '✓ Already planned')
                                  : t('Übernehmen', 'Apply')}
                            </Button>
                          )}
                          {hasPartnerDays && selectedPartner && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void handleCopyPartnerDates(partnerDays, `blk-${i}`)}
                              className="w-full sm:w-auto text-xs gap-1"
                            >
                              {copiedPartnerKey === `blk-${i}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                              {copiedPartnerKey === `blk-${i}` ? t('Kopiert!', 'Copied!') : t(`${selectedPartner.label}-Tage kopieren`, `Copy ${selectedPartner.label}’s days`)}
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
              {onOpenCalendarPreview && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenCalendarPreview(suggestions, overwrite)}
                  className="w-full sm:w-auto gap-1.5 border-teal-500/50 text-teal-700 dark:text-teal-300"
                >
                  <MapIcon className="h-4 w-4" />
                  {t('Auf dem Kalender einblenden & ziehen', 'Show & drag on calendar')}
                </Button>
              )}
              <div className="flex flex-wrap gap-2 sm:ml-auto">
                {hasPartnerSuggestedDays && selectedPartner?.permission === 'edit' && selectedPartner?.token && onApplyPartner ? (
                  <>
                    <Button
                      onClick={() => void handleApplyAllWithPartner()}
                      disabled={busy || partnerApplying}
                      className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      {partnerApplying ? t('Wird übertragen…', 'Syncing…') : t('Alle in beide Kalender übernehmen', 'Apply all to both calendars')}
                    </Button>
                    <Button variant="outline" onClick={handleApplyAll} disabled={busy} className="w-full sm:w-auto">
                      {t('Nur in meinen Kalender', 'Only in my calendar')}
                    </Button>
                  </>
                ) : (
                  <>
                    {hasPartnerSuggestedDays && selectedPartner && (
                      <Button
                        variant="outline"
                        onClick={() =>
                          void handleCopyPartnerDates(
                            [...new Set(suggestions.flatMap(s => s.partnerVacationDays ?? []))].sort(),
                            'all-partner',
                          )
                        }
                        className="w-full sm:w-auto gap-1"
                      >
                        {copiedPartnerKey === 'all-partner' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                        {copiedPartnerKey === 'all-partner' ? t('Kopiert!', 'Copied!') : t(`${selectedPartner.label}-Tage kopieren`, `Copy ${selectedPartner.label}’s days`)}
                      </Button>
                    )}
                    <Button variant="outline" onClick={handleApplyAll} disabled={busy} className="w-full sm:w-auto">
                      {hasPartnerSuggestedDays ? t('Meine Tage übernehmen', 'Apply my days') : t('Alle übernehmen', 'Apply all')}
                    </Button>
                  </>
                )}
                <Button onClick={onClose} className="w-full sm:w-auto">{t('Schließen', 'Close')}</Button>
              </div>
            </div>
          </>
        )}

        {suggestions.length === 0 && !loading && !error && (
          <p className="text-sm text-muted-foreground text-center py-4">
            {t(
              'Wähle deine Strategie und klicke auf „Optimalen Urlaubsplan berechnen“.',
              'Choose your strategy and click "Calculate optimal vacation plan".',
            )}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
