import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { isSmtpReady, sendOutlookSyncEmail } from '@/lib/mail'
import { resolveCalendarFeed } from '@/lib/calendar-feed-resolver'
import { createOutlookSyncItems, createOutlookSyncJson, normalizeOutlookColorPreset } from '@/lib/outlook-sync'
import { jsonError, readJson, validOrigin } from '@/lib/request'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return jsonError('Nicht angemeldet.', 401)
  const smtpReady = await isSmtpReady()
  return NextResponse.json({ smtpReady }, { headers: { 'Cache-Control': 'no-store' } })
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

  if (!(await isSmtpReady())) {
    return jsonError('E-Mail-Versand (SMTP) ist auf diesem Server nicht aktiviert.', 503)
  }

  const body = await readJson(request)
  if (!body) return jsonError('Ungültige Anfrage.', 400)

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: session.user.id },
    select: { id: true, email: true, calendarToken: true },
  })

  const rawEmail = typeof body.toEmail === 'string' ? body.toEmail.trim() : (user.email ?? '')
  if (!rawEmail || rawEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    return jsonError('Bitte gib eine gültige Arbeits-E-Mail-Adresse an.', 400)
  }

  let token = user.calendarToken
  const feedId = typeof body.feedId === 'string' ? body.feedId.trim() : ''
  if (feedId && feedId !== 'main') {
    const feed = await prisma.calendarFeed.findFirst({
      where: { id: feedId, userId: user.id },
      select: { token: true },
    })
    if (!feed) return jsonError('Kalender-Abo nicht gefunden.', 404)
    token = feed.token
  }

  const searchParams = new URLSearchParams({
    public: '0',
    school: '0',
    bridge: '0',
    shared: '0',
    notes: body.includeNotes === true ? '1' : '0',
  })

  const resolved = await resolveCalendarFeed(token, searchParams, {
    busyStatus: 'oof',
    sensitivity: 'normal',
  })
  if (!resolved.ok) {
    return jsonError(resolved.message, resolved.status)
  }

  const syncParams = {
    feedName: resolved.calendarName,
    syncScope: resolved.syncScope,
    entries: resolved.entries,
    calendarOptions: resolved.calendarOptions,
    ensureCategories: body.ensureCategories !== false,
    categoryColorPreset: normalizeOutlookColorPreset(
      typeof body.categoryColor === 'string' ? body.categoryColor : null,
    ),
    isReminderOn: body.reminder === true,
    pastDays: parseWindowVal(body.pastDays, 60),
    futureDays: parseWindowVal(body.futureDays, 730),
  }

  const items = createOutlookSyncItems(syncParams)
  const jsonContent = createOutlookSyncJson(syncParams)

  try {
    await sendOutlookSyncEmail({
      to: rawEmail,
      feedName: resolved.calendarName,
      jsonContent,
      eventCount: items.events.length,
      categories: items.config.categories,
    })
  } catch (err) {
    return jsonError(
      err instanceof Error ? err.message : 'Sync-E-Mail konnte nicht gesendet werden.',
      502,
    )
  }

  return NextResponse.json(
    { ok: true, sentTo: rawEmail, eventCount: items.events.length },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
