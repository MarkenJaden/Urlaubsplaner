export type EntryType = 'vacation' | 'gleittag' | 'special' | 'note'

export type CalendarBusyStatus = 'oof' | 'busy' | 'free' | 'tentative' | 'workingElsewhere'
export type CalendarSensitivity = 'normal' | 'private'
export type OutlookSyncTriggerMode = 'manual' | 'on_change' | 'periodic' | 'both'

export interface OutlookSyncScheduleConfig {
  mode: OutlookSyncTriggerMode
  targetEmail: string
  feedId: string
  debounceMinutes: number
  intervalHours: number
  onlyIfChangedOnPeriodic?: boolean
  ensureCategories?: boolean
  categoryColor?: string
  reminder?: boolean
  includeNotes?: boolean
  pastDays?: number | 'all'
  futureDays?: number | 'all'
  pendingSince?: string | null
  nextRunAt?: string | null
  lastSentAt?: string | null
  lastSentHash?: string | null
  lastError?: string | null
}

export interface VacationEntry {
  id: string
  userId: string
  date: string
  type: EntryType
  title?: string | null
  year: number
  createdAt: string
  updatedAt: string
}

export interface CalendarFeedSubscription {
  id: string
  name: string
  token: string
  includeVacations: boolean
  includeGleittage: boolean
  includeSpecial?: boolean
  includeNotes: boolean
  includeNoteTitles: boolean
  includeVacationTitles?: boolean
  customSummary?: string | null
  categories?: string[] | null
  busyStatus?: CalendarBusyStatus | null
  sensitivity?: CalendarSensitivity | null
  includePublicHolidays: boolean
  includeSchoolHolidays: boolean
  includeBridgeDays: boolean
  includeSharedOverlays?: boolean
  sharedOverlayIds?: string[] | null
  color?: string | null
  createdAt: string
  updatedAt: string
}

export interface PasskeyInfo {
  id: string
  name: string
  createdAt: string
  lastUsedAt?: string | null
}

export interface ApprovalSheetConfig {
  title?: string
  subtitle?: string
  employeeName?: string
  employeeId?: string
  department?: string
  supervisorName?: string
  substituteName?: string
  locationDate?: string
  customNote?: string
  headerLayout?: 'classic' | 'modern' | 'minimal'
  showRegionAndWorkDays?: boolean
  showSummaryBox?: boolean
  showCarryoverInSummary?: boolean
  showGleittage?: boolean
  showEfficiency?: boolean
  showCalendarWeek?: boolean
  showCalendarDays?: boolean
  showSubstituteColumn?: boolean
  showMiniCalendar?: boolean
  showSupervisorSignature?: boolean
  showHrSignature?: boolean
  signatureMode?: 'none' | 'draw' | 'type'
  signatureDataUrl?: string
  signatureTypedText?: string
}

export const DEFAULT_APPROVAL_SHEET_CONFIG: Required<ApprovalSheetConfig> = {
  title: 'Urlaubsantrag / Jahresurlaubsplanung',
  subtitle: '',
  employeeName: '',
  employeeId: '',
  department: '',
  supervisorName: '',
  substituteName: '',
  locationDate: '',
  customNote: '',
  headerLayout: 'classic',
  showRegionAndWorkDays: true,
  showSummaryBox: true,
  showCarryoverInSummary: true,
  showGleittage: true,
  showEfficiency: false,
  showCalendarWeek: true,
  showCalendarDays: false,
  showSubstituteColumn: true,
  showMiniCalendar: false,
  showSupervisorSignature: true,
  showHrSignature: false,
  signatureMode: 'none',
  signatureDataUrl: '',
  signatureTypedText: '',
}

export interface UserProfile {
  username?: string | null
  hasLocalAccount: boolean
  totpEnabled?: boolean
  passkeys?: PasskeyInfo[]
  googleLinked?: boolean
  githubLinked?: boolean
  googleOAuthEnabled?: boolean
  githubOAuthEnabled?: boolean
  isAdmin?: boolean
  id: string
  name?: string | null
  email?: string | null
  calendarToken: string
  calendarFeeds?: CalendarFeedSubscription[]
  preferences: UserPreferences
}

export interface UserPreferences extends Partial<Omit<LocalConfig, 'entries'>> {
  feedIncludeVacations?: boolean
  feedIncludeGleittage?: boolean
  feedIncludeSpecial?: boolean
  feedIncludePublicHolidays?: boolean
  feedIncludeSchoolHolidays?: boolean
  feedIncludeNotes?: boolean
  feedIncludeNoteTitles?: boolean
  feedIncludeVacationTitles?: boolean
  feedCustomSummary?: string
  feedCategories?: string[]
  feedBusyStatus?: CalendarBusyStatus
  feedSensitivity?: CalendarSensitivity
  feedIncludeBridgeDays?: boolean
  feedIncludeSharedOverlays?: boolean
  feedSharedOverlayIds?: string[]
  outlookSyncConfig?: OutlookSyncScheduleConfig
  /** Legacy single budget; vacationDaysPerYear takes precedence. */
  vacationDays?: number
}

/** Patch sent to the server: null removes a stored location value. */
export type PreferencesPatch = { [K in keyof UserPreferences]?: UserPreferences[K] | null }

export interface LocalizedText { language: string; text: string }

export interface RegionReference { code: string; shortName?: string }

export interface Holiday {
  id: string
  startDate: string
  endDate: string
  type: string
  name: LocalizedText[]
  nationwide: boolean
  subdivisions?: RegionReference[]
  groups?: RegionReference[]
  comment?: LocalizedText[]
  tags?: string[]
  temporalScope?: 'FullDay' | 'HalfDay'
  regionalScope?: 'National' | 'Regional' | 'Local'
}

export interface Subdivision {
  code: string
  shortName: string
  name: LocalizedText[]
  isoCode?: string
  category?: LocalizedText[]
  /** Holiday groups (e.g. NL school regions) this subdivision belongs to. */
  groups?: RegionReference[]
  children?: Subdivision[]
}

/** OpenHolidays holiday group, e.g. a school holiday region or school type. */
export interface HolidayGroup {
  code: string
  shortName?: string
  name: LocalizedText[]
  category?: LocalizedText[]
  subdivisions?: RegionReference[]
}

export interface Country {
  isoCode: string
  name: Array<{ language: string; text: string }>
  officialLanguages: string[]
}

export interface SharedPlanOverlay {
  id: string
  label: string
  ownerName?: string
  color: string
  enabled: boolean
  permission: 'view' | 'edit'
  token?: string
  country?: string
  subdivision?: string
  workDays?: number[]
  vacationDays?: number
  vacationDaysPerYear?: Record<string | number, number>
  halfDaysChristmas?: boolean
  countWeekendsAsVacation?: boolean
  updatedAt?: string
  entries: Array<{ date: string; type: EntryType; title?: string | null }>
}

export type AppLanguage = 'de' | 'en'

export type CalendarViewMode = 'grid' | 'company' | 'linear' | 'quarter' | 'timeline'

export interface LocalConfig {
  /** Preferred UI language ('de' | 'en'), synced across devices. */
  language?: AppLanguage
  /** Home country (ISO 3166-1 alpha-2); defaults to DE. */
  country?: string
  subdivision?: string
  /** OpenHolidays group code used for school holidays, e.g. NL-NO. */
  holidayGroup?: string
  /** Subdivision or regional group codes of the home country. */
  compareSubdivisions?: string[]
  selectedCountries?: string[]
  /** Last opened planning year, synced across devices. */
  lastOpenedYear?: number
  /** Preferred calendar view mode, synced across devices. */
  calendarView?: CalendarViewMode
  showPublicHolidays: boolean
  showSchoolHolidays: boolean
  showBridgeDays: boolean
  showHeatmap: boolean
  showOtherMonthDays: boolean
  countWeekendsAsVacation: boolean
  halfDaysChristmas: boolean
  /** Active working weekdays (0=Sun, 1=Mon, ..., 6=Sat). Defaults to [1, 2, 3, 4, 5]. */
  workDays?: number[]
  vacationDaysPerYear: Record<number, number>
  /** Optional carryover vacation days from the previous year (Resturlaub). */
  carryoverDaysPerYear?: Record<number, number>
  /** Whether carryover days must be used by March 31 of the year. Defaults to true. */
  carryoverExpiresMarch31?: boolean
  /** Embedded shared plans (partner/team overlays) synced across devices. */
  sharedOverlays?: SharedPlanOverlay[]
  /** Customizable supervisor approval sheet settings and digital signature synced across devices. */
  approvalSheetConfig?: ApprovalSheetConfig
  /** Unit of the Gleitzeit allowance; defaults to days. */
  flexUnit?: 'days' | 'hours'
  /** Hours one Gleittag consumes when the allowance is kept in hours. */
  flexHoursPerDay?: number
  /** Gleitzeit allowance per year, in flexUnit. */
  flexBudgetPerYear?: Record<number, number>
  entries: Array<{ date: string; type: string; title?: string }>
}

export type SuggestionMode = 'extend' | 'overwrite' | 'rest_of_year'

export type NoteHandling = 'avoid' | 'prefer' | 'ignore'

export type SchoolHolidayStrategy = 'neutral' | 'prefer' | 'avoid' | 'avoid_heatmap'

export type OptimizationGoal = 'balanced' | 'max_efficiency' | 'long_breaks' | 'distributed' | 'mini_breaks'

export type PartnerPlanningMode = 'off' | 'align_to_partner' | 'plan_both'
export type PartnerAlignStrength = 'gentle' | 'balanced' | 'strong'
export type PartnerOffWeekdayMode = 'bonus_only' | 'allow_few_weekends' | 'ignore'

export interface PartnerPlanningOptions {
  mode: PartnerPlanningMode
  strength?: PartnerAlignStrength
  offWeekdayMode?: PartnerOffWeekdayMode
  maxLongWeekendsOnPartnerOffDay?: number
  partnerBudget?: number | null
  partnerReserveDays?: number
  fillSoloAfterJoint?: boolean
}

export type PlanStartMode = 'today' | 'year_start' | 'after_last_vacation' | 'custom_date'

export interface ExcludedDateRange {
  id?: string
  startDate: string
  endDate: string
  label?: string
}

export interface PeriodPreference {
  id?: string
  type: 'must_have' | 'nice_to_have' | 'exact_range' | 'avoid_months'
  months: number[]
  startDate?: string
  endDate?: string
  minDuration: number
  exactDays?: number | null
  label?: string
}

export interface PlanningPreferences {
  goal?: OptimizationGoal
  schoolStrategy?: SchoolHolidayStrategy
  preferBridgeDays: boolean
  optimizeForEfficiency: boolean
  preferSchoolHolidays: boolean
  avoidSchoolHolidays: boolean
  avoidAllStatesSchoolHolidays: boolean
  distributeEvenly: boolean
  noteHandling: NoteHandling
  noteOverlapAvoidMultiplier?: number
  noteOverlapPreferMultiplier?: number
  minDaysPerBlock: number
  maxDaysPerBlock?: number | null
  minGapDaysBetweenBlocks?: number
  reserveDaysToKeep?: number
  allowSingleDayBridges?: boolean
  avoidMonths?: number[]
  preferredMonths?: number[]
  workDays?: number[]
  planStartMode?: PlanStartMode
  customStartDate?: string | null
  customEndDate?: string | null
  excludedDateRanges?: ExcludedDateRange[]
  maxBlocks?: number | null
  minEfficiency?: number | null
  requireMainVacationDays?: number | null
  partnerOptions?: PartnerPlanningOptions
  periodPreferences: PeriodPreference[]
}

export const DEFAULT_PLANNING_PREFS: PlanningPreferences = {
  goal: 'balanced',
  schoolStrategy: 'neutral',
  preferBridgeDays: true,
  optimizeForEfficiency: false,
  preferSchoolHolidays: false,
  avoidSchoolHolidays: false,
  avoidAllStatesSchoolHolidays: false,
  distributeEvenly: true,
  noteHandling: 'avoid',
  noteOverlapAvoidMultiplier: 0.2,
  noteOverlapPreferMultiplier: 1.35,
  minDaysPerBlock: 1,
  maxDaysPerBlock: null,
  minGapDaysBetweenBlocks: 14,
  reserveDaysToKeep: 0,
  allowSingleDayBridges: true,
  avoidMonths: [],
  preferredMonths: [],
  workDays: [1, 2, 3, 4, 5],
  planStartMode: 'today',
  customStartDate: null,
  customEndDate: null,
  excludedDateRanges: [],
  maxBlocks: null,
  minEfficiency: null,
  requireMainVacationDays: null,
  partnerOptions: {
    mode: 'off',
    strength: 'balanced',
    offWeekdayMode: 'bonus_only',
    maxLongWeekendsOnPartnerOffDay: 3,
    partnerBudget: null,
    partnerReserveDays: 0,
    fillSoloAfterJoint: true,
  },
  periodPreferences: [],
}

export type WidgetViewMode = 'calendar' | 'list'

export interface CalendarWidgetConfig {
  id: string
  token: string
  name: string
  year: number | null
  viewMode: WidgetViewMode
  includeVacations: boolean
  includeGleittage: boolean
  includeSpecial: boolean
  includeNotes: boolean
  includeNoteTitles: boolean
  includePublicHolidays: boolean
  includeSchoolHolidays: boolean
  includeBridgeDays: boolean
  includeSharedOverlays: boolean
  sharedOverlayIds: string[]
  showLegend: boolean
  showStats: boolean
  viewCount: number
  lastViewedAt: string | null
  createdAt: string
}
