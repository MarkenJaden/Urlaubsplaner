// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { CalendarClient } from './calendar-client'
import { nlGroups, nlSubdivisions } from '@/lib/__fixtures__/openholidays'

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  profilePreferences: {} as Record<string, unknown>,
  vacationsError: true,
  subdivisions: [] as unknown[],
  groups: [] as unknown[],
  useHolidays: vi.fn((_options: Record<string, unknown>) => ({ data: [], isError: false, isLoading: false, refetch: vi.fn() })),
  yearViewProps: null as Record<string, unknown> | null,
}))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ data: { preferences: mocks.profilePreferences }, isError: false, isLoading: false, refetch: vi.fn() }),
  useUpdatePreferences: () => ({ mutate: mocks.mutate, isPending: false, isError: false }),
}))
vi.mock('@/hooks/use-vacations', () => ({
  useVacations: () => ({ data: [], isLoading: false, isError: mocks.vacationsError }),
  useToggleVacation: () => ({ addMutation: { isPending: false, isError: false }, removeMutation: { isPending: false, isError: false } }),
}))
vi.mock('@/hooks/use-holidays', () => ({
  useHolidays: mocks.useHolidays,
  useCompareHolidays: () => ({ holidays: [], isError: false, isLoading: false, retry: vi.fn() }),
  useCountryHolidays: () => [],
  useSubdivisions: () => ({ data: mocks.subdivisions, isSuccess: true, isError: false, refetch: vi.fn() }),
  useHolidayGroups: () => ({ data: mocks.groups, isLoading: false, isError: false, refetch: vi.fn() }),
  useCountries: () => ({ data: [] }),
}))
vi.mock('./suggestions-panel', () => ({ SuggestionsPanel: () => null }))
vi.mock('./year-view', () => ({
  YearView: (props: Record<string, unknown>) => {
    mocks.yearViewProps = props
    return null
  },
}))

function renderCalendar(isLoggedIn: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(createElement(QueryClientProvider, { client }, createElement(CalendarClient, { isLoggedIn, preferences: {} })))
}

beforeEach(() => {
  mocks.mutate.mockReset(); mocks.useHolidays.mockClear()
  mocks.profilePreferences = {}; mocks.vacationsError = true; mocks.subdivisions = []; mocks.groups = []
  localStorage.clear()
})
afterEach(cleanup)

describe('saved plan loading failures', () => {
  it('shows a failed vacation read even when the profile succeeds and never claims synchronization', () => {
    renderCalendar(true)
    expect(screen.getByRole('alert').textContent).toContain('Synchronisieren fehlgeschlagen')
    expect(screen.queryByText('Mit deinem Konto synchronisiert')).toBeNull()
  })
})

describe('preferences follow the visible controls', () => {
  it('saves signed-in changes to the account instead of local storage', () => {
    mocks.vacationsError = false
    renderCalendar(true)
    fireEvent.click(screen.getByRole('switch', { name: 'Heatmap' }))
    fireEvent.click(screen.getByLabelText('24./31.12. als halbe Tage zählen (0,5)'))
    expect(mocks.mutate).toHaveBeenCalledWith({ showHeatmap: true })
    expect(mocks.mutate).toHaveBeenCalledWith({ halfDaysChristmas: false })
    expect(localStorage.getItem('urlaubsplaner_config')).toBeNull()
  })
  it('keeps guest changes on this device', () => {
    renderCalendar(false)
    fireEvent.click(screen.getByRole('switch', { name: 'Schulferien' }))
    fireEvent.change(screen.getByLabelText('Urlaubsanspruch (Tage)'), { target: { value: '27' } })
    const stored = JSON.parse(localStorage.getItem('urlaubsplaner_config') ?? '{}')
    expect(stored.showSchoolHolidays).toBe(false)
    expect(stored.vacationDaysPerYear[new Date().getFullYear()]).toBe(27)
    expect(mocks.mutate).not.toHaveBeenCalled()
  })
  it('uses the stored home country and holiday group for school holidays', () => {
    mocks.vacationsError = false
    mocks.profilePreferences = { country: 'NL', subdivision: 'NL-UT', holidayGroup: 'NL-MI' }
    mocks.subdivisions = nlSubdivisions; mocks.groups = nlGroups
    renderCalendar(true)
    const school = mocks.useHolidays.mock.calls.map(([options]) => options).filter(options => options.type === 'school').at(-1)
    expect(school).toMatchObject({ country: 'NL', subdivision: 'NL-UT', group: 'NL-MI', enabled: true })
  })
  it('asks for a holiday region when a province spans several', () => {
    mocks.vacationsError = false
    mocks.profilePreferences = { country: 'NL', subdivision: 'NL-UT' }
    mocks.subdivisions = nlSubdivisions; mocks.groups = nlGroups
    renderCalendar(true)
    expect(screen.getByText(/Hier gelten mehrere Ferienregionen/)).toBeTruthy()
  })
  it('syncs embedded sharedOverlays with the signed-in account across devices', () => {
    mocks.vacationsError = false
    mocks.profilePreferences = {
      sharedOverlays: [
        {
          id: 'snapshot-partner',
          label: 'Lisa Plan',
          color: '#0d9488',
          enabled: true,
          permission: 'view',
          entries: [{ date: '2027-05-07', type: 'vacation' }],
        },
      ],
    }
    renderCalendar(true)
    const toggleBtn = screen.getByRole('button', { name: /Lisa Plan.*sichtbar/ })
    fireEvent.click(toggleBtn)
    expect(mocks.mutate).toHaveBeenCalledWith({
      sharedOverlays: [
        expect.objectContaining({
          id: 'snapshot-partner',
          label: 'Lisa Plan',
          enabled: false,
        }),
      ],
    })
  })

  it('defaults compact viewports to inspect mode and switches via the mobile dock', () => {
    const origMatchMedia = window.matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 767px)',
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    try {
      renderCalendar(false)
      expect(mocks.yearViewProps?.interactionMode).toBe('inspect')

      fireEvent.click(screen.getByRole('button', { name: 'Tippen' }))
      expect(mocks.yearViewProps?.interactionMode).toBe('edit')

      fireEvent.click(screen.getByRole('button', { name: 'Zeitraum' }))
      expect(mocks.yearViewProps?.interactionMode).toBe('range')

      expect(screen.getByRole('navigation', { name: 'Monatsschnellnavigation' })).toBeTruthy()
    } finally {
      window.matchMedia = origMatchMedia
    }
  })
})

describe('self-shared overlay prevention and cleanup', () => {
  it('automatically removes guest-owned share overlays from stored overlays on load', () => {
    const ownToken = 'g_ownsharetoken12345678901'
    localStorage.setItem(
      'urlaubsplaner_guest_owned_shares_v1',
      JSON.stringify([{ id: ownToken, token: ownToken, ownerSecret: 'sec', label: 'Mein Plan', permission: 'view', includeNotes: false, color: '#10b981', createdAt: '2026-01-01T00:00:00Z' }]),
    )
    localStorage.setItem(
      'urlaubsplaner_shared_overlays_v1',
      JSON.stringify([
        { id: `token-${ownToken.slice(0, 10)}`, token: ownToken, label: 'Mein Plan', color: '#10b981', enabled: true, permission: 'view', entries: [] },
        { id: 'token-partner1234', token: 'partner_token_123456789012', label: 'Partner', color: '#06b6d4', enabled: true, permission: 'view', entries: [] },
      ]),
    )

    renderCalendar(false)

    expect(screen.queryByRole('button', { name: /Mein Plan.*sichtbar/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Partner.*sichtbar/ })).toBeTruthy()
    const persisted = JSON.parse(localStorage.getItem('urlaubsplaner_shared_overlays_v1') ?? '[]')
    expect(persisted).toHaveLength(1)
    expect(persisted[0].id).toBe('token-partner1234')
  })

  it('ignores own guest shareToken in URL and removes shareToken from window.location.search', () => {
    const ownToken = 'g_ownsharetoken12345678901'
    localStorage.setItem(
      'urlaubsplaner_guest_owned_shares_v1',
      JSON.stringify([{ id: ownToken, token: ownToken, ownerSecret: 'sec', label: 'Mein Plan', permission: 'view', includeNotes: false, color: '#10b981', createdAt: '2026-01-01T00:00:00Z' }]),
    )
    window.history.replaceState({}, '', `/?shareToken=${ownToken}`)

    try {
      renderCalendar(false)
      expect(window.location.search).toBe('')
      expect(screen.queryByRole('button', { name: /Mein Plan.*sichtbar/ })).toBeNull()
    } finally {
      window.history.replaceState({}, '', '/')
    }
  })
})

describe('cross-device persistence of lastOpenedYear and calendarView', () => {
  it('opens signed-in users directly on their stored lastOpenedYear and calendarView and persists changes', () => {
    mocks.vacationsError = false
    mocks.profilePreferences = { lastOpenedYear: 2028, calendarView: 'company' }
    renderCalendar(true)

    expect(screen.getByText('Betriebskalender 2028')).toBeTruthy()
    expect(screen.getByText(/Gesamtarbeitstage:/)).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: 'Januar' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Nächstes Jahr' }))
    expect(mocks.mutate).toHaveBeenCalledWith({ lastOpenedYear: 2029 })
    expect(screen.getByText('Betriebskalender 2029')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Monatszeilen/ }))
    expect(mocks.mutate).toHaveBeenCalledWith({ calendarView: 'linear' })
    expect(screen.getByText(/Monatszeilen 2029/)).toBeTruthy()
  }, 15000)

  it('persists and restores lastOpenedYear and calendarView for guests via localStorage', () => {
    localStorage.setItem(
      'urlaubsplaner_config',
      JSON.stringify({ lastOpenedYear: 2027, calendarView: 'quarter' }),
    )
    renderCalendar(false)

    expect(screen.getByRole('group', { name: 'Quartal auswählen' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: /Urlaubsplaner 2027/ })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Betriebskalender/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Nächstes Jahr' }))

    const stored = JSON.parse(localStorage.getItem('urlaubsplaner_config') ?? '{}')
    expect(stored.calendarView).toBe('company')
    expect(stored.lastOpenedYear).toBe(2028)
    expect(screen.getByText('Betriebskalender 2028')).toBeTruthy()
  })
})
