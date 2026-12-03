'use client'

import { useMemo } from 'react'
import { format, getDaysInMonth, getISOWeek, parseISO } from 'date-fns'
import { de } from 'date-fns/locale'
import { StickyNote } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  useCalendarViewState,
  getHolidayDisplayName,
  type CalendarViewSharedProps,
} from './use-calendar-view-state'
import {
  countAnnualWorkDays,
  DEFAULT_WORK_DAYS,
  formatDays,
  holidayDateSet,
} from '@/lib/vacation-accounting'
import type { Holiday } from '@/types'

const MONTH_NAMES = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
] as const

const WEEKDAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'] as const
const WEEKDAY_FULL = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'] as const

function formatTitleDate(year: number, monthIdx: number, dayNumber: number, weekdayIndex: number): string {
  return `${String(dayNumber).padStart(2, '0')}.${String(monthIdx + 1).padStart(2, '0')}.${year} (${WEEKDAY_FULL[weekdayIndex]})`
}

function getHeatmapTint(value?: number): string {
  if (value === undefined || value <= 0) return ''
  if (value <= 0.25) return 'bg-lime-200/75 text-lime-950 dark:bg-lime-500/25 dark:text-lime-100'
  if (value <= 0.5) return 'bg-amber-200/85 text-amber-950 dark:bg-amber-500/35 dark:text-amber-50'
  if (value <= 0.75) return 'bg-orange-300/85 text-orange-950 dark:bg-orange-500/45 dark:text-white'
  return 'bg-rose-400/85 text-white dark:bg-rose-600/65 dark:text-white'
}

function summarizeSchoolHolidayPeriods(holidays: Holiday[], year: number): Array<{ label: string; range: string }> {
  const seen = new Set<string>()
  const sorted = [...holidays]
    .filter(h => /^\d{4}-\d{2}-\d{2}$/.test(h.startDate) && /^\d{4}-\d{2}-\d{2}$/.test(h.endDate))
    .sort((a, b) => a.startDate.localeCompare(b.startDate))

  const result: Array<{ label: string; range: string }> = []
  for (const h of sorted) {
    const rawName = getHolidayDisplayName(h).replace(/\s+20\d{2}$/, '').trim()
    const start = parseISO(h.startDate)
    const end = parseISO(h.endDate)
    const startFmt = start.getFullYear() !== year ? format(start, 'dd.MM.yyyy', { locale: de }) : format(start, 'dd.MM.', { locale: de })
    const endFmt = end.getFullYear() !== year || start.getFullYear() !== year
      ? format(end, 'dd.MM.yyyy', { locale: de })
      : format(end, 'dd.MM.', { locale: de })
    const range = h.startDate === h.endDate ? startFmt : `${startFmt} – ${endFmt}`
    const dedupKey = `${rawName}:${range}`
    if (seen.has(dedupKey)) continue
    seen.add(dedupKey)
    result.push({ label: rawName, range })
  }
  return result
}

export function CompanyCalendarView(props: CalendarViewSharedProps) {
  const {
    year,
    publicHolidays,
    schoolHolidays,
    workDays = DEFAULT_WORK_DAYS,
    halfDaysChristmas = true,
    countWeekendsAsVacation = false,
    regionLabel,
    showHeatmap,
    showSchoolHolidays,
    selectedType,
    onSelectDate,
  } = props

  const {
    dragSelectedDates,
    isDraggingRange,
    handleCellPointerDown,
    handleCellToggle,
    getCellData,
    handleCellHover,
    handleCellLeave,
  } = useCalendarViewState(props)

  const holidayDates = useMemo(() => holidayDateSet(publicHolidays), [publicHolidays])
  const annualWorkDays = useMemo(
    () =>
      countAnnualWorkDays(year, {
        holidayDates,
        halfDaysChristmas,
        countWeekendsAsVacation,
        workDays,
      }),
    [year, holidayDates, halfDaysChristmas, countWeekendsAsVacation, workDays],
  )

  const schoolHolidaySummary = useMemo(
    () => (showSchoolHolidays ? summarizeSchoolHolidayPeriods(schoolHolidays, year) : []),
    [showSchoolHolidays, schoolHolidays, year],
  )

  const daysInMonths = useMemo(
    () => Array.from({ length: 12 }, (_, m) => getDaysInMonth(new Date(year, m, 1))),
    [year],
  )

  return (
    <div className="relative space-y-2">
      {isDraggingRange && dragSelectedDates && dragSelectedDates.size > 1 && (
        <div
          role="status"
          className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-full border bg-card/95 px-4 py-1.5 text-xs font-semibold shadow-lg backdrop-blur"
        >
          {dragSelectedDates.size} Tage ausgewählt ({selectedType === 'vacation' ? '🌴 Urlaub' : selectedType === 'gleittag' ? '⏰ Gleittag' : selectedType === 'special' ? '✨ Sonderurlaub / Frei' : '📝 Notiz / Event'}) – Loslassen zum Anwenden
        </div>
      )}

      <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden print:rounded-none print:shadow-none">
        {/* Betriebskalender Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-2 sm:px-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base sm:text-lg font-bold tracking-tight text-foreground">
              Betriebskalender {year}
            </h2>
            {regionLabel && (
              <span className="rounded-md border border-border bg-background px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                {regionLabel}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <div className="hidden xl:flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-amber-300 border border-amber-500/50" /> Schulferien
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-emerald-200 border border-emerald-500/60 dark:bg-emerald-500/40" /> Feiertag
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-blue-600" /> Urlaub
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-purple-600" /> Gleittag
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-xs bg-cyan-600" /> Sonderurlaub
              </span>
            </div>
            <div className="rounded-md border border-border bg-background px-2.5 py-1 font-semibold text-foreground tabular-nums">
              Gesamtarbeitstage: {formatDays(annualWorkDays.total)}
            </div>
          </div>
        </div>

        {/* 12 x 31 Betriebskalender Matrix */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1080px] border-collapse table-fixed text-[11px] leading-tight">
            <thead>
              <tr className="border-b-2 border-border bg-muted/60">
                {MONTH_NAMES.map(name => (
                  <th
                    key={name}
                    scope="col"
                    className="border-r border-border last:border-r-0 px-1.5 py-1.5 text-center font-bold text-foreground"
                  >
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 31 }, (_, rowIdx) => {
                const dayNumber = rowIdx + 1
                return (
                  <tr key={dayNumber} className="border-b border-border/60 last:border-b-0">
                    {Array.from({ length: 12 }, (_, monthIdx) => {
                      if (dayNumber > daysInMonths[monthIdx]) {
                        return (
                          <td
                            key={`${monthIdx}-${dayNumber}`}
                            className="h-6 border-r border-border/70 last:border-r-0 bg-muted/25"
                          />
                        )
                      }

                      const date = new Date(year, monthIdx, dayNumber)
                      const preKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(dayNumber).padStart(2, '0')}`
                      const cell = getCellData(date, preKey)
                      const weekday = WEEKDAY_SHORT[date.getDay()]
                      const showIsoWeek = date.getDay() === 1 || (monthIdx === 0 && dayNumber === 1)
                      const isoWeek = showIsoWeek ? getISOWeek(date) : null
                      const hasPlannedOff = Boolean(cell.vacation || cell.gleittag || cell.special)
                      const hasAnyEntry = hasPlannedOff || Boolean(cell.note)
                      const isChristmasHalf =
                        halfDaysChristmas && (cell.key.endsWith('-12-24') || cell.key.endsWith('-12-31'))

                      const holidayShortName = cell.publicHoliday
                        ? getHolidayDisplayName(cell.publicHoliday)
                        : null

                      const middleLabel = holidayShortName
                        ? holidayShortName
                        : cell.primaryEntry?.title
                          ? cell.primaryEntry.title
                          : isChristmasHalf && !cell.isWeekend
                            ? `${cell.key.endsWith('-12-24') ? 'Heiligabend' : 'Silvester'} 1/2 AT`
                            : cell.isVisibleBridgeDay
                              ? 'Brückentag'
                              : ''

                      const heatmapClass =
                        showHeatmap && !hasPlannedOff && !cell.publicHoliday && !cell.suggestionPreview?.isVacationDay
                          ? getHeatmapTint(cell.heatmapValue)
                          : ''

                      const titleParts: string[] = [formatTitleDate(year, monthIdx, dayNumber, date.getDay())]
                      if (holidayShortName) titleParts.push(`Feiertag: ${holidayShortName}`)
                      if (cell.schoolHoliday) titleParts.push(`Schulferien: ${getHolidayDisplayName(cell.schoolHoliday)}`)
                      if (cell.vacation) titleParts.push(`Urlaub${cell.vacation.title ? `: ${cell.vacation.title}` : ''}`)
                      if (cell.gleittag) titleParts.push(`Gleittag${cell.gleittag.title ? `: ${cell.gleittag.title}` : ''}`)
                      if (cell.special) titleParts.push(`Sonderurlaub${cell.special.title ? `: ${cell.special.title}` : ''}`)
                      if (cell.note) titleParts.push(`Notiz: ${cell.note.title ?? 'Notiz'}`)
                      if (cell.isVisibleBridgeDay) titleParts.push('Brückentag')

                      return (
                        <td
                          key={cell.key}
                          className="h-6 border-r border-border/70 last:border-r-0 p-0 align-stretch"
                        >
                          <button
                            type="button"
                            data-date={cell.key}
                            onPointerDown={e => handleCellPointerDown(cell.key, e)}
                            onClick={() => {
                              handleCellToggle(date, selectedType)
                              onSelectDate?.(date)
                            }}
                            onMouseEnter={e => handleCellHover(cell.dayInfo, e)}
                            onMouseLeave={handleCellLeave}
                            title={titleParts.join('\n')}
                            aria-label={titleParts.join(' · ')}
                            aria-pressed={hasAnyEntry}
                            className={cn(
                              'group relative flex h-full min-h-6 w-full items-center gap-1 pr-1 text-left transition-colors [-webkit-user-select:none] select-none',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                              // Base / weekend / holiday background
                              !hasAnyEntry && !cell.publicHoliday && !cell.isWeekend && !heatmapClass && 'bg-background hover:bg-accent/50 text-foreground',
                              cell.isWeekend && !hasAnyEntry && !cell.publicHoliday && !heatmapClass && 'bg-muted/85 dark:bg-muted/60 text-muted-foreground hover:bg-muted',
                              cell.publicHoliday && !hasPlannedOff && 'bg-emerald-50/90 dark:bg-emerald-950/45 text-emerald-950 dark:text-emerald-100 font-medium',
                              heatmapClass,
                              cell.isVisibleBridgeDay && !hasPlannedOff && 'bg-orange-50/90 dark:bg-orange-500/20 text-orange-950 dark:text-orange-100',
                              // Planned entries
                              cell.vacation && !cell.isOverBudget && 'bg-blue-600 text-white hover:bg-blue-700',
                              cell.vacation && cell.isOverBudget && 'bg-red-600 text-white hover:bg-red-700',
                              cell.gleittag && 'bg-purple-600 text-white hover:bg-purple-700',
                              cell.special && 'bg-cyan-600 text-white hover:bg-cyan-700',
                              cell.note && !hasPlannedOff && !cell.publicHoliday && 'bg-slate-500 text-white hover:bg-slate-600 dark:bg-slate-600',
                              // Suggestion preview
                              cell.suggestionPreview && !cell.suggestionPreview.isVacationDay && 'ring-1 ring-inset ring-teal-500/70 bg-teal-500/15',
                              cell.suggestionPreview?.isVacationDay && 'bg-teal-600 text-white hover:bg-teal-500',
                              // Drag / today / selection rings
                              cell.isDragSelected && 'ring-2 ring-inset ring-primary bg-primary/25 text-foreground',
                              cell.isToday && 'ring-2 ring-inset ring-primary font-bold',
                              cell.isSelectedDay && 'ring-2 ring-inset ring-amber-500',
                              cell.isRangeAnchor && 'ring-2 ring-inset ring-blue-500 animate-pulse',
                              cell.isPast && !hasAnyEntry && !cell.publicHoliday && !cell.isToday && 'opacity-70',
                            )}
                          >
                            {/* Left vertical school-holiday strip matching classic Betriebskalender */}
                            <span
                              className={cn(
                                'inline-flex h-full w-9 shrink-0 items-center justify-between px-1 tabular-nums border-r border-dotted border-border/70',
                                cell.schoolHoliday && !hasPlannedOff && 'bg-amber-300/90 text-amber-950 dark:bg-amber-400/55 dark:text-amber-50 font-semibold',
                                cell.schoolHoliday && hasPlannedOff && 'bg-amber-300/35',
                              )}
                            >
                              <span className="text-[10px] opacity-85">{weekday}</span>
                              <span className="font-medium">{dayNumber}</span>
                            </span>

                            {/* Middle holiday / title / bridge label */}
                            <span className="min-w-0 flex-1 truncate text-[10px]">
                              {middleLabel}
                            </span>

                            {/* Right indicators: note icon, shared overlay dots, ISO week */}
                            <span className="flex shrink-0 items-center gap-0.5">
                              {cell.note && (
                                <StickyNote className="h-2.5 w-2.5 text-amber-300 shrink-0" aria-hidden="true" />
                              )}
                              {cell.sharedItems.slice(0, 2).map((s, i) => (
                                <span
                                  key={i}
                                  className="h-2 w-2 rounded-full ring-1 ring-background/80 shrink-0"
                                  style={{ backgroundColor: s.color }}
                                  title={`${s.label}${s.title ? `: ${s.title}` : ''}`}
                                />
                              ))}
                              {isoWeek !== null && (
                                <span
                                  className={cn(
                                    'text-[10px] font-bold tabular-nums pl-0.5',
                                    hasPlannedOff ? 'text-white/95' : 'text-foreground/85',
                                  )}
                                >
                                  {isoWeek}
                                </span>
                              )}
                            </span>
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-border bg-muted/50 font-semibold text-foreground">
                {annualWorkDays.byMonth.map((count, mIdx) => (
                  <td
                    key={MONTH_NAMES[mIdx]}
                    className="border-r border-border last:border-r-0 px-1 py-1.5 text-center text-[10px] tabular-nums"
                  >
                    {formatDays(count)} Arbeitstage
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>

        {/* School Holiday Summary Bar */}
        {schoolHolidaySummary.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border bg-amber-50/70 dark:bg-amber-950/20 px-3 py-1.5 text-[11px]">
            <span className="font-bold text-amber-900 dark:text-amber-200 shrink-0">
              Schulferien{regionLabel ? ` (${regionLabel})` : ''}:
            </span>
            {schoolHolidaySummary.map(item => (
              <span key={`${item.label}-${item.range}`} className="text-foreground/90">
                <strong className="font-semibold">{item.label}:</strong> {item.range}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
