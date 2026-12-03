import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { getPublicOAuthStatus, isUserAdmin } from '@/lib/admin'
import { NextResponse } from 'next/server'
import { mergePreferences, parsePreferences, serializeCalendarFeed } from '@/lib/preferences'
import { jsonError, readJson, validOrigin } from '@/lib/request'
import { publishPlanUpdate } from '@/lib/realtime-hub'
import { markOutlookSyncDirty } from '@/lib/outlook-sync-scheduler'
import { stripOwnShareOverlays } from '@/lib/user'
import type { UserPreferences } from '@/types'

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) return jsonError('Unauthorized', 401)
  const [user, oauthStatus] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: session.user.id },
      include: {
        calendarFeeds: {
          orderBy: { createdAt: 'asc' },
        },
        passkeys: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            name: true,
            createdAt: true,
            lastUsedAt: true,
          },
        },
      },
    }),
    getPublicOAuthStatus(),
  ])
  const cleaned = await stripOwnShareOverlays(user.id, (user.preferences ?? {}) as UserPreferences)
  if (cleaned.changed) {
    await prisma.user.update({
      where: { id: user.id },
      data: { preferences: cleaned.preferences as object },
    })
  }
  return NextResponse.json(
    {
      id: user.id,
      name: user.name,
      email: user.email,
      username: user.username,
      hasLocalAccount: Boolean(user.passwordHash),
      totpEnabled: Boolean(user.totpEnabled),
      passkeys: user.passkeys,
      googleLinked: Boolean(user.googleId || user.keycloakId.startsWith('google:')),
      githubLinked: Boolean(user.githubId || user.keycloakId.startsWith('github:')),
      googleOAuthEnabled: oauthStatus.googleEnabled,
      githubOAuthEnabled: oauthStatus.githubEnabled,
      calendarToken: user.calendarToken,
      calendarFeeds: user.calendarFeeds.map(serializeCalendarFeed),
      preferences: cleaned.preferences,
      isAdmin: isUserAdmin(user),
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}

export async function PATCH(request: Request) {
  if (!validOrigin(request)) return jsonError('Ungültige Anfrage.', 403)
  const session = await auth()
  if (!session?.user?.id) return jsonError('Unauthorized', 401)
  const body = await readJson(request)
  const patch = parsePreferences(body?.preferences)
  if (!patch) return jsonError('Ungültige Einstellungen.')
  const preferences = await prisma.$transaction(async tx => {
    const rows = await tx.$queryRaw<Array<{ preferences: UserPreferences }>>`SELECT "preferences" FROM "User" WHERE "id" = ${session.user.id} FOR UPDATE`
    if (!rows[0]) throw new Error('User no longer exists')
    const merged = mergePreferences(rows[0].preferences, patch)
    const { preferences: cleanedPrefs } = await stripOwnShareOverlays(session.user.id, merged)
    await tx.user.update({ where: { id: session.user.id }, data: { preferences: cleanedPrefs as object } })
    return cleanedPrefs
  })
  publishPlanUpdate({ userId: session.user.id })
  if (
    patch.feedIncludeVacations !== undefined ||
    patch.feedIncludeGleittage !== undefined ||
    patch.feedIncludeSpecial !== undefined ||
    patch.feedIncludeNotes !== undefined ||
    patch.feedIncludeVacationTitles !== undefined ||
    patch.feedCustomSummary !== undefined ||
    patch.feedCategories !== undefined ||
    patch.feedBusyStatus !== undefined ||
    patch.feedSensitivity !== undefined
  ) {
    void markOutlookSyncDirty(session.user.id, 'main')
  }
  return NextResponse.json({ preferences }, { headers: { 'Cache-Control': 'no-store' } })
}
