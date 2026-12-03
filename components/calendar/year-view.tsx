'use client'

import { MonthGrid } from './month-grid'
import {
  useCalendarViewState,
  type CalendarInteractionMode,
  type CalendarViewSharedProps,
} from './use-calendar-view-state'
import { DEFAULT_WORK_DAYS } from '@/lib/vacation-accounting'

export type { CalendarInteractionMode }

interface YearViewProps extends CalendarViewSharedProps {
  showOtherMonthDays: boolean
}

export function YearView(props: YearViewProps) {
  const {
    year,
    todayKey,
    selectedDayKey,
    rangeAnchorKey,
    entries,
    workDays = DEFAULT_WORK_DAYS,
    showHeatmap,
    bridgeDaySet,
    bridgeDayMap,
    showBridgeDays,
    showOtherMonthDays,
    overBudgetDates,
    selectedType,
    onHover,
    onSelectDate,
  } = props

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

  const months = Array.from({ length: 12 }, (_, i) => new Date(year, i, 1))

  return (
    <div className="relative">
      {isDraggingRange && dragSelectedDates && dragSelectedDates.size > 1 && (
        <div
          role="status"
          className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-full border bg-card/95 px-4 py-1.5 text-xs font-semibold shadow-lg backdrop-blur"
        >
          {dragSelectedDates.size} Tage ausgewählt ({selectedType === 'vacation' ? '🌴 Urlaub' : selectedType === 'gleittag' ? '⏰ Gleittag' : selectedType === 'special' ? '✨ Sonderurlaub / Frei' : '📝 Notiz / Event'}) – Loslassen zum Anwenden
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 print:grid-cols-4 gap-3 sm:gap-4 print:gap-2">
        {months.map(monthDate => (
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
        ))}
      </div>
    </div>
  )
}
