import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { isSmtpReady, sendOutlookSyncEmail } from '@/lib/mail'
import { resolveCalendarFeed } from '@/lib/calendar-feed-resolver'
import { createOutlookSyncItems, createOutlookSyncJson, normalizeOutlookColorPreset } from '@/lib/outlook-sync'
import { parseOutlookSyncConfig } from '@/lib/preferences'
import type { OutlookSyncScheduleConfig, UserPreferences } from '@/types'

interface SchedulerState {
  started: boolean
  running: boolean
  timer?: ReturnType<typeof setInterval>
}

const globalForScheduler = globalThis as unknown as {
  __urlaubsplanerOutlookScheduler?: SchedulerState
}

function getSchedulerState(): SchedulerState {
  if (!globalForScheduler.__urlaubsplanerOutlookScheduler) {
    globalForScheduler.__urlaubsplanerOutlookScheduler = {
      started: false,
      running: false,
    }
  }
  return globalForScheduler.__urlaubsplanerOutlookScheduler
}

export function computeNextPeriodicRunAt(intervalHours: number, now = new Date()): string {
  return new Date(now.getTime() + intervalHours * 3_600_000).toISOString()
}

async function updateStoredSyncConfig(
  userId: string,
  updater: (current: OutlookSyncScheduleConfig | undefined) => OutlookSyncScheduleConfig | null,
): Promise<OutlookSyncScheduleConfig | null> {
  return await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ preferences: UserPreferences }>>`
      SELECT "preferences" FROM "User" WHERE "id" = ${userId} FOR UPDATE
    `
    if (!rows[0]) return null
    const prefs = (rows[0].preferences ?? {}) as UserPreferences
    const nextConfig = updater(prefs.outlookSyncConfig)
    if (!nextConfig) return null
    const nextPrefs: UserPreferences = {
      ...prefs,
      outlookSyncConfig: nextConfig,
    }
    await tx.user.update({
      where: { id: userId },
      data: { preferences: nextPrefs as object },
    })
    return nextConfig
  })
}

export interface SendOutlookSyncOptions {
  userId: string
  feedId?: string
  toEmail?: string
  ensureCategories?: boolean
  categoryColor?: string
  reminder?: boolean
  includeNotes?: boolean
  pastDays?: number | 'all'
  futureDays?: number | 'all'
  skipIfUnchanged?: boolean
  now?: Date
}

export type SendOutlookSyncResult =
  | { ok: false; status: number; message: string }
  | {
      ok: true
      sent: boolean
      skippedUnchanged?: boolean
      sentTo: string
      eventCount: number
      config: OutlookSyncScheduleConfig | null
    }

export async function sendOutlookSyncForUser(options: SendOutlookSyncOptions): Promise<SendOutlookSyncResult> {
  const now = options.now ?? new Date()
  if (!(await isSmtpReady())) {
    return { ok: false, status: 503, message: 'E-Mail-Versand (SMTP) ist auf diesem Server nicht aktiviert.' }
  }

  const user = await prisma.user.findUnique({
    where: { id: options.userId },
    select: { id: true, email: true, calendarToken: true, preferences: true },
  })
  if (!user) {
    return { ok: false, status: 404, message: 'Konto nicht gefunden.' }
  }

  const prefs = (user.preferences ?? {}) as UserPreferences
  const existingCfg = prefs.outlookSyncConfig

  const targetEmail = (options.toEmail ?? existingCfg?.targetEmail ?? user.email ?? '').trim()
  if (!targetEmail || targetEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
    return { ok: false, status: 400, message: 'Bitte gib eine gültige Arbeits-E-Mail-Adresse an.' }
  }

  const feedId = (options.feedId ?? existingCfg?.feedId ?? 'main').trim() || 'main'
  let token = user.calendarToken
  if (feedId !== 'main') {
    const feed = await prisma.calendarFeed.findFirst({
      where: { id: feedId, userId: user.id },
      select: { token: true },
    })
    if (!feed) {
      return { ok: false, status: 404, message: 'Kalender-Abo nicht gefunden.' }
    }
    token = feed.token
  }

  const includeNotes = options.includeNotes ?? existingCfg?.includeNotes ?? false
  const searchParams = new URLSearchParams({
    public: '0',
    school: '0',
    bridge: '0',
    shared: '0',
    notes: includeNotes ? '1' : '0',
  })

  const resolved = await resolveCalendarFeed(token, searchParams, {
    busyStatus: 'oof',
    sensitivity: 'normal',
  })
  if (!resolved.ok) {
    return { ok: false, status: resolved.status, message: resolved.message }
  }

  const syncParams = {
    feedName: resolved.calendarName,
    syncScope: resolved.syncScope,
    entries: resolved.entries,
    calendarOptions: resolved.calendarOptions,
    ensureCategories: options.ensureCategories ?? existingCfg?.ensureCategories ?? true,
    categoryColorPreset: normalizeOutlookColorPreset(options.categoryColor ?? existingCfg?.categoryColor),
    isReminderOn: options.reminder ?? existingCfg?.reminder ?? false,
    pastDays: options.pastDays ?? existingCfg?.pastDays ?? 60,
    futureDays: options.futureDays ?? existingCfg?.futureDays ?? 730,
    now,
  }

  const items = createOutlookSyncItems(syncParams)
  const jsonContent = createOutlookSyncJson(syncParams)
  const payloadHash = createHash('sha256').update(jsonContent).digest('hex').slice(0, 24)

  if (options.skipIfUnchanged && existingCfg?.lastSentHash === payloadHash) {
    const updatedCfg = await updateStoredSyncConfig(user.id, current => {
      if (!current) return null
      const nextRunAt =
        current.mode === 'periodic' || current.mode === 'both'
          ? computeNextPeriodicRunAt(current.intervalHours, now)
          : null
      return {
        ...current,
        pendingSince: null,
        lastError: null,
        nextRunAt,
      }
    })
    return {
      ok: true,
      sent: false,
      skippedUnchanged: true,
      sentTo: targetEmail,
      eventCount: items.events.length,
      config: updatedCfg,
    }
  }

  try {
    await sendOutlookSyncEmail({
      to: targetEmail,
      feedName: resolved.calendarName,
      jsonContent,
      eventCount: items.events.length,
      categories: items.config.categories,
    })
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Sync-E-Mail konnte nicht gesendet werden.'
    await updateStoredSyncConfig(user.id, current => {
      if (!current) return null
      return {
        ...current,
        lastError: errMsg.slice(0, 480),
        nextRunAt:
          current.mode === 'manual'
            ? null
            : new Date(now.getTime() + 15 * 60_000).toISOString(),
      }
    }).catch(() => undefined)
    return { ok: false, status: 502, message: errMsg }
  }

  const nowIso = now.toISOString()
  const updatedCfg = await updateStoredSyncConfig(user.id, current => {
    if (!current) return null
    const nextRunAt =
      current.mode === 'periodic' || current.mode === 'both'
        ? computeNextPeriodicRunAt(current.intervalHours, now)
        : null
    return {
      ...current,
      pendingSince: null,
      lastSentAt: nowIso,
      lastSentHash: payloadHash,
      lastError: null,
      nextRunAt,
    }
  })

  return {
    ok: true,
    sent: true,
    sentTo: targetEmail,
    eventCount: items.events.length,
    config: updatedCfg,
  }
}

export async function markOutlookSyncDirty(
  userId: string,
  changedFeedId?: string,
  now = new Date(),
): Promise<void> {
  try {
    let triggerImmediate = false
    const updated = await updateStoredSyncConfig(userId, current => {
      const parsed = parseOutlookSyncConfig(current)
      if (!parsed) return null
      if (parsed.mode !== 'on_change' && parsed.mode !== 'both') return null
      if (!parsed.targetEmail) return null
      if (changedFeedId && parsed.feedId !== changedFeedId) return null

      const delayMs = parsed.debounceMinutes * 60_000
      const nextDebounceIso = new Date(now.getTime() + delayMs).toISOString()
      if (parsed.debounceMinutes === 0) triggerImmediate = true

      return {
        ...parsed,
        pendingSince: parsed.pendingSince ?? now.toISOString(),
        nextRunAt: nextDebounceIso,
      }
    })

    if (!updated) return
    ensureOutlookSyncSchedulerStarted()
    if (triggerImmediate) {
      const timer = setTimeout(() => {
        void runDueOutlookSyncs()
      }, 1500)
      timer.unref?.()
    }
  } catch {
    // Never fail user mutations if scheduler metadata update fails
  }
}

export async function runDueOutlookSyncs(now = new Date()): Promise<number> {
  const state = getSchedulerState()
  if (state.running) return 0
  state.running = true
  let processed = 0

  try {
    if (!(await isSmtpReady())) return 0

    const nowIso = now.toISOString()
    const dueUsers = await prisma.$queryRaw<Array<{ id: string; preferences: UserPreferences }>>`
      SELECT "id", "preferences"
      FROM "User"
      WHERE "preferences"->'outlookSyncConfig'->>'mode' IN ('on_change', 'periodic', 'both')
        AND "preferences"->'outlookSyncConfig'->>'nextRunAt' IS NOT NULL
        AND ("preferences"->'outlookSyncConfig'->>'nextRunAt') <= ${nowIso}
      LIMIT 50
    `

    for (const row of dueUsers) {
      const cfg = parseOutlookSyncConfig((row.preferences ?? {}).outlookSyncConfig)
      if (!cfg || !cfg.targetEmail || cfg.mode === 'manual') continue
      const isPendingChange = Boolean(cfg.pendingSince)
      const skipIfUnchanged = !isPendingChange && Boolean(cfg.onlyIfChangedOnPeriodic)
      await sendOutlookSyncForUser({
        userId: row.id,
        skipIfUnchanged,
        now,
      }).catch(() => undefined)
      processed++
    }
  } catch {
    // Ignore transient DB errors during background tick
  } finally {
    state.running = false
  }
  return processed
}

export function ensureOutlookSyncSchedulerStarted(): void {
  const state = getSchedulerState()
  if (state.started) return
  state.started = true
  state.timer = setInterval(() => {
    void runDueOutlookSyncs()
  }, 60_000)
  state.timer.unref?.()
}
