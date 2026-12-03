// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SessionContext } from 'next-auth/react'
import { LanguageProvider, useLanguage } from './language-provider'
import { LanguageToggle } from '@/components/layout/language-toggle'
import { Header } from '@/components/layout/header'
import { CompanyCalendarView } from '@/components/calendar/company-calendar-view'
import { LANGUAGE_STORAGE_KEY } from '@/lib/i18n'

function LanguageProbe() {
  const { language, t } = useLanguage()
  return (
    <div>
      <span data-testid="lang">{language}</span>
      <span data-testid="label">{t('Urlaubsplaner', 'Vacation Planner')}</span>
    </div>
  )
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
}

const unauthenticatedSession = {
  data: null,
  status: 'unauthenticated' as const,
  update: async () => null,
}

const authenticatedSession = {
  data: {
    user: { id: 'u1', keycloakId: 'k1', name: 'Aarav', email: null },
    expires: '2099-01-01T00:00:00.000Z',
  },
  status: 'authenticated' as const,
  update: async () => null,
}

describe('LanguageProvider and i18n switching', () => {
  beforeEach(() => {
    localStorage.clear()
    document.documentElement.lang = 'de'
    vi.restoreAllMocks()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('auto-detects English when browser system locale is non-German (e.g. en-IN)', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-IN', 'en'])

    const qc = makeQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <SessionContext.Provider value={unauthenticatedSession}>
          <LanguageProvider>
            <LanguageProbe />
            <Header isLoggedIn={false} />
          </LanguageProvider>
        </SessionContext.Provider>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('lang').textContent).toBe('en')
    })
    expect(document.documentElement.lang).toBe('en')
    expect(screen.getByTestId('label').textContent).toBe('Vacation Planner')
    expect(screen.getByText('Bridge Days & Regions')).toBeTruthy()
  })

  it('switches immediately to English on sign-in when profile.preferences.language is en', async () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'de')
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['de-DE'])

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/api/profile') && (!init?.method || init.method === 'GET')) {
        return new Response(
          JSON.stringify({
            id: 'u1',
            username: 'aarav',
            isAdmin: false,
            preferences: { language: 'en' },
            calendarToken: 'tok',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(JSON.stringify({ preferences: { language: 'de' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const qc = makeQueryClient()
    render(
      <QueryClientProvider client={qc}>
        <SessionContext.Provider value={authenticatedSession}>
          <LanguageProvider>
            <LanguageProbe />
            <LanguageToggle />
            <CompanyCalendarView
              year={2027}
              entries={[]}
              publicHolidays={[]}
              schoolHolidays={[]}
              regionLabel="North Rhine-Westphalia"
              halfDaysChristmas
              countWeekendsAsVacation={false}
              workDays={[1, 2, 3, 4, 5]}
              showHeatmap={false}
              showPublicHolidays
              showSchoolHolidays={false}
              bridgeDaySet={new Set()}
              bridgeDayMap={new Map()}
              showBridgeDays={false}
              overBudgetDates={new Set()}
              onToggle={() => {}}
              selectedType="vacation"
            />
          </LanguageProvider>
        </SessionContext.Provider>
      </QueryClientProvider>,
    )

    await waitFor(() => {
      expect(screen.getByTestId('lang').textContent).toBe('en')
    })
    expect(document.documentElement.lang).toBe('en')
    expect(localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe('en')
    expect(screen.getByText('Company Calendar 2027')).toBeTruthy()

    // Clicking toggle switches back to 'de' and persists to /api/profile
    fireEvent.click(screen.getByRole('button', { name: 'Auf Deutsch wechseln (DE)' }))

    await waitFor(() => {
      expect(screen.getByTestId('lang').textContent).toBe('de')
    })
    expect(document.documentElement.lang).toBe('de')
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/profile',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ preferences: { language: 'de' } }),
      }),
    )
  })
})
