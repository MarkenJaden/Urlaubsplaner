'use client'

import { useMemo, useState } from 'react'
import { eachDayOfInterval, format, parseISO } from 'date-fns'
import { de } from 'date-fns/locale'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { MonthGrid } from './month-grid'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  useCalendarViewState,
  getHolidayDisplayName,
  type CalendarViewSharedProps,
} from './use-calendar-view-state'
import {
  countWorkDaysInMonth,
  DEFAULT_WORK_DAYS,
  formatDays,
  holidayDateSet,
  vacationDayCost,
} from '@/lib/vacation-accounting'

interface QuarterViewProps extends CalendarViewSharedProps {
  showOtherMonthDays: boolean
}

const QUARTERS = [
  { index: 0, label: 'Q1', rangeLabel: 'Jan – Mär', months: [0, 1, 2] },
  { index: 1, label: 'Q2', rangeLabel: 'Apr – Jun', months: [3, 4, 5] },
  { index: 2, label: 'Q3', rangeLabel: 'Jul – Sep', months: [6, 7, 8] },
  { index: 3, label: 'Q4', rangeLabel: 'Okt – Dez', months: [9, 10, 11] },
] as const

export function QuarterView(props: QuarterViewProps) {
  const {
    year,
    todayKey,
    selectedDayKey,
    rangeAnchorKey,
    entries,
    publicHolidays,
    schoolHolidays,
    workDays = DEFAULT_WORK_DAYS,
    halfDaysChristmas = true,
    countWeekendsAsVacation = false,
    showHeatmap,
    showPublicHolidays,
    showSchoolHolidays,
    bridgeDaySet,
    bridgeDayMap,
    showBridgeDays,
    showOtherMonthDays,
    overBudgetDates,
    selectedType,
    onHover,
    onSelectDate,
  } = props

  const activeTodayKey = todayKey ?? format(new Date(), 'yyyy-MM-dd')
  const todayYear = Number(activeTodayKey.slice(0, 4))
  const currentQuarter = Math.floor((Number(activeTodayKey.slice(5, 7)) - 1) / 3)

  const [quarterIndex, setQuarterIndex] = useState(() =>
    year === todayYear ? currentQuarter : 0,
  )

  const {
    heatmapData,
    comparisonByDate,
    sharedByDate,
    suggestionPreviewByDate,
    dragSelectedDates,
    isDraggingRange,
    visiblePublicHolidays,
    visibleSchoolHolidays,
    handleCellPointerDown,
    handleCellToggle,
  } = useCalendarViewState(props)

  const activeQuarter = QUARTERS[quarterIndex] ?? QUARTERS[0]
  const quarterStartKey = `${year}-${String(activeQuarter.months[0] + 1).padStart(2, '0')}-01`
  const quarterEndDate = new Date(year, activeQuarter.months[2] + 1, 0)
  const quarterEndKey = format(quarterEndDate, 'yyyy-MM-dd')

  const holidayDates = useMemo(() => holidayDateSet(publicHolidays), [publicHolidays])
  const accountingOptions = useMemo(
    () => ({
      holidayDates,
      halfDaysChristmas,
      countWeekendsAsVacation,
      workDays,
    }),
    [holidayDates, halfDaysChristmas, countWeekendsAsVacation, workDays],
  )

  const quarterStats = useMemo(() => {
    const workdaysCount = activeQuarter.months.reduce<number>(
      (sum, m) => sum + countWorkDaysInMonth(year, m, accountingOptions),
      0,
    )

    const vacSeen = new Set<string>()
    let vacationUsed = 0
    for (const e of entries) {
      if (e.type !== 'vacation') continue
      const k = e.date.slice(0, 10)
      if (k < quarterStartKey || k > quarterEndKey || vacSeen.has(k)) continue
      vacSeen.add(k)
      vacationUsed += vacationDayCost(k, accountingOptions)
    }

    const quarterHolidays = visiblePublicHolidays.filter(
      h => h.startDate <= quarterEndKey && h.endDate >= quarterStartKey,
    )
    const quarterHolidayDates = new Set<string>()
    for (const h of quarterHolidays) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(h.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(h.endDate)) continue
      for (const d of eachDayOfInterval({ start: parseISO(h.startDate), end: parseISO(h.endDate) })) {
        const k = format(d, 'yyyy-MM-dd')
        if (k >= quarterStartKey && k <= quarterEndKey) quarterHolidayDates.add(k)
      }
    }

    const bridgeCount = showBridgeDays
      ? [...bridgeDaySet].filter(k => k >= quarterStartKey && k <= quarterEndKey).length
      : 0

    const quarterSchool = visibleSchoolHolidays.filter(
      h => h.startDate <= quarterEndKey && h.endDate >= quarterStartKey,
    )

    return {
      workdaysCount,
      vacationUsed,
      holidaysCount: quarterHolidayDates.size,
      bridgeCount,
      quarterHolidays,
      quarterSchool,
    }
  }, [
    activeQuarter,
    year,
    accountingOptions,
    entries,
    quarterStartKey,
    quarterEndKey,
    visiblePublicHolidays,
    visibleSchoolHolidays,
    showBridgeDays,
    bridgeDaySet,
  ])

  return (
    <div className="relative space-y-3">
      {isDraggingRange && dragSelectedDates && dragSelectedDates.size > 1 && (
        <div
          role="status"
          className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-full border bg-card/95 px-4 py-1.5 text-xs font-semibold shadow-lg backdrop-blur"
        >
          {dragSelectedDates.size} Tage ausgewählt ({selectedType === 'vacation' ? '🌴 Urlaub' : selectedType === 'gleittag' ? '⏰ Gleittag' : selectedType === 'special' ? '✨ Sonderurlaub / Frei' : '📝 Notiz / Event'}) – Loslassen zum Anwenden
        </div>
      )}

      {/* Quarter Switcher & Stats */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 shadow-2xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            disabled={quarterIndex === 0}
            onClick={() => setQuarterIndex(q => Math.max(0, q - 1))}
            aria-label="Vorheriges Quartal"
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <div className="inline-flex items-center rounded-lg border bg-background p-0.5" role="group" aria-label="Quartal auswählen">
            {QUARTERS.map(q => (
              <button
                key={q.label}
                type="button"
                onClick={() => setQuarterIndex(q.index)}
                aria-pressed={quarterIndex === q.index}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  quarterIndex === q.index
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="font-bold">{q.label}</span>{' '}
                <span className="hidden sm:inline opacity-85">({q.rangeLabel})</span>
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8"
            disabled={quarterIndex === 3}
            onClick={() => setQuarterIndex(q => Math.min(3, q + 1))}
            aria-label="Nächstes Quartal"
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
          {year === todayYear && quarterIndex !== currentQuarter && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={() => setQuarterIndex(currentQuarter)}
            >
              Aktuelles Quartal
            </Button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="secondary" className="px-2 py-0.5">
            Urlaub: {formatDays(quarterStats.vacationUsed)} T
          </Badge>
          <Badge variant="outline" className="px-2 py-0.5">
            Arbeitstage: {formatDays(quarterStats.workdaysCount)}
          </Badge>
          {showPublicHolidays && (
            <Badge variant="outline" className="px-2 py-0.5 border-emerald-500/40 text-emerald-700 dark:text-emerald-300">
              Feiertage: {quarterStats.holidaysCount}
            </Badge>
          )}
          {showBridgeDays && (
            <Badge variant="outline" className="px-2 py-0.5 border-orange-500/40 text-orange-700 dark:text-orange-300">
              Brückentage: {quarterStats.bridgeCount}
            </Badge>
          )}
        </div>
      </div>

      {/* 3 Spacious Month Grids */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {activeQuarter.months.map(monthIdx => {
          const monthDate = new Date(year, monthIdx, 1)
          return (
            <MonthGrid
              key={monthDate.toISOString()}
              date={monthDate}
              todayKey={todayKey}
              selectedDayKey={selectedDayKey}
              rangeAnchorKey={rangeAnchorKey}
              entries={entries}
              publicHolidays={visiblePublicHolidays}
              schoolHolidays={visibleSchoolHolidays}
              workDays={workDays}
              heatmapData={heatmapData}
              comparisonByDate={comparisonByDate}
              sharedByDate={sharedByDate}
              suggestionPreviewByDate={suggestionPreviewByDate}
              dragSelectedDates={dragSelectedDates}
              showHeatmap={showHeatmap}
              bridgeDaySet={bridgeDaySet}
              bridgeDayMap={bridgeDayMap}
              showBridgeDays={showBridgeDays}
              showOtherMonthDays={showOtherMonthDays}
              overBudgetDates={overBudgetDates}
              onToggle={handleCellToggle}
              onCellPointerDown={handleCellPointerDown}
              selectedType={selectedType}
              onHover={onHover}
              onSelectDate={onSelectDate}
            />
          )
        })}
      </div>

      {/* Quarter Holiday Overview */}
      {(quarterStats.quarterHolidays.length > 0 || quarterStats.quarterSchool.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 rounded-xl border border-border bg-card/70 p-3 text-xs">
          {showPublicHolidays && (
            <div className="space-y-1">
              <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                Feiertage in {activeQuarter.label} {year}
              </p>
              {quarterStats.quarterHolidays.length === 0 ? (
                <p className="text-muted-foreground">Keine gesetzlichen Feiertage in diesem Quartal.</p>
              ) : (
                <ul className="space-y-0.5 text-muted-foreground">
                  {quarterStats.quarterHolidays.map(h => (
                    <li key={h.id}>
                      <span className="font-medium text-foreground">
                        {format(parseISO(h.startDate), 'dd.MM. (EEE)', { locale: de })}:
                      </span>{' '}
                      {getHolidayDisplayName(h)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {showSchoolHolidays && (
            <div className="space-y-1">
              <p className="font-semibold text-amber-700 dark:text-amber-300">
                Schulferien in {activeQuarter.label} {year}
              </p>
              {quarterStats.quarterSchool.length === 0 ? (
                <p className="text-muted-foreground">Keine Schulferien in diesem Quartal.</p>
              ) : (
                <ul className="space-y-0.5 text-muted-foreground">
                  {quarterStats.quarterSchool.map(h => (
                    <li key={h.id}>
                      <span className="font-medium text-foreground">
                        {format(parseISO(h.startDate), 'dd.MM.', { locale: de })} – {format(parseISO(h.endDate), 'dd.MM.yyyy', { locale: de })}:
                      </span>{' '}
                      {getHolidayDisplayName(h)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
