import type {
  ApprovalSheetConfig,
  CalendarBusyStatus,
  CalendarSensitivity,
  CalendarViewMode,
  EntryType,
  OutlookSyncScheduleConfig,
  OutlookSyncTriggerMode,
  PreferencesPatch,
  SharedPlanOverlay,
  UserPreferences,
} from '@/types'
import { DEFAULT_COUNTRY, isCountryCode, isRegionCode } from './holiday-regions'
import { isValidLanguage } from './i18n'

export const VALID_CALENDAR_VIEWS = new Set<CalendarViewMode>(['grid', 'company', 'linear', 'quarter', 'timeline'])
export const VALID_BUSY_STATUSES = new Set<CalendarBusyStatus>(['oof', 'busy', 'free', 'tentative', 'workingElsewhere'])
export const VALID_SENSITIVITIES = new Set<CalendarSensitivity>(['normal', 'private'])

export function isValidCalendarView(value: unknown): value is CalendarViewMode {
  return typeof value === 'string' && VALID_CALENDAR_VIEWS.has(value as CalendarViewMode)
}

export function isValidBusyStatus(value: unknown): value is CalendarBusyStatus {
  return typeof value === 'string' && VALID_BUSY_STATUSES.has(value as CalendarBusyStatus)
}

export function isValidSensitivity(value: unknown): value is CalendarSensitivity {
  return typeof value === 'string' && VALID_SENSITIVITIES.has(value as CalendarSensitivity)
}

export function parseCalendarCategories(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > 15) return null
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') return null
    const cleaned = item.replace(/[\u0000-\u001F\u007F]/g, '').trim()
    if (!cleaned || cleaned.length > 60) return null
    if (!seen.has(cleaned)) {
      seen.add(cleaned)
      result.push(cleaned)
    }
  }
  return result
}

export function parseCustomSummary(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (cleaned.length > 80) return null
  return cleaned
}

const VALID_SYNC_MODES = new Set<OutlookSyncTriggerMode>(['manual', 'on_change', 'periodic', 'both'])

function parseSyncWindow(raw: unknown, fallback: number): number | 'all' | null {
  if (raw === undefined) return fallback
  if (raw === 'all') return 'all'
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 3650) return raw
  return null
}

function parseOptionalIsoDate(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined
  if (raw === null || raw === '') return null
  if (typeof raw !== 'string' || raw.length > 64) return undefined
  const ms = new Date(raw).getTime()
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined
}

export function parseOutlookSyncConfig(raw: unknown): OutlookSyncScheduleConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>

  if (!VALID_SYNC_MODES.has(obj.mode as OutlookSyncTriggerMode)) return null
  const mode = obj.mode as OutlookSyncTriggerMode

  const targetEmail = typeof obj.targetEmail === 'string' ? obj.targetEmail.trim() : ''
  if (targetEmail.length > 254) return null
  if (targetEmail !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) return null
  if (mode !== 'manual' && targetEmail === '') return null

  const feedId = typeof obj.feedId === 'string' && obj.feedId.trim() ? obj.feedId.trim() : 'main'
  if (feedId.length > 80) return null

  const debounceMinutes = obj.debounceMinutes === undefined ? 10 : obj.debounceMinutes
  if (typeof debounceMinutes !== 'number' || !Number.isInteger(debounceMinutes) || debounceMinutes < 0 || debounceMinutes > 1440) {
    return null
  }

  const intervalHours = obj.intervalHours === undefined ? 24 : obj.intervalHours
  if (typeof intervalHours !== 'number' || !Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 720) {
    return null
  }

  const pastDays = parseSyncWindow(obj.pastDays, 60)
  const futureDays = parseSyncWindow(obj.futureDays, 730)
  if (pastDays === null || futureDays === null) return null

  const categoryColor =
    typeof obj.categoryColor === 'string' && /^preset(?:[0-9]|1[0-9]|2[0-4])$/i.test(obj.categoryColor.trim())
      ? obj.categoryColor.trim().toLowerCase()
      : 'preset7'

  const pendingSince = parseOptionalIsoDate(obj.pendingSince)
  const nextRunAt = parseOptionalIsoDate(obj.nextRunAt)
  const lastSentAt = parseOptionalIsoDate(obj.lastSentAt)
  const lastSentHash =
    typeof obj.lastSentHash === 'string' && obj.lastSentHash.length <= 128
      ? obj.lastSentHash
      : obj.lastSentHash === null
        ? null
        : undefined
  const lastError =
    typeof obj.lastError === 'string' && obj.lastError.length <= 500
      ? obj.lastError
      : obj.lastError === null
        ? null
        : undefined

  return {
    mode,
    targetEmail,
    feedId,
    debounceMinutes,
    intervalHours,
    onlyIfChangedOnPeriodic: obj.onlyIfChangedOnPeriodic !== undefined ? Boolean(obj.onlyIfChangedOnPeriodic) : true,
    ensureCategories: obj.ensureCategories !== undefined ? Boolean(obj.ensureCategories) : true,
    categoryColor,
    reminder: Boolean(obj.reminder),
    includeNotes: Boolean(obj.includeNotes),
    pastDays,
    futureDays,
    ...(pendingSince !== undefined ? { pendingSince } : {}),
    ...(nextRunAt !== undefined ? { nextRunAt } : {}),
    ...(lastSentAt !== undefined ? { lastSentAt } : {}),
    ...(lastSentHash !== undefined ? { lastSentHash } : {}),
    ...(lastError !== undefined ? { lastError } : {}),
  }
}

export function serializeCalendarFeed<
  T extends {
    sharedOverlayIds?: unknown
    categories?: unknown
    busyStatus?: unknown
    sensitivity?: unknown
    customSummary?: unknown
    createdAt: Date | string
    updatedAt: Date | string
  },
>(feed: T) {
  return {
    ...feed,
    sharedOverlayIds: Array.isArray(feed.sharedOverlayIds)
      ? feed.sharedOverlayIds.filter((id): id is string => typeof id === 'string')
      : null,
    categories: parseCalendarCategories(feed.categories),
    busyStatus: isValidBusyStatus(feed.busyStatus) ? feed.busyStatus : null,
    sensitivity: isValidSensitivity(feed.sensitivity) ? feed.sensitivity : null,
    customSummary:
      typeof feed.customSummary === 'string' && feed.customSummary.trim()
        ? feed.customSummary.trim()
        : null,
    createdAt: feed.createdAt instanceof Date ? feed.createdAt.toISOString() : feed.createdAt,
    updatedAt: feed.updatedAt instanceof Date ? feed.updatedAt.toISOString() : feed.updatedAt,
  }
}

export function isValidCalendarYear(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 2020 && value <= 2100
}

const booleanKeys = new Set([
  'showHeatmap',
  'showPublicHolidays',
  'showSchoolHolidays',
  'showBridgeDays',
  'showOtherMonthDays',
  'countWeekendsAsVacation',
  'halfDaysChristmas',
  'carryoverExpiresMarch31',
  'feedIncludeVacations',
  'feedIncludeGleittage',
  'feedIncludeSpecial',
  'feedIncludePublicHolidays',
  'feedIncludeSchoolHolidays',
  'feedIncludeNotes',
  'feedIncludeNoteTitles',
  'feedIncludeVacationTitles',
  'feedIncludeBridgeDays',
  'feedIncludeSharedOverlays',
])
// Values that a patch may clear with null (e.g. after a country change or resetting feed metadata).
const clearableKeys = new Set([
  'subdivision',
  'holidayGroup',
  'feedCustomSummary',
  'feedBusyStatus',
  'feedSensitivity',
  'feedCategories',
  'outlookSyncConfig',
])

function validBudget(value: unknown, max = 366): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
}

function validBudgetPerYear(value: unknown, max: number): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(value).every(([year, amount]) => /^\d{4}$/.test(year) && Number(year) >= 1900 && Number(year) <= 2200 && validBudget(amount, max))
}

function validWorkDays(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= 7 &&
    value.every(d => typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 6)
  )
}

function parseSharedOverlay(raw: unknown): SharedPlanOverlay | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || !obj.id.trim() || obj.id.length > 120) return null
  if (typeof obj.label !== 'string' || !obj.label.trim() || obj.label.length > 120) return null
  if (typeof obj.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(obj.color)) return null
  if (typeof obj.enabled !== 'boolean') return null
  if (obj.permission !== 'view' && obj.permission !== 'edit') return null
  if (obj.ownerName !== undefined && (typeof obj.ownerName !== 'string' || obj.ownerName.length > 120)) return null
  if (obj.token !== undefined && (typeof obj.token !== 'string' || obj.token.length > 120)) return null
  if (obj.country !== undefined && !isCountryCode(obj.country)) return null
  if (obj.subdivision !== undefined && !isRegionCode(obj.subdivision)) return null
  if (obj.workDays !== undefined && !validWorkDays(obj.workDays)) return null
  if (obj.vacationDays !== undefined && !validBudget(obj.vacationDays)) return null
  if (obj.vacationDaysPerYear !== undefined && !validBudgetPerYear(obj.vacationDaysPerYear, 366)) return null
  if (obj.halfDaysChristmas !== undefined && typeof obj.halfDaysChristmas !== 'boolean') return null
  if (obj.countWeekendsAsVacation !== undefined && typeof obj.countWeekendsAsVacation !== 'boolean') return null
  if (obj.updatedAt !== undefined && (typeof obj.updatedAt !== 'string' || obj.updatedAt.length > 64)) return null
  if (!Array.isArray(obj.entries) || obj.entries.length > 1500) return null

  const entries: Array<{ date: string; type: EntryType; title?: string | null }> = []
  for (const item of obj.entries) {
    const parsed = parseEntry(item)
    if (!parsed) return null
    entries.push({
      date: parsed.date.toISOString().slice(0, 10),
      type: parsed.type,
      ...(parsed.title ? { title: parsed.title } : {}),
    })
  }

  return {
    id: obj.id.trim(),
    label: obj.label.trim(),
    ...(obj.ownerName ? { ownerName: obj.ownerName } : {}),
    color: obj.color,
    enabled: obj.enabled,
    permission: obj.permission,
    ...(obj.token ? { token: obj.token } : {}),
    ...(obj.country ? { country: obj.country } : {}),
    ...(obj.subdivision ? { subdivision: obj.subdivision } : {}),
    ...(obj.workDays ? { workDays: [...new Set(obj.workDays)].sort((a, b) => a - b) } : {}),
    ...(obj.vacationDays !== undefined ? { vacationDays: obj.vacationDays } : {}),
    ...(obj.vacationDaysPerYear ? { vacationDaysPerYear: obj.vacationDaysPerYear as Record<string, number> } : {}),
    ...(obj.halfDaysChristmas !== undefined ? { halfDaysChristmas: obj.halfDaysChristmas } : {}),
    ...(obj.countWeekendsAsVacation !== undefined ? { countWeekendsAsVacation: obj.countWeekendsAsVacation } : {}),
    ...(obj.updatedAt ? { updatedAt: obj.updatedAt } : {}),
    entries,
  }
}

export function mergeSharedOverlays(
  existing: SharedPlanOverlay[] = [],
  incoming: SharedPlanOverlay[] = [],
): SharedPlanOverlay[] {
  const result = [...existing]
  for (const item of incoming) {
    const idx = result.findIndex(o => o.id === item.id || (Boolean(o.token) && o.token === item.token))
    if (idx >= 0) {
      result[idx] = { ...result[idx], ...item }
    } else if (result.length < 25) {
      result.push(item)
    }
  }
  return result
}

const approvalSheetStringFields: Record<string, number> = {
  title: 160,
  subtitle: 240,
  employeeName: 120,
  employeeId: 80,
  department: 120,
  supervisorName: 120,
  substituteName: 160,
  locationDate: 120,
  customNote: 800,
  signatureTypedText: 120,
}

const approvalSheetBooleanFields = new Set([
  'showRegionAndWorkDays',
  'showSummaryBox',
  'showCarryoverInSummary',
  'showGleittage',
  'showEfficiency',
  'showCalendarWeek',
  'showCalendarDays',
  'showSubstituteColumn',
  'showMiniCalendar',
  'showSupervisorSignature',
  'showHrSignature',
])

function parseApprovalSheetConfig(raw: unknown): ApprovalSheetConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const result: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue
    if (k in approvalSheetStringFields) {
      if (typeof v !== 'string' || v.length > approvalSheetStringFields[k]) return null
      result[k] = v
    } else if (approvalSheetBooleanFields.has(k)) {
      if (typeof v !== 'boolean') return null
      result[k] = v
    } else if (k === 'headerLayout') {
      if (v !== 'classic' && v !== 'modern' && v !== 'minimal') return null
      result[k] = v
    } else if (k === 'signatureMode') {
      if (v !== 'none' && v !== 'draw' && v !== 'type') return null
      result[k] = v
    } else if (k === 'signatureDataUrl') {
      if (typeof v !== 'string' || v.length > 65000) return null
      if (v !== '' && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v)) return null
      result[k] = v
    } else {
      return null
    }
  }
  return result as ApprovalSheetConfig
}

/**
 * Validates a preference patch. Codes are format-checked here; whether a code
 * exists is checked by the holiday API, and normalizePreferences() drops codes
 * that do not belong to the selected country.
 */
export function parsePreferences(input: unknown): PreferencesPatch | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value === null && clearableKeys.has(key)) { result[key] = null; continue }
    if (booleanKeys.has(key)) { if (typeof value !== 'boolean') return null }
    else if (key === 'subdivision' || key === 'holidayGroup') { if (!isRegionCode(value)) return null }
    else if (key === 'country') { if (!isCountryCode(value)) return null }
    else if (key === 'vacationDays') { if (!validBudget(value)) return null }
    else if (key === 'vacationDaysPerYear') { if (!validBudgetPerYear(value, 366)) return null }
    else if (key === 'carryoverDaysPerYear') { if (!validBudgetPerYear(value, 366)) return null }
    // Gleitzeit may be kept in hours: 366 days × 24 h is the upper bound.
    else if (key === 'flexBudgetPerYear') { if (!validBudgetPerYear(value, 8784)) return null }
    else if (key === 'flexUnit') { if (value !== 'days' && value !== 'hours') return null }
    else if (key === 'flexHoursPerDay') { if (!validBudget(value, 24) || value === 0) return null }
    else if (key === 'lastOpenedYear') { if (!isValidCalendarYear(value)) return null }
    else if (key === 'calendarView') { if (!isValidCalendarView(value)) return null }
    else if (key === 'language') { if (!isValidLanguage(value)) return null }
    else if (key === 'workDays') {
      if (!validWorkDays(value)) return null
      result[key] = [...new Set(value)].sort((a, b) => a - b)
      continue
    }
    else if (key === 'sharedOverlays') {
      if (!Array.isArray(value) || value.length > 25) return null
      const overlays: SharedPlanOverlay[] = []
      for (const item of value) {
        const parsed = parseSharedOverlay(item)
        if (!parsed) return null
        overlays.push(parsed)
      }
      result[key] = overlays
      continue
    }
    else if (key === 'approvalSheetConfig') {
      const parsedConfig = parseApprovalSheetConfig(value)
      if (!parsedConfig) return null
      result[key] = parsedConfig
      continue
    }
    else if (key === 'feedSharedOverlayIds') {
      if (!Array.isArray(value) || value.length > 25 || value.some(id => typeof id !== 'string' || !id.trim() || id.length > 120)) return null
      result[key] = [...new Set(value.map(id => id.trim()))]
      continue
    }
    else if (key === 'feedCategories') {
      const parsed = parseCalendarCategories(value)
      if (!parsed) return null
      result[key] = parsed
      continue
    }
    else if (key === 'feedCustomSummary') {
      const parsed = parseCustomSummary(value)
      if (parsed === null) return null
      result[key] = parsed === '' ? null : parsed
      continue
    }
    else if (key === 'feedBusyStatus') {
      if (!isValidBusyStatus(value)) return null
    }
    else if (key === 'feedSensitivity') {
      if (!isValidSensitivity(value)) return null
    }
    else if (key === 'outlookSyncConfig') {
      const parsedSync = parseOutlookSyncConfig(value)
      if (!parsedSync) return null
      result[key] = parsedSync
      continue
    }
    else if (key === 'compareSubdivisions') {
      if (!Array.isArray(value) || value.length > 100 || value.some(code => !isRegionCode(code))) return null
    } else if (key === 'selectedCountries') {
      if (!Array.isArray(value) || value.length > 60 || value.some(code => !isCountryCode(code))) return null
    } else return null
    result[key] = key === 'compareSubdivisions' || key === 'selectedCountries' ? [...new Set(value as string[])] : value
  }
  return result as PreferencesPatch
}

/** Keeps location codes consistent with the (default) home country. */
export function normalizePreferences(preferences: UserPreferences): UserPreferences {
  const country = preferences.country ?? DEFAULT_COUNTRY
  const result: UserPreferences = { ...preferences }
  if (result.subdivision && !isRegionCode(result.subdivision, country)) delete result.subdivision
  if (result.holidayGroup && !isRegionCode(result.holidayGroup, country)) delete result.holidayGroup
  if (result.compareSubdivisions) result.compareSubdivisions = result.compareSubdivisions.filter(code => isRegionCode(code, country))
  if (result.selectedCountries) result.selectedCountries = result.selectedCountries.filter(code => code !== country)
  return result
}

/** Applies a patch: per-year budgets merge, null clears a value. */
export function mergePreferences(current: UserPreferences, patch: PreferencesPatch): UserPreferences {
  const merged: Record<string, unknown> = { ...current, ...patch }
  if (patch.vacationDaysPerYear) merged.vacationDaysPerYear = { ...current.vacationDaysPerYear, ...patch.vacationDaysPerYear }
  if (patch.carryoverDaysPerYear) merged.carryoverDaysPerYear = { ...current.carryoverDaysPerYear, ...patch.carryoverDaysPerYear }
  if (patch.flexBudgetPerYear) merged.flexBudgetPerYear = { ...current.flexBudgetPerYear, ...patch.flexBudgetPerYear }
  if (patch.approvalSheetConfig) merged.approvalSheetConfig = { ...current.approvalSheetConfig, ...patch.approvalSheetConfig }
  for (const [key, value] of Object.entries(patch)) if (value === null) delete merged[key]
  return normalizePreferences(merged as UserPreferences)
}

const locationKeys = ['country', 'subdivision', 'holidayGroup', 'compareSubdivisions'] as const

/**
 * Import of a guest plan or config file: stored settings win. Location keys
 * are taken as a unit so a stored DE-BY never combines with an imported NL.
 */
export function mergeImportedPreferences(stored: UserPreferences, imported: PreferencesPatch): UserPreferences {
  const incoming: PreferencesPatch = { ...imported }
  if (stored.country || stored.subdivision) for (const key of locationKeys) delete incoming[key]
  const combinedOverlays =
    stored.sharedOverlays || incoming.sharedOverlays
      ? mergeSharedOverlays(stored.sharedOverlays ?? [], incoming.sharedOverlays ?? [])
      : undefined
  const merged = mergePreferences(mergePreferences({}, incoming), stored)
  if (combinedOverlays) merged.sharedOverlays = combinedOverlays
  return merged
}

/** Patch for a home-country change: region choices of the old country no longer apply. */
export function countryChangePatch(country: string): PreferencesPatch {
  return { country, subdivision: null, holidayGroup: null, compareSubdivisions: [], showHeatmap: false }
}

export function parseEntry(input: unknown): { date: Date; type: EntryType; title: string | null; year: number } | null {
  if (!input || typeof input !== 'object') return null
  const { date, type, title } = input as Record<string, unknown>
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z)?$/.test(date) || !['vacation', 'gleittag', 'special', 'note'].includes(type as string)) return null
  const dateKey = date.slice(0, 10)
  const parsed = new Date(`${dateKey}T00:00:00Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dateKey || parsed.getUTCFullYear() < 1900 || parsed.getUTCFullYear() > 2200) return null
  if (title != null && (typeof title !== 'string' || title.length > 500)) return null
  return { date: parsed, type: type as EntryType, title: typeof title === 'string' ? title : null, year: parsed.getUTCFullYear() }
}
