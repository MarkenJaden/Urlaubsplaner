import { randomBytes } from 'node:crypto'
import { Prisma } from '@prisma/client'
import { NextResponse } from 'next/server'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import {
  isValidBusyStatus,
  isValidSensitivity,
  parseCalendarCategories,
  parseCustomSummary,
  serializeCalendarFeed,
} from '@/lib/preferences'
import { jsonError, readJson, validOrigin } from '@/lib/request'
import { markOutlookSyncDirty } from '@/lib/outlook-sync-scheduler'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return jsonError('Nicht angemeldet.', 401)

  const feeds = await prisma.calendarFeed.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: 'asc' },
  })
  return NextResponse.json(
    { feeds: feeds.map(serializeCalendarFeed) },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

function parseSharedOverlayIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null
  const ids = raw
    .filter((item): item is string => typeof item === 'string' && item.trim().length > 0 && item.length <= 120)
    .map(item => item.trim())
    .slice(0, 25)
  return ids.length > 0 ? [...new Set(ids)] : null
}

function parseHexColor(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed.toLowerCase() : null
}

export async function POST(request: Request) {
  if (!validOrigin(request)) return jsonError('Ungültige Anfrage.', 403)
  const session = await auth()
  if (!session?.user?.id) return jsonError('Nicht angemeldet.', 401)

  const existingCount = await prisma.calendarFeed.count({
    where: { userId: session.user.id },
  })
  if (existingCount >= 15) {
    return jsonError('Du kannst maximal 15 separate Kalender-Abos anlegen.', 400)
  }

  const body = await readJson(request)
  const rawName = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : ''
  const name = rawName || `Kalender-Abo ${existingCount + 2}`

  let customSummary: string | null = null
  if (body?.customSummary !== undefined && body?.customSummary !== null) {
    const parsedSummary = parseCustomSummary(body.customSummary)
    if (parsedSummary === null) return jsonError('Ungültiger benutzerdefinierter Termintitel.', 400)
    customSummary = parsedSummary || null
  }

  let categories: string[] | undefined
  if (body?.categories !== undefined && body?.categories !== null) {
    const parsedCats = parseCalendarCategories(body.categories)
    if (!parsedCats) return jsonError('Ungültige Kategorien (max. 15 Einträge, je max. 60 Zeichen).', 400)
    categories = parsedCats
  }

  let busyStatus: string | null = null
  if (body?.busyStatus !== undefined && body?.busyStatus !== null && body?.busyStatus !== '') {
    if (!isValidBusyStatus(body.busyStatus)) return jsonError('Ungültiger Verfügbarkeitsstatus.', 400)
    busyStatus = body.busyStatus
  }

  let sensitivity: string | null = null
  if (body?.sensitivity !== undefined && body?.sensitivity !== null && body?.sensitivity !== '') {
    if (!isValidSensitivity(body.sensitivity)) return jsonError('Ungültige Vertraulichkeit.', 400)
    sensitivity = body.sensitivity
  }

  const feed = await prisma.calendarFeed.create({
    data: {
      userId: session.user.id,
      name,
      token: randomBytes(32).toString('base64url'),
      includeVacations: body?.includeVacations !== undefined ? Boolean(body.includeVacations) : true,
      includeGleittage: body?.includeGleittage !== undefined ? Boolean(body.includeGleittage) : true,
      includeSpecial: body?.includeSpecial !== undefined ? Boolean(body.includeSpecial) : true,
      includeNotes: Boolean(body?.includeNotes),
      includeNoteTitles: body?.includeNoteTitles !== undefined ? Boolean(body.includeNoteTitles) : true,
      includeVacationTitles: body?.includeVacationTitles !== undefined ? Boolean(body.includeVacationTitles) : true,
      customSummary,
      ...(categories !== undefined ? { categories } : {}),
      busyStatus,
      sensitivity,
      includePublicHolidays: Boolean(body?.includePublicHolidays),
      includeSchoolHolidays: Boolean(body?.includeSchoolHolidays),
      includeBridgeDays: Boolean(body?.includeBridgeDays),
      includeSharedOverlays: Boolean(body?.includeSharedOverlays),
      sharedOverlayIds: parseSharedOverlayIds(body?.sharedOverlayIds) ?? undefined,
      color: parseHexColor(body?.color),
    },
  })

  return NextResponse.json({ feed: serializeCalendarFeed(feed) }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
}

export async function PATCH(request: Request) {
  if (!validOrigin(request)) return jsonError('Ungültige Anfrage.', 403)
  const session = await auth()
  if (!session?.user?.id) return jsonError('Nicht angemeldet.', 401)

  const body = await readJson(request)
  if (!body) return jsonError('Ungültige Anfrage.', 400)
  const id = typeof body.id === 'string' ? body.id : ''
  if (!id) return jsonError('Ungültige Abo-ID.', 400)

  const existing = await prisma.calendarFeed.findFirst({
    where: { id, userId: session.user.id },
  })
  if (!existing) return jsonError('Kalender-Abo nicht gefunden.', 404)

  const data: Record<string, unknown> = {}
  if (typeof body.name === 'string') {
    const clean = body.name.trim().slice(0, 60)
    if (clean) data.name = clean
  }
  if (typeof body.includeVacations === 'boolean') data.includeVacations = body.includeVacations
  if (typeof body.includeGleittage === 'boolean') data.includeGleittage = body.includeGleittage
  if (typeof body.includeSpecial === 'boolean') data.includeSpecial = body.includeSpecial
  if (typeof body.includeNotes === 'boolean') data.includeNotes = body.includeNotes
  if (typeof body.includeNoteTitles === 'boolean') data.includeNoteTitles = body.includeNoteTitles
  if (typeof body.includeVacationTitles === 'boolean') data.includeVacationTitles = body.includeVacationTitles
  if (body.customSummary !== undefined) {
    if (body.customSummary === null) {
      data.customSummary = null
    } else {
      const parsedSummary = parseCustomSummary(body.customSummary)
      if (parsedSummary === null) return jsonError('Ungültiger benutzerdefinierter Termintitel.', 400)
      data.customSummary = parsedSummary || null
    }
  }
  if (body.categories !== undefined) {
    if (body.categories === null) {
      data.categories = Prisma.DbNull
    } else {
      const parsedCats = parseCalendarCategories(body.categories)
      if (!parsedCats) return jsonError('Ungültige Kategorien (max. 15 Einträge, je max. 60 Zeichen).', 400)
      data.categories = parsedCats
    }
  }
  if (body.busyStatus !== undefined) {
    if (body.busyStatus === null || body.busyStatus === '') {
      data.busyStatus = null
    } else {
      if (!isValidBusyStatus(body.busyStatus)) return jsonError('Ungültiger Verfügbarkeitsstatus.', 400)
      data.busyStatus = body.busyStatus
    }
  }
  if (body.sensitivity !== undefined) {
    if (body.sensitivity === null || body.sensitivity === '') {
      data.sensitivity = null
    } else {
      if (!isValidSensitivity(body.sensitivity)) return jsonError('Ungültige Vertraulichkeit.', 400)
      data.sensitivity = body.sensitivity
    }
  }
  if (typeof body.includePublicHolidays === 'boolean') data.includePublicHolidays = body.includePublicHolidays
  if (typeof body.includeSchoolHolidays === 'boolean') data.includeSchoolHolidays = body.includeSchoolHolidays
  if (typeof body.includeBridgeDays === 'boolean') data.includeBridgeDays = body.includeBridgeDays
  if (typeof body.includeSharedOverlays === 'boolean') data.includeSharedOverlays = body.includeSharedOverlays
  if (body.sharedOverlayIds !== undefined) {
    data.sharedOverlayIds = body.sharedOverlayIds === null ? Prisma.DbNull : parseSharedOverlayIds(body.sharedOverlayIds)
  }
  if (body.color !== undefined) {
    data.color = body.color === null || body.color === '' ? null : parseHexColor(body.color)
  }
  if (body.rotateToken === true) {
    data.token = randomBytes(32).toString('base64url')
  }

  const feed = await prisma.calendarFeed.update({
    where: { id: existing.id },
    data,
  })

  void markOutlookSyncDirty(session.user.id, feed.id)
  return NextResponse.json({ feed: serializeCalendarFeed(feed) }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function DELETE(request: Request) {
  if (!validOrigin(request)) return jsonError('Ungültige Anfrage.', 403)
  const session = await auth()
  if (!session?.user?.id) return jsonError('Nicht angemeldet.', 401)

  const body = await readJson(request)
  if (!body) return jsonError('Ungültige Anfrage.', 400)
  const id = typeof body.id === 'string' ? body.id : ''
  if (!id) return jsonError('Ungültige Abo-ID.', 400)

  const deleted = await prisma.calendarFeed.deleteMany({
    where: { id, userId: session.user.id },
  })
  if (deleted.count !== 1) return jsonError('Kalender-Abo nicht gefunden.', 404)

  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
}
