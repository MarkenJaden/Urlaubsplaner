import { describe, expect, it } from 'vitest'
import { parsePreferences, mergePreferences, parseEntry, normalizePreferences, mergeImportedPreferences, countryChangePatch } from './preferences'

describe('personal plan validation', () => {
  it('accepts German states and other countries, rejects malformed codes', () => {
    expect(parsePreferences({ compareSubdivisions: ['DE-BW', 'DE-NW'] })).toEqual({ compareSubdivisions: ['DE-BW', 'DE-NW'] })
    expect(parsePreferences({ country: 'NL', subdivision: 'NL-UT', holidayGroup: 'NL-MI', compareSubdivisions: ['NL-NO', 'NL-ZU'] })).toEqual({ country: 'NL', subdivision: 'NL-UT', holidayGroup: 'NL-MI', compareSubdivisions: ['NL-NO', 'NL-ZU'] })
    expect(parsePreferences({ subdivision: 'de-by' })).toBeNull()
    expect(parsePreferences({ subdivision: 'DE BY' })).toBeNull()
    expect(parsePreferences({ country: 'Deutschland' })).toBeNull()
    expect(parsePreferences({ selectedCountries: ['AT', 'at'] })).toBeNull()
  })
  it('allows clearing location values with null but nothing else', () => {
    expect(parsePreferences({ subdivision: null, holidayGroup: null })).toEqual({ subdivision: null, holidayGroup: null })
    expect(parsePreferences({ showHeatmap: null })).toBeNull()
    expect(mergePreferences({ country: 'NL', subdivision: 'NL-UT', holidayGroup: 'NL-MI' }, { holidayGroup: null })).toEqual({ country: 'NL', subdivision: 'NL-UT' })
  })
  it('drops region codes that do not belong to the home country', () => {
    expect(normalizePreferences({ subdivision: 'NL-UT', compareSubdivisions: ['DE-BY', 'NL-NO'] })).toEqual({ compareSubdivisions: ['DE-BY'] })
    expect(mergePreferences({ subdivision: 'DE-BY', compareSubdivisions: ['DE-NW'], selectedCountries: ['NL', 'AT'] }, countryChangePatch('NL'))).toEqual({ country: 'NL', compareSubdivisions: [], showHeatmap: false, selectedCountries: ['AT'] })
  })
  it('keeps stored settings on import and never mixes the stored and imported locations', () => {
    expect(mergeImportedPreferences({ subdivision: 'DE-BY', showHeatmap: true }, { country: 'NL', subdivision: 'NL-UT', showHeatmap: false, halfDaysChristmas: false })).toEqual({ subdivision: 'DE-BY', showHeatmap: true, halfDaysChristmas: false })
    expect(mergeImportedPreferences({ showHeatmap: true }, { country: 'NL', subdivision: 'NL-UT' })).toEqual({ country: 'NL', subdivision: 'NL-UT', showHeatmap: true })
  })
  it('rejects unknown keys, invalid booleans and dangerous budgets', () => {
    expect(parsePreferences({ admin: true })).toBeNull()
    expect(parsePreferences({ showSchoolHolidays: 'true' })).toBeNull()
    expect(parsePreferences({ vacationDaysPerYear: { 2026: -1 } })).toBeNull()
    expect(parsePreferences({ vacationDaysPerYear: { 2026: 0 } })).toEqual({ vacationDaysPerYear: { 2026: 0 } })
  })
  it('validates custom workDays (e.g. 4-day week)', () => {
    expect(parsePreferences({ workDays: [4, 1, 2, 3, 1] })).toEqual({ workDays: [1, 2, 3, 4] })
    expect(parsePreferences({ workDays: [] })).toBeNull()
    expect(parsePreferences({ workDays: [7] })).toBeNull()
  })
  it('counts duplicate comparison state codes only once', () => {
    expect(parsePreferences({ compareSubdivisions: ['DE-NW', 'DE-NW', 'DE-BW'] })).toEqual({ compareSubdivisions: ['DE-NW', 'DE-BW'] })
  })
  it('merges independent preference changes without losing other years', () => {
    expect(mergePreferences({ subdivision: 'DE-NW', vacationDaysPerYear: { 2026: 30 } }, { vacationDaysPerYear: { 2027: 25 } })).toEqual({ subdivision: 'DE-NW', vacationDaysPerYear: { 2026: 30, 2027: 25 } })
  })
  it('normalizes date-only entries and rejects impossible dates and unknown types', () => {
    expect(parseEntry({ date: '2026-03-29', type: 'vacation' })?.date.toISOString()).toBe('2026-03-29T00:00:00.000Z')
    expect(parseEntry({ date: '2026-02-30', type: 'vacation' })).toBeNull()
    expect(parseEntry({ date: '2026-01-01', type: 'admin' })).toBeNull()
  })
})

describe('Gleitzeit preferences', () => {
  it('accepts allowances in days or hours and rejects invalid values', () => {
    expect(parsePreferences({ flexUnit: 'hours', flexHoursPerDay: 7.5, flexBudgetPerYear: { 2026: 120 } })).toEqual({ flexUnit: 'hours', flexHoursPerDay: 7.5, flexBudgetPerYear: { 2026: 120 } })
    expect(parsePreferences({ flexUnit: 'weeks' })).toBeNull()
    expect(parsePreferences({ flexHoursPerDay: 0 })).toBeNull()
    expect(parsePreferences({ flexHoursPerDay: 25 })).toBeNull()
    expect(parsePreferences({ flexBudgetPerYear: { 2026: -1 } })).toBeNull()
    expect(parsePreferences({ flexBudgetPerYear: { 2026: 9000 } })).toBeNull()
  })
  it('merges allowances per year', () => {
    expect(mergePreferences({ flexBudgetPerYear: { 2026: 10 } }, { flexBudgetPerYear: { 2027: 12 } })).toEqual({ flexBudgetPerYear: { 2026: 10, 2027: 12 } })
  })
  it('validates and syncs sharedOverlays and carryoverDaysPerYear across devices', () => {
    const overlay = {
      id: 'token-abc1234567',
      label: 'Partner Plan',
      color: '#0d9488',
      enabled: true,
      permission: 'view' as const,
      token: 'abc1234567',
      country: 'DE',
      subdivision: 'DE-NW',
      workDays: [1, 2, 3, 4],
      entries: [{ date: '2027-05-07', type: 'vacation' as const }],
    }
    expect(parsePreferences({ sharedOverlays: [overlay], carryoverDaysPerYear: { 2027: 4 }, carryoverExpiresMarch31: true })).toEqual({
      sharedOverlays: [overlay],
      carryoverDaysPerYear: { 2027: 4 },
      carryoverExpiresMarch31: true,
    })
    expect(parsePreferences({ sharedOverlays: [{ ...overlay, color: 'red' }] })).toBeNull()
    expect(mergeImportedPreferences(
      { sharedOverlays: [overlay] },
      { sharedOverlays: [{ ...overlay, id: 'snapshot-2', token: undefined, label: 'Team' }] }
    ).sharedOverlays).toHaveLength(2)
  })
  it('validates and merges approvalSheetConfig and digital signature across devices', () => {
    const cfg = {
      title: 'Urlaubsantrag 2027',
      employeeName: 'Max Mustermann',
      department: 'Engineering',
      showEfficiency: false,
      showMiniCalendar: true,
      signatureMode: 'type' as const,
      signatureTypedText: 'Max Mustermann',
    }
    expect(parsePreferences({ approvalSheetConfig: cfg })).toEqual({ approvalSheetConfig: cfg })
    expect(parsePreferences({ approvalSheetConfig: { signatureDataUrl: 'javascript:alert(1)' } })).toBeNull()
    expect(
      mergePreferences(
        { approvalSheetConfig: { employeeName: 'Max', department: 'IT' } },
        { approvalSheetConfig: { department: 'Product', showEfficiency: false } }
      ).approvalSheetConfig
    ).toEqual({
      employeeName: 'Max',
      department: 'Product',
      showEfficiency: false,
    })
  })

  it('validates lastOpenedYear and calendarView for cross-device persistence', () => {
    expect(parsePreferences({ lastOpenedYear: 2027, calendarView: 'company' })).toEqual({
      lastOpenedYear: 2027,
      calendarView: 'company',
    })
    for (const view of ['grid', 'company', 'linear', 'quarter', 'timeline'] as const) {
      expect(parsePreferences({ calendarView: view })).toEqual({ calendarView: view })
    }
    expect(parsePreferences({ lastOpenedYear: 1999 })).toBeNull()
    expect(parsePreferences({ lastOpenedYear: 2101 })).toBeNull()
    expect(parsePreferences({ lastOpenedYear: 2026.5 })).toBeNull()
    expect(parsePreferences({ lastOpenedYear: '2027' })).toBeNull()
    expect(parsePreferences({ calendarView: 'agenda' })).toBeNull()
  })

  it('validates language preference for cross-device auto-switching', () => {
    expect(parsePreferences({ language: 'de' })).toEqual({ language: 'de' })
    expect(parsePreferences({ language: 'en' })).toEqual({ language: 'en' })
    expect(parsePreferences({ language: 'fr' })).toBeNull()
  })

  it('validates and clears feed category, busy status, sensitivity, and custom summary preferences', () => {
    expect(parsePreferences({
      feedIncludeSpecial: false,
      feedIncludeVacationTitles: false,
      feedCategories: [' Urlaub ', 'Holiday', 'Urlaub', 'Team\u0007Off'],
      feedBusyStatus: 'oof',
      feedSensitivity: 'normal',
      feedCustomSummary: ' Abwesend ',
    })).toEqual({
      feedIncludeSpecial: false,
      feedIncludeVacationTitles: false,
      feedCategories: ['Urlaub', 'Holiday', 'TeamOff'],
      feedBusyStatus: 'oof',
      feedSensitivity: 'normal',
      feedCustomSummary: 'Abwesend',
    })

    expect(parsePreferences({ feedCategories: [] })).toEqual({ feedCategories: [] })
    expect(parsePreferences({ feedCategories: [''] })).toBeNull()
    expect(parsePreferences({ feedCategories: ['x'.repeat(61)] })).toBeNull()
    expect(parsePreferences({ feedCategories: Array.from({ length: 16 }, (_, i) => `Cat${i}`) })).toBeNull()
    expect(parsePreferences({ feedBusyStatus: 'outOfOffice' })).toBeNull()
    expect(parsePreferences({ feedSensitivity: 'confidential' })).toBeNull()
    expect(parsePreferences({ feedCustomSummary: 'x'.repeat(81) })).toBeNull()
    expect(parsePreferences({ feedCustomSummary: '   ' })).toEqual({ feedCustomSummary: null })

    expect(mergePreferences(
      { feedCategories: ['Urlaub'], feedBusyStatus: 'oof', feedSensitivity: 'private', feedCustomSummary: 'Frei' },
      { feedCategories: null, feedBusyStatus: null, feedSensitivity: null, feedCustomSummary: null },
    )).toEqual({})
  })

  it('validates outlookSyncConfig modes, debounceMinutes, and intervalHours', () => {
    const valid = parsePreferences({
      outlookSyncConfig: {
        mode: 'both',
        targetEmail: 'max@firma.de',
        feedId: 'feed-1',
        debounceMinutes: 10,
        intervalHours: 24,
        onlyIfChangedOnPeriodic: true,
        ensureCategories: true,
        categoryColor: 'preset8',
      },
    })
    expect(valid?.outlookSyncConfig).toMatchObject({
      mode: 'both',
      targetEmail: 'max@firma.de',
      feedId: 'feed-1',
      debounceMinutes: 10,
      intervalHours: 24,
      categoryColor: 'preset8',
    })

    // Non-manual mode requires valid targetEmail
    expect(parsePreferences({
      outlookSyncConfig: { mode: 'on_change', targetEmail: '', feedId: 'main', debounceMinutes: 10, intervalHours: 24 },
    })).toBeNull()

    // Manual mode allows empty targetEmail
    expect(parsePreferences({
      outlookSyncConfig: { mode: 'manual', targetEmail: '', feedId: 'main', debounceMinutes: 10, intervalHours: 24 },
    })?.outlookSyncConfig?.mode).toBe('manual')

    expect(parsePreferences({
      outlookSyncConfig: { mode: 'hourly', targetEmail: 'a@b.de', feedId: 'main', debounceMinutes: 10, intervalHours: 24 },
    })).toBeNull()
  })
})
