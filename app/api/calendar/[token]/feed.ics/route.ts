import { createCalendar } from '@/lib/calendar'
import { resolveCalendarFeed } from '@/lib/calendar-feed-resolver'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params
  const { searchParams } = new URL(request.url)
  const resolved = await resolveCalendarFeed(token, searchParams)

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

  const ics = createCalendar(resolved.entries, resolved.calendarOptions)

  return new Response(ics, {
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="urlaubsplaner.ics"',
      'Cache-Control': 'private, no-store, max-age=0',
    },
  })
}
