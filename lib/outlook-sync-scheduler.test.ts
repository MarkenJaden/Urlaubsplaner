import { afterEach, describe, expect, it, vi } from 'vitest'
import { computeNextPeriodicRunAt } from './outlook-sync-scheduler'

const mocks = vi.hoisted(() => ({
  isSmtpReady: vi.fn(),
  sendOutlookSyncEmail: vi.fn(),
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
  queryRaw: vi.fn(),
  feedFindFirst: vi.fn(),
}))

vi.mock('@/lib/mail', () => ({
  isSmtpReady: mocks.isSmtpReady,
  sendOutlookSyncEmail: mocks.sendOutlookSyncEmail,
}))

vi.mock('@/lib/prisma', () => ({
  prisma: {
    $transaction: async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        $queryRaw: mocks.queryRaw,
        user: { update: mocks.userUpdate },
      }),
    $queryRaw: mocks.queryRaw,
    user: { findUnique: mocks.userFindUnique, update: mocks.userUpdate },
    calendarFeed: { findFirst: mocks.feedFindFirst },
  },
}))

const { markOutlookSyncDirty, runDueOutlookSyncs } = await import('./outlook-sync-scheduler')

afterEach(() => {
  vi.clearAllMocks()
})

describe('Outlook sync scheduler', () => {
  it('computes next periodic run timestamp', () => {
    const base = new Date('2026-12-03T10:00:00.000Z')
    expect(computeNextPeriodicRunAt(12, base)).toBe('2026-12-03T22:00:00.000Z')
  })

  it('batches rapid vacation changes using debounceMinutes when mode is on_change or both', async () => {
    const now = new Date('2026-12-03T12:00:00.000Z')
    mocks.queryRaw.mockResolvedValue([
      {
        preferences: {
          outlookSyncConfig: {
            mode: 'on_change',
            targetEmail: 'work@firma.de',
            feedId: 'main',
            debounceMinutes: 10,
            intervalHours: 24,
          },
        },
      },
    ])
    mocks.userUpdate.mockResolvedValue({})

    await markOutlookSyncDirty('user-1', undefined, now)

    expect(mocks.userUpdate).toHaveBeenCalledTimes(1)
    const savedCfg = mocks.userUpdate.mock.calls[0][0].data.preferences.outlookSyncConfig
    expect(savedCfg.pendingSince).toBe('2026-12-03T12:00:00.000Z')
    expect(savedCfg.nextRunAt).toBe('2026-12-03T12:10:00.000Z')
  })

  it('ignores changes on unrelated feeds when a specific feedId is configured', async () => {
    mocks.queryRaw.mockResolvedValue([
      {
        preferences: {
          outlookSyncConfig: {
            mode: 'both',
            targetEmail: 'work@firma.de',
            feedId: 'feed-work',
            debounceMinutes: 10,
            intervalHours: 24,
          },
        },
      },
    ])

    await markOutlookSyncDirty('user-1', 'feed-other')
    expect(mocks.userUpdate).not.toHaveBeenCalled()
  })

  it('runs due periodic syncs and advances nextRunAt', async () => {
    const now = new Date('2026-12-03T15:00:00.000Z')
    const cfg = {
      mode: 'periodic' as const,
      targetEmail: 'work@firma.de',
      feedId: 'main',
      debounceMinutes: 10,
      intervalHours: 24,
      onlyIfChangedOnPeriodic: false,
      nextRunAt: '2026-12-03T14:55:00.000Z',
    }
    mocks.isSmtpReady.mockResolvedValue(true)
    mocks.queryRaw
      .mockResolvedValueOnce([{ id: 'user-1', preferences: { outlookSyncConfig: cfg } }])
      .mockResolvedValueOnce([{ preferences: { outlookSyncConfig: cfg } }])
    mocks.userFindUnique.mockResolvedValue({
      id: 'user-1',
      email: 'work@firma.de',
      calendarToken: 'a'.repeat(32),
      preferences: { outlookSyncConfig: cfg },
    })
    mocks.sendOutlookSyncEmail.mockResolvedValue(undefined)
    mocks.userUpdate.mockResolvedValue({})

    // Mock userLib lookups used by resolveCalendarFeed
    const userLib = await import('@/lib/user')
    vi.spyOn(userLib, 'getUserByToken').mockResolvedValue({
      id: 'user-1',
      name: 'Max',
      preferences: {},
      vacations: [],
    } as never)

    const processed = await runDueOutlookSyncs(now)
    expect(processed).toBe(1)
    expect(mocks.sendOutlookSyncEmail).toHaveBeenCalledTimes(1)
    const updatedCfg = mocks.userUpdate.mock.calls[0][0].data.preferences.outlookSyncConfig
    expect(updatedCfg.lastSentAt).toBe('2026-12-03T15:00:00.000Z')
    expect(updatedCfg.nextRunAt).toBe('2026-12-04T15:00:00.000Z')
  })
})
