'use client'

import { useMemo, useState, useRef, useEffect, useCallback } from 'react'
import { eachDayOfInterval, parseISO, format } from 'date-fns'
import type { DayInfo, SharedDayItem, SuggestionPreviewDayInfo } from './day-cell'
import type { VacationEntry, Holiday, EntryType, SharedPlanOverlay } from '@/types'
import type { BridgeDay } from '@/lib/bridge-days'
import type { VacationSuggestionBlock } from '@/lib/vacation-suggester'
import { countHolidayStates } from '@/lib/holidays'
import { localizedName } from '@/lib/holiday-regions'
import { DEFAULT_WORK_DAYS, formatWorkDaysLabel, isOffDayKey } from '@/lib/vacation-accounting'
import { useLanguage } from '@/components/i18n/language-provider'
import type { AppLanguage } from '@/types'

export type CalendarInteractionMode = 'auto' | 'inspect' | 'edit' | 'range'

export interface CalendarViewSharedProps {
  year: number
  todayKey?: string
  selectedDayKey?: string | null
  rangeAnchorKey?: string | null
  interactionMode?: CalendarInteractionMode
  entries: VacationEntry[]
  publicHolidays: Holiday[]
  schoolHolidays: Holiday[]
  workDays?: number[]
  halfDaysChristmas?: boolean
  countWeekendsAsVacation?: boolean
  regionLabel?: string
  compareHolidays?: Holiday[][]
  compareLabels?: string[]
  overlays?: SharedPlanOverlay[]
  previewSuggestions?: VacationSuggestionBlock[]
  selectedPreviewIndex?: number
  onSelectPreviewBlock?: (index: number) => void
  onDragPreviewBlock?: (
    index: number,
    mode: 'move' | 'resize-start' | 'resize-end',
    targetDateKey: string,
    anchorDateKey: string,
  ) => void
  showHeatmap: boolean
  showPublicHolidays: boolean
  showSchoolHolidays: boolean
  bridgeDaySet: Set<string>
  bridgeDayMap: Map<string, BridgeDay>
  showBridgeDays: boolean
  showOtherMonthDays?: boolean
  overBudgetDates: Set<string>
  onToggle: (date: Date, type: EntryType) => void
  onSelectRange?: (startDateKey: string, endDateKey: string, type: EntryType) => void
  onRangeStep?: (dateKey: string) => void
  selectedType: EntryType
  onHover?: (info: DayInfo | null) => void
  onSelectDate?: (date: Date) => void
}

function buildRangeSet(a: string | null, b: string | null): Set<string> {
  if (!a || !b) return new Set()
  const start = parseISO(a < b ? a : b)
  const end = parseISO(a < b ? b : a)
  if (start > end) return new Set()
  return new Set(eachDayOfInterval({ start, end }).map(d => format(d, 'yyyy-MM-dd')))
}

/** Builds a fast yyyy-MM-dd -> Holiday lookup map for O(1) per-cell access across year matrices. */
export function buildHolidayLookup(holidays: Holiday[]): Map<string, Holiday> {
  const map = new Map<string, Holiday>()
  for (const h of holidays) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(h.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(h.endDate)) continue
    const span = eachDayOfInterval({ start: parseISO(h.startDate), end: parseISO(h.endDate) })
    for (const d of span) {
      const k = format(d, 'yyyy-MM-dd')
      if (!map.has(k)) map.set(k, h)
    }
  }
  return map
}

export function getHolidayDisplayName(h: Holiday, lang: AppLanguage = 'de'): string {
  return localizedName(h.name, '', lang)
}

export interface DayCellData {
  key: string
  date: Date
  vacation?: VacationEntry
  gleittag?: VacationEntry
  special?: VacationEntry
  note?: VacationEntry
  primaryEntry?: VacationEntry
  publicHoliday?: Holiday
  schoolHoliday?: Holiday
  isPublicHolidayRegional: boolean
  isWeekend: boolean
  isToday: boolean
  isPast: boolean
  isOverBudget: boolean
  isSelectedDay: boolean
  isRangeAnchor: boolean
  isDragSelected: boolean
  isVisibleBridgeDay: boolean
  bridgeDayInfo?: BridgeDay
  heatmapValue?: number
  comparisonStates: string[]
  sharedItems: SharedDayItem[]
  suggestionPreview?: SuggestionPreviewDayInfo
  dayInfo: DayInfo
}

/**
 * Shared interaction, overlay, heatmap, suggestion-drag, and touch-safe range selection
 * state for all full-year and multi-month calendar views.
 */
export function useCalendarViewState({
  year,
  todayKey,
  selectedDayKey,
  rangeAnchorKey,
  interactionMode = 'auto',
  entries,
  publicHolidays,
  schoolHolidays,
  workDays = DEFAULT_WORK_DAYS,
  compareHolidays = [],
  compareLabels = [],
  overlays = [],
  previewSuggestions = [],
  selectedPreviewIndex = 0,
  onSelectPreviewBlock,
  onDragPreviewBlock,
  showHeatmap,
  showPublicHolidays,
  showSchoolHolidays,
  bridgeDaySet,
  bridgeDayMap,
  showBridgeDays,
  overBudgetDates,
  onToggle,
  onSelectRange,
  onRangeStep,
  selectedType,
  onHover,
  onSelectDate,
}: CalendarViewSharedProps) {
  const { language } = useLanguage()
  const [dragStartKey, setDragStartKey] = useState<string | null>(null)
  const [dragCurrentKey, setDragCurrentKey] = useState<string | null>(null)
  const [isDraggingRange, setIsDraggingRange] = useState(false)

  const lastClickedKeyRef = useRef<string | null>(null)
  const suppressNextClickRef = useRef(false)
  const movedBeyondTapRef = useRef(false)
  const pointerStartRef = useRef<{
    x: number
    y: number
    scrollY: number
    pointerType: string
  } | null>(null)
  const suggestionDragRef = useRef<{
    blockIndex: number
    mode: 'move' | 'resize-start' | 'resize-end'
    anchorDateKey: string
    lastTargetKey: string
    hasMoved: boolean
  } | null>(null)
  const rangeDragRef = useRef<{
    startKey: string
    currentKey: string
    hasMoved: boolean
  } | null>(null)

  const activeWorkDays = useMemo(() => (workDays.length > 0 ? workDays : DEFAULT_WORK_DAYS), [workDays])
  const activeTodayKey = todayKey ?? format(new Date(), 'yyyy-MM-dd')

  const heatmapData = useMemo(() => {
    if (!showHeatmap || compareHolidays.length === 0) return undefined
    const map = countHolidayStates(compareHolidays)
    const max = Math.max(compareHolidays.length, 1)
    const normalized = new Map<string, number>()
    map.forEach((v, k) => normalized.set(k, v / max))
    return normalized
  }, [showHeatmap, compareHolidays])

  const comparisonByDate = useMemo(() => {
    const map = new Map<string, string[]>()
    if (!showHeatmap) return map
    for (let i = 0; i < compareHolidays.length; i++) {
      for (const date of countHolidayStates([compareHolidays[i]]).keys()) {
        map.set(date, [...(map.get(date) ?? []), compareLabels[i] ?? `Bundesland ${i + 1}`])
      }
    }
    return map
  }, [compareHolidays, compareLabels, showHeatmap])

  const sharedByDate = useMemo(() => {
    const map = new Map<string, SharedDayItem[]>()
    const yearDays = eachDayOfInterval({
      start: new Date(year, 0, 1),
      end: new Date(year, 11, 31),
    }).map(d => format(d, 'yyyy-MM-dd'))

    for (const ov of overlays) {
      if (!ov.enabled) continue
      const entryDateSet = new Set<string>()
      for (const e of ov.entries) {
        const key = e.date.slice(0, 10)
        entryDateSet.add(key)
        const list = map.get(key) ?? []
        list.push({ label: ov.label, color: ov.color, type: e.type, title: e.title })
        map.set(key, list)
      }

      const ovWorkDays = ov.workDays && ov.workDays.length > 0 ? ov.workDays : DEFAULT_WORK_DAYS
      const ovLabel = formatWorkDaysLabel(ovWorkDays, language)
      const differsFromViewer =
        ovWorkDays.length !== activeWorkDays.length ||
        ovWorkDays.some(d => !activeWorkDays.includes(d))

      if (differsFromViewer) {
        for (const key of yearDays) {
          if (entryDateSet.has(key)) continue
          if (isOffDayKey(key, ovWorkDays) && !isOffDayKey(key, activeWorkDays)) {
            const list = map.get(key) ?? []
            list.push({
              label: ov.label,
              color: ov.color,
              type: 'off_day',
              title: ovLabel,
            })
            map.set(key, list)
          }
        }
      }
    }
    return map
  }, [overlays, year, activeWorkDays, language])

  const suggestionPreviewByDate = useMemo(() => {
    const map = new Map<string, SuggestionPreviewDayInfo>()
    for (let idx = 0; idx < previewSuggestions.length; idx++) {
      const block = previewSuggestions[idx]
      const vacSet = new Set(block.vacationDays)
      const firstVac = block.vacationDays[0]
      const lastVac = block.vacationDays[block.vacationDays.length - 1]
      if (block.startDate && block.endDate && block.startDate <= block.endDate) {
        const spanDays = eachDayOfInterval({
          start: parseISO(block.startDate),
          end: parseISO(block.endDate),
        })
        for (const d of spanDays) {
          const k = format(d, 'yyyy-MM-dd')
          const isVac = vacSet.has(k)
          if (!map.has(k) || isVac) {
            map.set(k, {
              blockIndex: idx,
              label: block.label,
              isVacationDay: isVac,
              isFirstVacationDay: k === firstVac,
              isLastVacationDay: k === lastVac,
              isSelectedBlock: idx === selectedPreviewIndex,
              cost: block.cost,
              freeDaysGained: block.freeDaysGained,
              efficiency: block.efficiency,
            })
          }
        }
      }
    }
    return map
  }, [previewSuggestions, selectedPreviewIndex])

  const dragSelectedDates = useMemo(
    () => (isDraggingRange ? buildRangeSet(dragStartKey, dragCurrentKey) : undefined),
    [isDraggingRange, dragStartKey, dragCurrentKey],
  )

  const handleCellPointerDown = useCallback(
    (dateKey: string, event: React.PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return

      movedBeyondTapRef.current = false
      suppressNextClickRef.current = false
      pointerStartRef.current = {
        x: event.clientX,
        y: event.clientY,
        scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
        pointerType: event.pointerType || 'mouse',
      }

      if (event.pointerType === 'touch') {
        return
      }

      const preview = suggestionPreviewByDate.get(dateKey)
      if (preview?.isVacationDay && onDragPreviewBlock) {
        const targetEl = event.target as HTMLElement | null
        const handleAttr = targetEl?.closest('[data-suggestion-handle]')?.getAttribute('data-suggestion-handle')
        const mode: 'move' | 'resize-start' | 'resize-end' =
          handleAttr === 'resize-start'
            ? 'resize-start'
            : handleAttr === 'resize-end'
              ? 'resize-end'
              : 'move'

        onSelectPreviewBlock?.(preview.blockIndex)
        suggestionDragRef.current = {
          blockIndex: preview.blockIndex,
          mode,
          anchorDateKey: dateKey,
          lastTargetKey: dateKey,
          hasMoved: false,
        }
        return
      }

      if (event.shiftKey && lastClickedKeyRef.current && onSelectRange) {
        suppressNextClickRef.current = true
        onSelectRange(lastClickedKeyRef.current, dateKey, selectedType)
        lastClickedKeyRef.current = dateKey
        return
      }

      rangeDragRef.current = {
        startKey: dateKey,
        currentKey: dateKey,
        hasMoved: false,
      }
      setDragStartKey(dateKey)
      setDragCurrentKey(dateKey)
      setIsDraggingRange(false)
    },
    [suggestionPreviewByDate, onDragPreviewBlock, onSelectPreviewBlock, onSelectRange, selectedType],
  )

  useEffect(() => {
    const clearDragState = () => {
      suggestionDragRef.current = null
      rangeDragRef.current = null
      setIsDraggingRange(false)
      setDragStartKey(null)
      setDragCurrentKey(null)
    }

    const onPointerMove = (event: PointerEvent) => {
      if (pointerStartRef.current) {
        const dx = Math.abs(event.clientX - pointerStartRef.current.x)
        const dy = Math.abs(event.clientY - pointerStartRef.current.y)
        const currentScrollY = typeof window !== 'undefined' ? window.scrollY : 0
        if (dx > 8 || dy > 8 || Math.abs(currentScrollY - pointerStartRef.current.scrollY) > 4) {
          movedBeyondTapRef.current = true
        }
      }

      if (!suggestionDragRef.current && !rangeDragRef.current) return
      const el = document.elementFromPoint(event.clientX, event.clientY)
      const cell = el?.closest('[data-date]') as HTMLElement | null
      const targetKey = cell?.getAttribute('data-date')
      if (!targetKey) return

      if (suggestionDragRef.current) {
        const state = suggestionDragRef.current
        if (targetKey !== state.lastTargetKey) {
          state.hasMoved = true
          state.lastTargetKey = targetKey
          onDragPreviewBlock?.(state.blockIndex, state.mode, targetKey, state.anchorDateKey)
          if (state.mode === 'move') {
            state.anchorDateKey = targetKey
          }
        }
        return
      }

      if (rangeDragRef.current) {
        const state = rangeDragRef.current
        if (targetKey !== state.currentKey) {
          state.currentKey = targetKey
          if (targetKey !== state.startKey) {
            state.hasMoved = true
            setIsDraggingRange(true)
          }
          setDragCurrentKey(targetKey)
        }
      }
    }

    const onPointerUp = () => {
      if (pointerStartRef.current) {
        const currentScrollY = typeof window !== 'undefined' ? window.scrollY : 0
        if (Math.abs(currentScrollY - pointerStartRef.current.scrollY) > 4) {
          movedBeyondTapRef.current = true
        }
        pointerStartRef.current = null
      }

      if (suggestionDragRef.current) {
        suppressNextClickRef.current = true
        suggestionDragRef.current = null
      }
      if (rangeDragRef.current) {
        const state = rangeDragRef.current
        rangeDragRef.current = null
        if (state.hasMoved && state.startKey !== state.currentKey && onSelectRange) {
          suppressNextClickRef.current = true
          onSelectRange(state.startKey, state.currentKey, selectedType)
          lastClickedKeyRef.current = state.currentKey
        }
        setIsDraggingRange(false)
        setDragStartKey(null)
        setDragCurrentKey(null)
      }
    }

    const onPointerCancel = () => {
      suppressNextClickRef.current = true
      movedBeyondTapRef.current = true
      pointerStartRef.current = null
      clearDragState()
    }

    const onScroll = () => {
      if (pointerStartRef.current) {
        movedBeyondTapRef.current = true
      }
    }

    document.addEventListener('pointermove', onPointerMove)
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('pointercancel', onPointerCancel)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('scroll', onScroll)
    }
  }, [onDragPreviewBlock, onSelectRange, selectedType])

  const handleCellToggle = useCallback(
    (date: Date, type: EntryType) => {
      if (suppressNextClickRef.current || movedBeyondTapRef.current) {
        suppressNextClickRef.current = false
        movedBeyondTapRef.current = false
        return
      }
      const key = format(date, 'yyyy-MM-dd')
      const preview = suggestionPreviewByDate.get(key)
      if (preview?.isVacationDay && onSelectPreviewBlock) {
        onSelectPreviewBlock(preview.blockIndex)
        onSelectDate?.(date)
        return
      }
      if (interactionMode === 'inspect') {
        onSelectDate?.(date)
        return
      }
      if (interactionMode === 'range' && onRangeStep) {
        onRangeStep(key)
        return
      }
      lastClickedKeyRef.current = key
      onToggle(date, type)
      onSelectDate?.(date)
    },
    [suggestionPreviewByDate, onSelectPreviewBlock, onSelectDate, interactionMode, onRangeStep, onToggle],
  )

  const visiblePublicHolidays = useMemo(
    () => (showPublicHolidays ? publicHolidays : []),
    [showPublicHolidays, publicHolidays],
  )
  const visibleSchoolHolidays = useMemo(
    () => (showSchoolHolidays ? schoolHolidays : []),
    [showSchoolHolidays, schoolHolidays],
  )

  const publicHolidayMap = useMemo(() => buildHolidayLookup(visiblePublicHolidays), [visiblePublicHolidays])
  const schoolHolidayMap = useMemo(() => buildHolidayLookup(visibleSchoolHolidays), [visibleSchoolHolidays])

  const entriesByDate = useMemo(() => {
    const map = new Map<string, { vacation?: VacationEntry; gleittag?: VacationEntry; special?: VacationEntry; note?: VacationEntry }>()
    for (const e of entries) {
      const k = e.date.slice(0, 10)
      const current = map.get(k) ?? {}
      if (e.type === 'vacation') current.vacation = e
      else if (e.type === 'gleittag') current.gleittag = e
      else if (e.type === 'special') current.special = e
      else if (e.type === 'note') current.note = e
      map.set(k, current)
    }
    return map
  }, [entries])

  const getCellData = useCallback(
    (date: Date, precomputedKey?: string): DayCellData => {
      const key =
        precomputedKey ??
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
      const dayEntries = entriesByDate.get(key)
      const vacation = dayEntries?.vacation
      const gleittag = dayEntries?.gleittag
      const special = dayEntries?.special
      const note = dayEntries?.note
      const primaryEntry = vacation ?? gleittag ?? special ?? note
      const publicHoliday = publicHolidayMap.get(key)
      const schoolHoliday = schoolHolidayMap.get(key)
      const isPublicHolidayRegional = Boolean(publicHoliday && !publicHoliday.nationwide)
      const isWeekend = !activeWorkDays.includes(date.getDay())
      const isToday = key === activeTodayKey
      const isPast = key < activeTodayKey
      const isOverBudget = overBudgetDates.has(key)
      const isSelectedDay = Boolean(selectedDayKey && key === selectedDayKey)
      const isRangeAnchor = Boolean(rangeAnchorKey && key === rangeAnchorKey)
      const isDragSelected = Boolean(dragSelectedDates?.has(key))
      const bridgeDayInfo = bridgeDayMap.get(key)
      const isVisibleBridgeDay = showBridgeDays && bridgeDaySet.has(key) && !publicHoliday
      const heatmapValue = heatmapData?.get(key)
      const comparisonStates = comparisonByDate.get(key) ?? []
      const sharedItems = sharedByDate.get(key) ?? []
      const suggestionPreview = suggestionPreviewByDate.get(key)

      const dayInfo: DayInfo = {
        date,
        comparisonStates,
        heatmapRatio: heatmapValue,
        publicHoliday: publicHoliday ? getHolidayDisplayName(publicHoliday, language) : undefined,
        isPublicHolidayRegional,
        schoolHoliday: schoolHoliday ? getHolidayDisplayName(schoolHoliday, language) : undefined,
        isBridgeDay: showBridgeDays && bridgeDaySet.has(key),
        bridgeDayInfo,
        entry: primaryEntry,
        noteEntry: note,
        sharedItems,
        suggestionPreview,
      }

      return {
        key,
        date,
        vacation,
        gleittag,
        special,
        note,
        primaryEntry,
        publicHoliday,
        schoolHoliday,
        isPublicHolidayRegional,
        isWeekend,
        isToday,
        isPast,
        isOverBudget,
        isSelectedDay,
        isRangeAnchor,
        isDragSelected,
        isVisibleBridgeDay,
        bridgeDayInfo,
        heatmapValue,
        comparisonStates,
        sharedItems,
        suggestionPreview,
        dayInfo,
      }
    },
    [
      entriesByDate,
      publicHolidayMap,
      schoolHolidayMap,
      activeWorkDays,
      activeTodayKey,
      overBudgetDates,
      selectedDayKey,
      rangeAnchorKey,
      dragSelectedDates,
      bridgeDayMap,
      showBridgeDays,
      bridgeDaySet,
      heatmapData,
      comparisonByDate,
      sharedByDate,
      suggestionPreviewByDate,
      language,
    ],
  )

  const handleCellHover = useCallback(
    (dayInfo: DayInfo, event: React.MouseEvent<HTMLButtonElement>) => {
      if (typeof window !== 'undefined' && window.matchMedia('(hover: none)').matches) return
      const rect = event.currentTarget.getBoundingClientRect()
      onHover?.({ ...dayInfo, anchorX: rect.left + rect.width / 2 })
    },
    [onHover],
  )

  const handleCellLeave = useCallback(() => {
    onHover?.(null)
  }, [onHover])

  return {
    activeWorkDays,
    activeTodayKey,
    heatmapData,
    comparisonByDate,
    sharedByDate,
    suggestionPreviewByDate,
    dragSelectedDates,
    isDraggingRange,
    visiblePublicHolidays,
    visibleSchoolHolidays,
    publicHolidayMap,
    schoolHolidayMap,
    handleCellPointerDown,
    handleCellToggle,
    getCellData,
    handleCellHover,
    handleCellLeave,
  }
}
