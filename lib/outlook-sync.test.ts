import { afterEach, describe, expect, it, vi } from 'vitest'
import { createZipArchive, readZipArchive } from './zip'
import {
  buildPowerAutomateOutlookEmailPackageZip,
  buildPowerAutomatePackageZip,
  createOutlookSyncJson,
  createOutlookSyncRss,
  OUTLOOK_EXT_PROP_ID,
} from './outlook-sync'

const user = vi.hoisted(() => ({ getUserByToken: vi.fn(), getCalendarFeedByToken: vi.fn() }))
vi.mock('@/lib/user', () => user)

const { GET: getRss } = await import('@/app/api/calendar/[token]/feed.rss/route')
const { GET: getSyncJson } = await import('@/app/api/calendar/[token]/sync.json/route')

const token = 'b'.repeat(43)

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
}

function extractDescriptions(rss: string): Array<Record<string, unknown>> {
  const matches = [...rss.matchAll(/<item>[\s\S]*?<description>([\s\S]*?)<\/description>[\s\S]*?<\/item>/g)]
  return matches.map(m => JSON.parse(decodeXmlEntities(m[1])))
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  user.getUserByToken.mockReset()
  user.getCalendarFeedByToken.mockReset()
})

describe('PKZIP archive builder', () => {
  it('writes valid STORE ZIP entries with UTF-8 filenames and verified CRC-32', () => {
    const bytes = createZipArchive([
      { path: 'manifest.json', content: '{"hello":"wörld"}' },
      { path: 'nested/dir/data.txt', content: 'Urlaubsplaner 🚀' },
    ])
    const parsed = readZipArchive(bytes)
    expect(parsed.get('manifest.json')).toBe('{"hello":"wörld"}')
    expect(parsed.get('nested/dir/data.txt')).toBe('Urlaubsplaner 🚀')
  })
})

describe('Power Automate Outlook sync package (.zip)', () => {
  it('generates valid legacy package structure without invalid authentication property', () => {
    const rssUrl = 'https://planner.example.com/api/calendar/tok123/feed.rss?ensureCategories=1'
    const bytes = buildPowerAutomatePackageZip({
      feedRssUrl: rssUrl,
      flowDisplayName: 'Mein Team Urlaub Sync',
      intervalHours: 3,
    })

    const files = readZipArchive(bytes)
    expect(files.has('manifest.json')).toBe(true)
    expect(files.has('Microsoft.Flow/flows/manifest.json')).toBe(true)

    const rootManifest = JSON.parse(files.get('manifest.json')!)
    expect(rootManifest.schema).toBe('1.0')
    expect(rootManifest.details.displayName).toBe('Mein Team Urlaub Sync')

    const flowsManifest = JSON.parse(files.get('Microsoft.Flow/flows/manifest.json')!)
    const flowGuid = flowsManifest.flowAssets.assetPaths[0] as string
    expect(flowGuid).toMatch(/^[0-9a-f-]{36}$/)

    const apisMap = JSON.parse(files.get(`Microsoft.Flow/flows/${flowGuid}/apisMap.json`)!)
    const connectionsMap = JSON.parse(files.get(`Microsoft.Flow/flows/${flowGuid}/connectionsMap.json`)!)
    expect(Object.keys(apisMap)).toEqual(['shared_rss', 'shared_office365'])
    expect(Object.keys(connectionsMap)).toEqual(['shared_rss', 'shared_office365'])

    const def = JSON.parse(files.get(`Microsoft.Flow/flows/${flowGuid}/definition.json`)!)
    expect(def.properties.connectionReferences.shared_rss.id).toBe('/providers/Microsoft.PowerApps/apis/shared_rss')
    expect(def.properties.connectionReferences.shared_office365.id).toBe('/providers/Microsoft.PowerApps/apis/shared_office365')
    expect(def.properties.definition.triggers.Recurrence.recurrence.interval).toBe(3)

    const defString = JSON.stringify(def.properties.definition)
    // Power Automate rejects explicit `authentication` on OpenApiConnection inputs
    expect(defString).not.toContain('"authentication"')
    // Cache-busted RSS URL uses `&` because rssUrl already has `?`
    expect(defString).toContain(`${rssUrl}&_ts=@{utcNow('yyyyMMddHHmm')}`)
    // Dynamic eventId segments use WDL uriComponent()
    expect(defString).toContain('@{uriComponent(')
    expect(defString).not.toContain('encodeURIComponent')

    // Graph HttpRequest Body parameters must be serialized JSON strings
    const verifyActions = def.properties.definition.actions.Verify_Feed_Healthy.actions
    const createCatBody =
      verifyActions.Condition_Ensure_Categories.actions.Apply_to_each_Category.actions.Condition_Category_Missing.actions.Create_Master_Category.inputs.parameters.Body
    const createEventBody =
      verifyActions.Apply_to_each_Desired_Event.actions.Condition_Event_Exists.actions.Create_Outlook_Event.inputs.parameters.Body
    const updateEventBody =
      verifyActions.Apply_to_each_Desired_Event.actions.Condition_Event_Exists.else.actions.Condition_Event_Changed.actions.Update_Outlook_Event.inputs.parameters.Body

    expect(typeof createCatBody).toBe('string')
    expect(createCatBody.startsWith('@{string(')).toBe(true)
    expect(typeof createEventBody).toBe('string')
    expect(createEventBody.startsWith('@{string(')).toBe(true)
    expect(typeof updateEventBody).toBe('string')
    expect(updateEventBody.startsWith('@{string(')).toBe(true)
  })

  it('generates a 1-connector Outlook-only email package with no RSS/HTTP connector (DLP-safe)', () => {
    const bytes = buildPowerAutomateOutlookEmailPackageZip({
      flowDisplayName: 'DLP-Safe Outlook Sync',
      deleteEmailAfterSync: true,
    })

    const files = readZipArchive(bytes)
    const flowsManifest = JSON.parse(files.get('Microsoft.Flow/flows/manifest.json')!)
    const flowGuid = flowsManifest.flowAssets.assetPaths[0] as string

    const apisMap = JSON.parse(files.get(`Microsoft.Flow/flows/${flowGuid}/apisMap.json`)!)
    const connectionsMap = JSON.parse(files.get(`Microsoft.Flow/flows/${flowGuid}/connectionsMap.json`)!)
    expect(Object.keys(apisMap)).toEqual(['shared_office365'])
    expect(Object.keys(connectionsMap)).toEqual(['shared_office365'])

    const def = JSON.parse(files.get(`Microsoft.Flow/flows/${flowGuid}/definition.json`)!)
    expect(Object.keys(def.properties.connectionReferences)).toEqual(['shared_office365'])
    expect(def.properties.definition.triggers.When_a_new_email_arrives_V3.splitOn).toBe("@triggerOutputs()?['body/value']")
    expect(def.properties.definition.triggers.When_a_new_email_arrives_V3.inputs.host.operationId).toBe('OnNewEmailV3')
    expect(def.properties.definition.triggers.When_a_new_email_arrives_V3.inputs.parameters.subjectFilter).toBe('[Urlaubsplaner-Sync]')

    const defString = JSON.stringify(def.properties.definition)
    expect(defString).not.toContain('shared_rss')
    expect(defString).not.toContain('"authentication"')
    expect(defString).toContain('DeleteEmail_V2')
    expect(defString).toContain('@{string(')
  })
})

describe('Outlook sync RSS feed builder and route', () => {
  it('emits config item and event items with custom categories, sync tags, and date window filtering', () => {
    const rss = createOutlookSyncRss({
      feedName: 'Urlaubsplaner – Work',
      syncScope: 'up-feed-custom1',
      now: new Date('2026-07-01T12:00:00Z'),
      pastDays: 30,
      futureDays: 365,
      ensureCategories: true,
      categoryColorPreset: 'preset8',
      isReminderOn: false,
      entries: [
        {
          id: 'old',
          userId: 'user-1',
          date: '2025-01-05',
          type: 'vacation',
          title: 'Alter Urlaub',
          year: 2025,
          createdAt: '2025-01-01T00:00:00Z',
          updatedAt: '2025-01-01T00:00:00Z',
        },
        {
          id: 'v1',
          userId: 'user-1',
          date: '2026-07-13',
          type: 'vacation',
          title: 'Privat Nordsee',
          year: 2026,
          createdAt: '2026-06-01T00:00:00Z',
          updatedAt: '2026-06-01T00:00:00Z',
        },
        {
          id: 'v2',
          userId: 'user-1',
          date: '2026-07-14',
          type: 'vacation',
          title: 'Privat Nordsee',
          year: 2026,
          createdAt: '2026-06-01T00:00:00Z',
          updatedAt: '2026-06-01T00:00:00Z',
        },
      ],
      calendarOptions: {
        categories: ['CustomTeamOff', 'Out of Office'],
        busyStatus: 'oof',
        sensitivity: 'normal',
        includeVacationTitles: false,
        customSummary: 'Urlaub (Abwesend)',
      },
    })

    const items = extractDescriptions(rss)
    expect(items).toHaveLength(2)

    const config = items[0]
    expect(config.kind).toBe('config')
    expect(config.syncScope).toBe('up-feed-custom1')
    expect(config.categories).toEqual(['CustomTeamOff', 'Out of Office'])
    expect(config.categoryColorPreset).toBe('preset8')
    expect(String(config.existingEventsGraphUri)).toContain('https://graph.microsoft.com/v1.0/me/calendar/events?')
    expect(String(config.existingEventsGraphUri)).toContain(encodeURIComponent('up-feed-custom1|'))

    const eventItem = items[1] as {
      kind: string
      syncKey: string
      fullSyncTag: string
      eventPayload: {
        subject: string
        isAllDay: boolean
        start: { dateTime: string; timeZone: string }
        end: { dateTime: string; timeZone: string }
        showAs: string
        sensitivity: string
        isReminderOn: boolean
        categories: string[]
        singleValueExtendedProperties: Array<{ id: string; value: string }>
      }
    }
    expect(eventItem.kind).toBe('event')
    expect(eventItem.syncKey).toBe('up-feed-custom1|user-1-2026-07-13-vacation@urlaubsplaner')
    expect(eventItem.eventPayload.subject).toBe('Urlaub (Abwesend)')
    expect(eventItem.eventPayload.isAllDay).toBe(true)
    expect(eventItem.eventPayload.start).toEqual({ dateTime: '2026-07-13T00:00:00', timeZone: 'UTC' })
    expect(eventItem.eventPayload.end).toEqual({ dateTime: '2026-07-15T00:00:00', timeZone: 'UTC' })
    expect(eventItem.eventPayload.showAs).toBe('oof')
    expect(eventItem.eventPayload.sensitivity).toBe('normal')
    expect(eventItem.eventPayload.isReminderOn).toBe(false)
    expect(eventItem.eventPayload.categories).toEqual(['CustomTeamOff', 'Out of Office'])
    expect(eventItem.eventPayload.singleValueExtendedProperties[0]).toEqual({
      id: OUTLOOK_EXT_PROP_ID,
      value: eventItem.fullSyncTag,
    })
  })

  it('serves RSS sync feed at /api/calendar/[token]/feed.rss with 404 protection', async () => {
    expect((await getRss(new Request('http://localhost/api/calendar/bad/feed.rss'), { params: Promise.resolve({ token: 'bad' }) })).status).toBe(404)

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-01T12:00:00Z'))
    user.getUserByToken.mockResolvedValue({
      id: 'user-99',
      name: 'Anna',
      preferences: {
        feedCategories: ['Abwesend', 'TeamKalender'],
        feedIncludeVacationTitles: false,
      },
      vacations: [
        {
          id: 'v1',
          userId: 'user-99',
          date: new Date('2026-08-10T00:00:00Z'),
          type: 'vacation',
          title: 'Italien',
          year: 2026,
          createdAt: new Date('2026-06-01T00:00:00Z'),
          updatedAt: new Date('2026-06-01T00:00:00Z'),
        },
      ],
    })

    const res = await getRss(
      new Request(`http://localhost/api/calendar/${token}/feed.rss?categoryColor=preset0&reminder=1`),
      { params: Promise.resolve({ token }) },
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/rss+xml; charset=utf-8')
    const xml = await res.text()
    const items = extractDescriptions(xml)
    expect(items[0].categoryColorPreset).toBe('preset0')
    expect(items[0].categories).toEqual(['Abwesend', 'TeamKalender'])
    expect((items[1] as { eventPayload: { isReminderOn: boolean; subject: string } }).eventPayload.isReminderOn).toBe(true)
    expect((items[1] as { eventPayload: { subject: string } }).eventPayload.subject).toBe('Urlaub')
  })

  it('excludes school holidays, public holidays, bridge days, shared overlays, and notes from RSS sync by default', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-01T12:00:00Z'))
    const fetchSpy = vi.fn(async () => new Response('down', { status: 503 }))
    vi.stubGlobal('fetch', fetchSpy)

    user.getUserByToken.mockResolvedValue({
      id: 'user-99',
      name: 'Anna',
      preferences: {
        country: 'DE',
        subdivision: 'DE-BY',
        feedIncludePublicHolidays: true,
        feedIncludeSchoolHolidays: true,
        feedIncludeBridgeDays: true,
        feedIncludeSharedOverlays: true,
        feedIncludeNotes: true,
        sharedOverlays: [
          {
            id: 'ov-1',
            label: 'Partner',
            color: '#ec4899',
            enabled: true,
            permission: 'view',
            entries: [{ date: '2026-08-12', type: 'vacation', title: 'Partnerurlaub' }],
          },
        ],
      },
      vacations: [
        {
          id: 'v1',
          userId: 'user-99',
          date: new Date('2026-08-10T00:00:00Z'),
          type: 'vacation',
          title: 'Mein Urlaub',
          year: 2026,
          createdAt: new Date('2026-06-01T00:00:00Z'),
          updatedAt: new Date('2026-06-01T00:00:00Z'),
        },
        {
          id: 'n1',
          userId: 'user-99',
          date: new Date('2026-08-11T00:00:00Z'),
          type: 'note',
          title: 'Zahnarzt',
          year: 2026,
          createdAt: new Date('2026-06-01T00:00:00Z'),
          updatedAt: new Date('2026-06-01T00:00:00Z'),
        },
      ],
    })

    const res = await getRss(
      new Request(`http://localhost/api/calendar/${token}/feed.rss`),
      { params: Promise.resolve({ token }) },
    )
    expect(res.status).toBe(200)
    expect(fetchSpy).not.toHaveBeenCalled()
    const xml = await res.text()
    const items = extractDescriptions(xml)
    expect(items).toHaveLength(2) // config + 1 own vacation
    expect((items[1] as { eventPayload: { subject: string; showAs: string } }).eventPayload.subject).toBe('Urlaub: Mein Urlaub')
    expect((items[1] as { eventPayload: { showAs: string } }).eventPayload.showAs).toBe('oof')
    expect(xml).not.toContain('Partner')
    expect(xml).not.toContain('Zahnarzt')
  })

  it('serves JSON sync attachment payload via /api/calendar/[token]/sync.json', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-01T12:00:00Z'))
    user.getUserByToken.mockResolvedValue({
      id: 'user-99',
      name: 'Anna',
      preferences: { feedCategories: ['Holiday'], feedIncludeVacationTitles: false },
      vacations: [
        {
          id: 'v1',
          userId: 'user-99',
          date: new Date('2026-08-10T00:00:00Z'),
          type: 'vacation',
          title: 'Privat',
          year: 2026,
          createdAt: new Date('2026-06-01T00:00:00Z'),
          updatedAt: new Date('2026-06-01T00:00:00Z'),
        },
      ],
    })

    const res = await getSyncJson(
      new Request(`http://localhost/api/calendar/${token}/sync.json`),
      { params: Promise.resolve({ token }) },
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('content-disposition')).toContain('urlaubsplaner-sync.json')
    const parsed = JSON.parse(await res.text())
    expect(Array.isArray(parsed)).toBe(true)
    expect(parsed).toHaveLength(2)
    expect(parsed[0].kind).toBe('config')
    expect(parsed[0].categories).toEqual(['Holiday'])
    expect(parsed[1].kind).toBe('event')
    expect(parsed[1].eventPayload.categories).toEqual(['Holiday'])

    const directJson = JSON.parse(
      createOutlookSyncJson({
        feedName: 'Test',
        syncScope: 'up-main-user-99',
        entries: [],
        calendarOptions: { categories: [] },
      }),
    )
    expect(directJson[0].kind).toBe('config')
  })
})
