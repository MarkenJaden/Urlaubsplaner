'use client'

import { useMemo } from 'react'
import { getDaysInMonth } from 'date-fns'
import { StickyNote } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLanguage } from '@/components/i18n/language-provider'
import { ENTRY_TYPE_LABELS, SHORT_MONTH_NAMES, WEEKDAY_FULL, WEEKDAY_INITIAL } from '@/lib/i18n'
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
  vacationDayCost,
} from '@/lib/vacation-accounting'
import type { AppLanguage } from '@/types'

function formatTitleDate(year: number, monthIdx: number, dayNumber: number, weekdayIndex: number, lang: AppLanguage): string {
  const dd = String(dayNumber).padStart(2, '0')
  const mm = String(monthIdx + 1).padStart(2, '0')
  const wd = WEEKDAY_FULL[lang][weekdayIndex]
  return lang === 'en' ? `${year}-${mm}-${dd} (${wd})` : `${dd}.${mm}.${year} (${wd})`
}

function getHeatmapTint(value?: number): string {
  if (value === undefined || value <= 0) return ''
  if (value <= 0.25) return 'bg-lime-200/85 text-lime-950 dark:bg-lime-500/35 dark:text-lime-100'
  if (value <= 0.5) return 'bg-amber-300/90 text-amber-950 dark:bg-amber-500/45 dark:text-amber-50'
  if (value <= 0.75) return 'bg-orange-400/90 text-white dark:bg-orange-500/60'
  return 'bg-rose-500/90 text-white font-semibold dark:bg-rose-600/75'
}

export function LinearYearView(props: CalendarViewSharedProps) {
  const { language, t } = useLanguage()
  const {
    year,
    entries,
    publicHolidays,
    workDays = DEFAULT_WORK_DAYS,
    halfDaysChristmas = true,
    countWeekendsAsVacation = false,
    showHeatmap,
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
  const accountingOptions = useMemo(
    () => ({
      holidayDates,
      halfDaysChristmas,
      countWeekendsAsVacation,
      workDays,
    }),
    [holidayDates, halfDaysChristmas, countWeekendsAsVacation, workDays],
  )

  const annualWorkDays = useMemo(
    () => countAnnualWorkDays(year, accountingOptions),
    [year, accountingOptions],
  )

  const vacationUsedByMonth = useMemo(() => {
    const counts = Array.from({ length: 12 }, () => 0)
    const seen = new Set<string>()
    for (const e of entries) {
      if (e.type !== 'vacation') continue
      const key = e.date.slice(0, 10)
      if (!key.startsWith(`${year}-`) || seen.has(key)) continue
      seen.add(key)
      const monthIdx = Number(key.slice(5, 7)) - 1
      if (monthIdx >= 0 && monthIdx < 12) {
        counts[monthIdx] += vacationDayCost(key, accountingOptions)
      }
    }
    return counts
  }, [entries, year, accountingOptions])

  const daysInMonths = useMemo(
    () => Array.from({ length: 12 }, (_, m) => getDaysInMonth(new Date(year, m, 1))),
    [year],
  )

  const shortMonths = SHORT_MONTH_NAMES[language]
  const weekdayInitials = WEEKDAY_INITIAL[language]

  return (
    <div className="relative space-y-2">
      {isDraggingRange && dragSelectedDates && dragSelectedDates.size > 1 && (
        <div
          role="status"
          className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-full border bg-card/95 px-4 py-1.5 text-xs font-semibold shadow-lg backdrop-blur"
        >
          {dragSelectedDates.size} {t('Tage ausgewählt', 'days selected')} (
          {selectedType === 'vacation' ? '🌴 ' : selectedType === 'gleittag' ? '⏰ ' : selectedType === 'special' ? '✨ ' : '📝 '}
          {ENTRY_TYPE_LABELS[language][selectedType]}) – {t('Loslassen zum Anwenden', 'Release to apply')}
        </div>
      )}

      <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/35 px-3 py-2 text-xs">
          <span className="font-semibold text-foreground">
            {t(`Monatszeilen ${year} – Durchgehende Jahresleiste`, `Month Rows ${year} – Linear Year Timeline`)}
          </span>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-xs bg-blue-600" /> {t('Urlaub', 'Vacation')}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-xs bg-purple-600" /> {t('Gleittag', 'Flex day')}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-xs bg-cyan-600" /> {t('Sonderurlaub', 'Special')}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-xs bg-emerald-200 border border-emerald-500/60 dark:bg-emerald-500/40" /> {t('Feiertag', 'Holiday')}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-xs bg-amber-200 border border-amber-400 dark:bg-amber-400/35" /> {t('Schulferien', 'School breaks')}</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-xs bg-orange-200 border border-orange-400 dark:bg-orange-500/35" /> {t('Brückentag', 'Bridge day')}</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] border-collapse table-fixed text-[11px]">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-muted-foreground">
                <th scope="col" className="sticky left-0 z-10 w-16 border-r border-border bg-card px-2 py-1.5 text-left font-semibold text-foreground">
                  {t('Monat', 'Month')}
                </th>
                {Array.from({ length: 31 }, (_, i) => (
                  <th key={i + 1} scope="col" className="border-r border-border/50 px-0.5 py-1 text-center font-medium tabular-nums">
                    {i + 1}
                  </th>
                ))}
                <th scope="col" className="w-24 px-2 py-1.5 text-right font-semibold text-foreground">
                  {t('UT · AT', 'Vac · WD')}
                </th>
              </tr>
            </thead>
            <tbody>
              {shortMonths.map((monthLabel, monthIdx) => (
                <tr key={monthLabel} className="border-b border-border/60 last:border-b-0">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 border-r border-border bg-card px-2 py-1 text-left font-semibold text-foreground"
                  >
                    {monthLabel}
                  </th>
                  {Array.from({ length: 31 }, (_, dayIdx) => {
                    const dayNum = dayIdx + 1
                    if (dayNum > daysInMonths[monthIdx]) {
                      return <td key={`${monthIdx}-${dayNum}`} className="h-9 border-r border-border/40 bg-muted/20" />
                    }

                    const date = new Date(year, monthIdx, dayNum)
                    const preKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`
                    const cell = getCellData(date, preKey)
                    const wd = weekdayInitials[date.getDay()]
                    const hasPlannedOff = Boolean(cell.vacation || cell.gleittag || cell.special)
                    const hasAnyEntry = hasPlannedOff || Boolean(cell.note)
                    const heatmapClass =
                      showHeatmap && !hasPlannedOff && !cell.publicHoliday && !cell.suggestionPreview?.isVacationDay
                        ? getHeatmapTint(cell.heatmapValue)
                        : ''

                    const titleParts: string[] = [formatTitleDate(year, monthIdx, dayNum, date.getDay(), language)]
                    if (cell.publicHoliday) titleParts.push(`${t('Feiertag', 'Holiday')}: ${getHolidayDisplayName(cell.publicHoliday, language)}`)
                    if (cell.schoolHoliday) titleParts.push(`${t('Schulferien', 'School break')}: ${getHolidayDisplayName(cell.schoolHoliday, language)}`)
                    if (cell.vacation) titleParts.push(`${t('Urlaub', 'Vacation')}${cell.vacation.title ? `: ${cell.vacation.title}` : ''}`)
                    if (cell.gleittag) titleParts.push(`${t('Gleittag', 'Flex day')}${cell.gleittag.title ? `: ${cell.gleittag.title}` : ''}`)
                    if (cell.special) titleParts.push(`${t('Sonderurlaub', 'Special leave')}${cell.special.title ? `: ${cell.special.title}` : ''}`)
                    if (cell.note) titleParts.push(`${t('Notiz', 'Note')}: ${cell.note.title ?? t('Notiz', 'Note')}`)
                    if (cell.isVisibleBridgeDay) titleParts.push(t('Brückentag', 'Bridge day'))

                    return (
                      <td key={cell.key} className="h-9 border-r border-border/50 p-0.5 align-middle">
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
                            'relative flex h-full w-full flex-col items-center justify-center rounded-sm text-[10px] font-medium transition-colors [-webkit-user-select:none] select-none',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                            !hasAnyEntry && !cell.publicHoliday && !cell.schoolHoliday && !cell.isWeekend && !heatmapClass && 'bg-background hover:bg-accent/60 text-foreground',
                            cell.isWeekend && !hasAnyEntry && !cell.publicHoliday && !heatmapClass && 'bg-muted/80 text-muted-foreground',
                            cell.schoolHoliday && !hasPlannedOff && !cell.publicHoliday && !heatmapClass && 'bg-amber-100/90 text-amber-950 dark:bg-amber-400/25 dark:text-amber-100 border-b-2 border-b-amber-400',
                            cell.publicHoliday && !hasPlannedOff && 'bg-emerald-100 text-emerald-950 dark:bg-emerald-500/35 dark:text-emerald-100 font-bold ring-1 ring-inset ring-emerald-500/60',
                            heatmapClass,
                            cell.isVisibleBridgeDay && !hasPlannedOff && 'ring-1 ring-inset ring-orange-400 bg-orange-50 text-orange-950 dark:bg-orange-500/20 dark:text-orange-100',
                            cell.vacation && !cell.isOverBudget && 'bg-blue-600 text-white hover:bg-blue-700',
                            cell.vacation && cell.isOverBudget && 'bg-red-600 text-white hover:bg-red-700',
                            cell.gleittag && 'bg-purple-600 text-white hover:bg-purple-700',
                            cell.special && 'bg-cyan-600 text-white hover:bg-cyan-700',
                            cell.note && !hasPlannedOff && !cell.publicHoliday && 'bg-slate-500 text-white hover:bg-slate-600 dark:bg-slate-600',
                            cell.suggestionPreview && !cell.suggestionPreview.isVacationDay && 'ring-1 ring-inset ring-teal-500/70 bg-teal-500/15',
                            cell.suggestionPreview?.isVacationDay && 'bg-teal-600 text-white hover:bg-teal-500',
                            cell.isDragSelected && 'ring-2 ring-primary bg-primary/30 text-foreground z-10',
                            cell.isToday && 'ring-2 ring-primary ring-offset-1 ring-offset-background z-10',
                            cell.isSelectedDay && 'ring-2 ring-amber-500 z-10',
                            cell.isRangeAnchor && 'ring-2 ring-blue-500 animate-pulse z-10',
                            cell.isPast && !hasAnyEntry && !cell.publicHoliday && !cell.isToday && 'opacity-50',
                          )}
                        >
                          {cell.sharedItems.length > 0 && (
                            <span className="absolute top-0.5 inset-x-0.5 flex gap-0.5 justify-center pointer-events-none">
                              {cell.sharedItems.slice(0, 2).map((s, idx) => (
                                <span
                                  key={idx}
                                  className="h-1 flex-1 rounded-full"
                                  style={{ backgroundColor: s.color }}
                                />
                              ))}
                            </span>
                          )}
                          <span>{wd}</span>
                          {cell.note && (
                            <StickyNote className="h-2 w-2 text-amber-300" aria-hidden="true" />
                          )}
                        </button>
                      </td>
                    )
                  })}
                  <td className="px-2 py-1 text-right text-[10px] font-medium text-muted-foreground tabular-nums whitespace-nowrap">
                    <span className={vacationUsedByMonth[monthIdx] > 0 ? 'font-bold text-blue-600 dark:text-blue-400' : ''}>
                      {formatDays(vacationUsedByMonth[monthIdx], language)} {t('UT', 'd')}
                    </span>
                    {' · '}
                    <span>{formatDays(annualWorkDays.byMonth[monthIdx], language)} {t('AT', 'WD')}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
