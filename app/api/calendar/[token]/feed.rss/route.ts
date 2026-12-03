import { resolveCalendarFeed } from '@/lib/calendar-feed-resolver'
import { createOutlookSyncRss, normalizeOutlookColorPreset } from '@/lib/outlook-sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

function parseWindowParam(raw: string | null, fallback: number): number | 'all' {
  if (raw === 'all') return 'all'
  if (raw === null) return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0 || n > 3650) return fallback
  return n
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params
  const { searchParams } = new URL(request.url)

  // Work Outlook primary calendar sync should never import school holidays,
  // public holidays, bridge-day tips, shared overlays, or notes by accident.
  const effectiveParams = new URLSearchParams(searchParams)
  for (const key of ['public', 'school', 'bridge', 'shared', 'notes'] as const) {
    if (!effectiveParams.has(key)) effectiveParams.set(key, '0')
  }

  const resolved = await resolveCalendarFeed(token, effectiveParams, {
    busyStatus: 'oof',
    sensitivity: 'normal',
  })

  if (!resolved.ok) {
    if (resolved.status === 503) {
      return new Response(resolved.message, {
        status: 503,
        headers: { 'Retry-After': '300', 'Cache-Control': 'no-store' },
      })
    }
    return new Response(resolved.message, {
      status: 404,
      headers: { 'Cache-Control': 'no-store' },
    })
  }

  const ensureParam = searchParams.get('ensureCategories')
  const ensureCategories = ensureParam !== '0' && ensureParam !== 'false'
  const reminderParam = searchParams.get('reminder')
  const isReminderOn = reminderParam === '1' || reminderParam === 'true'
  const categoryColorPreset = normalizeOutlookColorPreset(searchParams.get('categoryColor'))
  const pastDays = parseWindowParam(searchParams.get('pastDays'), 60)
  const futureDays = parseWindowParam(searchParams.get('futureDays'), 730)

  const rss = createOutlookSyncRss({
    feedName: resolved.calendarName,
    syncScope: resolved.syncScope,
    entries: resolved.entries,
    calendarOptions: resolved.calendarOptions,
    ensureCategories,
    categoryColorPreset,
    isReminderOn,
    pastDays,
    futureDays,
  })

  return new Response(rss, {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0',
    },
  })
}
