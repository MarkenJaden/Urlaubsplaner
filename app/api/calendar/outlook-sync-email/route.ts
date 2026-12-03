import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { isSmtpReady } from '@/lib/mail'
import {
  computeNextPeriodicRunAt,
  ensureOutlookSyncSchedulerStarted,
  sendOutlookSyncForUser,
} from '@/lib/outlook-sync-scheduler'
import { parseOutlookSyncConfig } from '@/lib/preferences'
import { jsonError, readJson, validOrigin } from '@/lib/request'
import type { OutlookSyncScheduleConfig, UserPreferences } from '@/types'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return jsonError('Nicht angemeldet.', 401)
  const [smtpReady, user] = await Promise.all([
    isSmtpReady(),
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { preferences: true },
    }),
  ])
  const prefs = (user?.preferences ?? {}) as UserPreferences
  return NextResponse.json(
    { smtpReady, config: prefs.outlookSyncConfig ?? null },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

function parseWindowVal(raw: unknown, fallback: number): number | 'all' {
  if (raw === 'all') return 'all'
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 3650) return raw
  return fallback
}

export async function POST(request: Request) {
  if (!validOrigin(request)) return jsonError('Ungültige Anfrage.', 403)
  const session = await auth()
  if (!session?.user?.id) return jsonError('Nicht angemeldet.', 401)

  const body = await readJson(request)
  if (!body) return jsonError('Ungültige Anfrage.', 400)

  const result = await sendOutlookSyncForUser({
    userId: session.user.id,
    feedId: typeof body.feedId === 'string' ? body.feedId : undefined,
    toEmail: typeof body.toEmail === 'string' ? body.toEmail : undefined,
    ensureCategories: body.ensureCategories !== false,
    categoryColor: typeof body.categoryColor === 'string' ? body.categoryColor : undefined,
    reminder: body.reminder === true,
    includeNotes: body.includeNotes === true,
    pastDays: parseWindowVal(body.pastDays, 60),
    futureDays: parseWindowVal(body.futureDays, 730),
  })

  if (!result.ok) {
    return jsonError(result.message, result.status)
  }

  return NextResponse.json(
    {
      ok: true,
      sentTo: result.sentTo,
      eventCount: result.eventCount,
      config: result.config,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

export async function PUT(request: Request) {
  if (!validOrigin(request)) return jsonError('Ungültige Anfrage.', 403)
  const session = await auth()
  if (!session?.user?.id) return jsonError('Nicht angemeldet.', 401)

  const body = await readJson(request)
  const parsed = parseOutlookSyncConfig(body?.config)
  if (!parsed) {
    return jsonError('Ungültige Sync-Zeitplan-Einstellungen. Für automatischen Versand ist eine gültige E-Mail-Adresse erforderlich.', 400)
  }

  const now = new Date()
  const saved = await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ preferences: UserPreferences }>>`
      SELECT "preferences" FROM "User" WHERE "id" = ${session.user.id} FOR UPDATE
    `
    if (!rows[0]) throw new Error('User no longer exists')
    const currentPrefs = (rows[0].preferences ?? {}) as UserPreferences
    const prevCfg = currentPrefs.outlookSyncConfig

    let nextRunAt: string | null = null
    if (parsed.mode === 'periodic' || parsed.mode === 'both') {
      nextRunAt = computeNextPeriodicRunAt(parsed.intervalHours, now)
      if (parsed.mode === 'both' && prevCfg?.pendingSince && prevCfg.nextRunAt && prevCfg.nextRunAt < nextRunAt) {
        nextRunAt = prevCfg.nextRunAt
      }
    } else if (parsed.mode === 'on_change' && prevCfg?.pendingSince) {
      nextRunAt = new Date(now.getTime() + parsed.debounceMinutes * 60_000).toISOString()
    }

    const nextConfig: OutlookSyncScheduleConfig = {
      ...parsed,
      pendingSince: parsed.mode === 'on_change' || parsed.mode === 'both' ? (prevCfg?.pendingSince ?? null) : null,
      nextRunAt,
      lastSentAt: prevCfg?.lastSentAt ?? null,
      lastSentHash: prevCfg?.lastSentHash ?? null,
      lastError: null,
    }

    const nextPrefs: UserPreferences = {
      ...currentPrefs,
      outlookSyncConfig: nextConfig,
    }
    await tx.user.update({
      where: { id: session.user.id },
      data: { preferences: nextPrefs as object },
    })
    return nextConfig
  })

  if (saved.mode !== 'manual') {
    ensureOutlookSyncSchedulerStarted()
  }

  return NextResponse.json(
    { ok: true, config: saved },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
