import { buildNormalizedCalendarEvents, type CalendarEntry, type CalendarOptions } from './calendar'
import { createZipArchive } from './zip'

export const OUTLOOK_EXT_PROP_ID = 'String {00020329-0000-0000-C000-000000000046} Name UrlaubsplanerSync'

export interface OutlookCategoryColorPreset {
  id: string
  hex: string
  deLabel: string
  enLabel: string
}

export const OUTLOOK_CATEGORY_COLOR_PRESETS: OutlookCategoryColorPreset[] = [
  { id: 'preset0', hex: '#d13438', deLabel: 'Rot', enLabel: 'Red' },
  { id: 'preset1', hex: '#ca5010', deLabel: 'Orange', enLabel: 'Orange' },
  { id: 'preset2', hex: '#a16b00', deLabel: 'Braun', enLabel: 'Brown' },
  { id: 'preset3', hex: '#c7a400', deLabel: 'Gelb', enLabel: 'Yellow' },
  { id: 'preset4', hex: '#498205', deLabel: 'Grün', enLabel: 'Green' },
  { id: 'preset5', hex: '#038387', deLabel: 'Türkis', enLabel: 'Teal' },
  { id: 'preset6', hex: '#4f6bed', deLabel: 'Oliv / Indigo', enLabel: 'Olive / Indigo' },
  { id: 'preset7', hex: '#107c10', deLabel: 'Smaragdgrün', enLabel: 'Emerald' },
  { id: 'preset8', hex: '#0078d4', deLabel: 'Blau', enLabel: 'Blue' },
  { id: 'preset9', hex: '#8764b8', deLabel: 'Lila', enLabel: 'Purple' },
  { id: 'preset10', hex: '#c239b3', deLabel: 'Beere', enLabel: 'Cranberry' },
  { id: 'preset11', hex: '#7a7574', deLabel: 'Stahlgrau', enLabel: 'Steel' },
  { id: 'preset12', hex: '#484644', deLabel: 'Dunkelgrau', enLabel: 'Dark steel' },
  { id: 'preset15', hex: '#a4262c', deLabel: 'Dunkelrot', enLabel: 'Dark red' },
  { id: 'preset19', hex: '#0b6a0b', deLabel: 'Dunkelgrün', enLabel: 'Dark green' },
  { id: 'preset21', hex: '#004e8c', deLabel: 'Dunkelblau', enLabel: 'Dark blue' },
  { id: 'preset23', hex: '#5c2d91', deLabel: 'Dunkellila', enLabel: 'Dark purple' },
]

const VALID_PRESETS = new Set(Array.from({ length: 25 }, (_, i) => `preset${i}`))

export function normalizeOutlookColorPreset(value?: string | null): string {
  if (!value) return 'preset7'
  const lower = value.trim().toLowerCase()
  return VALID_PRESETS.has(lower) ? lower : 'preset7'
}

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

// Pure-JS SHA-256 so this module works identically in Node.js and browser client bundles.
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input)
  const bitLen = bytes.length * 8
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64
  const padded = new Uint8Array(paddedLen)
  padded.set(bytes)
  padded[bytes.length] = 0x80
  const dv = new DataView(padded.buffer)
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false)
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false)

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ])
  const w = new Uint32Array(64)
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n))

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(offset + i * 4, false)
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3)
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10)
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)
      const ch = (e & f) ^ (~e & g)
      const temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)
      const maj = (a & b) ^ (a & c) ^ (b & c)
      const temp2 = (S0 + maj) >>> 0
      hh = g; g = f; f = e; e = (d + temp1) >>> 0
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0
  }

  return Array.from(h, x => x.toString(16).padStart(8, '0')).join('')
}

function addUtcDays(dateKey: string, deltaDays: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + deltaDays)
  return d.toISOString().slice(0, 10)
}

export interface OutlookSyncRssParams {
  feedName: string
  syncScope: string
  entries: CalendarEntry[]
  calendarOptions: CalendarOptions
  ensureCategories?: boolean
  categoryColorPreset?: string | null
  isReminderOn?: boolean
  pastDays?: number | 'all'
  futureDays?: number | 'all'
  now?: Date
}

export interface OutlookSyncConfigItem {
  kind: 'config'
  version: number
  syncScope: string
  syncScopePrefix: string
  ensureCategories: boolean
  categoryColorPreset: string
  categories: string[]
  existingEventsGraphUri: string
}

export interface OutlookSyncEventItem {
  kind: 'event'
  syncKey: string
  fullSyncTag: string
  title: string
  eventPayload: Record<string, unknown>
}

export function createOutlookSyncItems(params: OutlookSyncRssParams): {
  config: OutlookSyncConfigItem
  events: OutlookSyncEventItem[]
} {
  const now = params.now ?? new Date()
  const todayKey = now.toISOString().slice(0, 10)
  const pastLimit = params.pastDays === 'all' ? null : addUtcDays(todayKey, -(params.pastDays ?? 60))
  const futureLimit = params.futureDays === 'all' ? null : addUtcDays(todayKey, params.futureDays ?? 730)

  const normalized = buildNormalizedCalendarEvents(params.entries, params.calendarOptions).filter(ev => {
    if (pastLimit && ev.endDate < pastLimit) return false
    if (futureLimit && ev.startDate > futureLimit) return false
    return true
  })

  const uniqueCategories: string[] = []
  const seenCats = new Set<string>()
  for (const cat of params.calendarOptions.categories ?? []) {
    if (!seenCats.has(cat)) {
      seenCats.add(cat)
      uniqueCategories.push(cat)
    }
  }
  for (const ev of normalized) {
    for (const cat of ev.categories) {
      if (!seenCats.has(cat)) {
        seenCats.add(cat)
        uniqueCategories.push(cat)
      }
    }
  }

  const syncScopePrefix = `${params.syncScope}|`
  const odataFilter = `singleValueExtendedProperties/any(ep: ep/id eq '${OUTLOOK_EXT_PROP_ID}' and startswith(ep/value, '${syncScopePrefix}'))`
  const odataExpand = `singleValueExtendedProperties($filter=id eq '${OUTLOOK_EXT_PROP_ID}')`
  const existingEventsGraphUri =
    `https://graph.microsoft.com/v1.0/me/calendar/events?$top=500&$select=id,subject&$filter=${encodeURIComponent(odataFilter)}&$expand=${encodeURIComponent(odataExpand)}`

  const config: OutlookSyncConfigItem = {
    kind: 'config',
    version: 1,
    syncScope: params.syncScope,
    syncScopePrefix,
    ensureCategories: params.ensureCategories ?? true,
    categoryColorPreset: normalizeOutlookColorPreset(params.categoryColorPreset),
    categories: uniqueCategories,
    existingEventsGraphUri,
  }

  const events: OutlookSyncEventItem[] = []
  for (const ev of normalized) {
    const uidKey = ev.uid.replace(/\|/g, '_')
    const corePayload = {
      subject: ev.summary,
      body: {
        contentType: 'text',
        content: ev.description
          ? `${ev.description}\n\n— Synchronisiert über Urlaubsplaner`
          : 'Synchronisiert über Urlaubsplaner',
      },
      isAllDay: true,
      start: { dateTime: `${ev.startDate}T00:00:00`, timeZone: 'UTC' },
      end: { dateTime: `${ev.endDateExclusive}T00:00:00`, timeZone: 'UTC' },
      showAs: ev.busyStatus ?? (ev.isOwnAbsence ? 'oof' : 'free'),
      sensitivity: ev.sensitivity ?? 'normal',
      isReminderOn: Boolean(params.isReminderOn),
      categories: ev.categories,
    }
    const syncHash = sha256Hex(JSON.stringify(corePayload)).slice(0, 16)
    const syncKey = `${params.syncScope}|${uidKey}`
    const fullSyncTag = `${syncKey}|${syncHash}`
    const eventPayload = {
      ...corePayload,
      singleValueExtendedProperties: [
        {
          id: OUTLOOK_EXT_PROP_ID,
          value: fullSyncTag,
        },
      ],
    }
    events.push({
      kind: 'event',
      syncKey,
      fullSyncTag,
      title: `${ev.startDate}..${ev.endDate}: ${ev.summary}`,
      eventPayload,
    })
  }

  return { config, events }
}

export function createOutlookSyncJson(params: OutlookSyncRssParams): string {
  const { config, events } = createOutlookSyncItems(params)
  const payload = [
    config,
    ...events.map(({ kind, syncKey, fullSyncTag, eventPayload }) => ({
      kind,
      syncKey,
      fullSyncTag,
      eventPayload,
    })),
  ]
  return JSON.stringify(payload, null, 2)
}

export function createOutlookSyncRss(params: OutlookSyncRssParams): string {
  const now = params.now ?? new Date()
  const { config, events } = createOutlookSyncItems(params)

  const pubDate = now.toUTCString()
  const itemsXml: string[] = [
    [
      '    <item>',
      `      <guid isPermaLink="false">${escapeXml(`${params.syncScope}:config`)}</guid>`,
      `      <title>${escapeXml(`Urlaubsplaner Sync Config (${params.feedName})`)}</title>`,
      `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
      `      <description>${escapeXml(JSON.stringify(config))}</description>`,
      '    </item>',
    ].join('\n'),
  ]

  for (const item of events) {
    const { kind, syncKey, fullSyncTag, eventPayload } = item
    itemsXml.push(
      [
        '    <item>',
        `      <guid isPermaLink="false">${escapeXml(fullSyncTag)}</guid>`,
        `      <title>${escapeXml(item.title)}</title>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        `      <description>${escapeXml(JSON.stringify({ kind, syncKey, fullSyncTag, eventPayload }))}</description>`,
        '    </item>',
      ].join('\n'),
    )
  }

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    '  <channel>',
    `    <title>${escapeXml(params.feedName)}</title>`,
    '    <link>https://github.com/urlaubsplaner</link>',
    '    <description>Urlaubsplaner Outlook Sync Feed</description>',
    `    <lastBuildDate>${escapeXml(pubDate)}</lastBuildDate>`,
    ...itemsXml,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
}

export interface PowerAutomatePackageOptions {
  feedRssUrl: string
  flowDisplayName?: string
  intervalHours?: 1 | 3 | 6 | 12 | 24
}

function deterministicUuid(seed: string): string {
  const hex = sha256Hex(seed)
  // Format as UUID v4-shaped hex string
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

function buildVerifyFeedHealthyAction(options?: { deleteTriggerEmail?: boolean }) {
  const innerActions: Record<string, unknown> = {
    Condition_Ensure_Categories: {
      runAfter: {},
      type: 'If',
      expression: {
        and: [
          {
            equals: [
              "@first(body('Filter_Config_Items'))?['ensureCategories']",
              true,
            ],
          },
          {
            greater: [
              "@length(coalesce(first(body('Filter_Config_Items'))?['categories'], json('[]')))",
              0,
            ],
          },
        ],
      },
      actions: {
        Get_Master_Categories: {
          runAfter: {},
          type: 'OpenApiConnection',
          inputs: {
            host: {
              connectionName: 'shared_office365',
              operationId: 'HttpRequest',
              apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
            },
            parameters: {
              Uri: 'https://graph.microsoft.com/v1.0/me/outlook/masterCategories',
              Method: 'GET',
            },
          },
        },
        Select_Master_Category_Names: {
          runAfter: {
            Get_Master_Categories: ['Succeeded'],
          },
          type: 'Select',
          inputs: {
            from: "@coalesce(body('Get_Master_Categories')?['value'], json('[]'))",
            select: "@toLower(coalesce(item()?['displayName'], ''))",
          },
        },
        Apply_to_each_Category: {
          runAfter: {
            Select_Master_Category_Names: ['Succeeded'],
          },
          type: 'Foreach',
          foreach: "@coalesce(first(body('Filter_Config_Items'))?['categories'], json('[]'))",
          actions: {
            Condition_Category_Missing: {
              runAfter: {},
              type: 'If',
              expression: {
                not: {
                  contains: [
                    "@body('Select_Master_Category_Names')",
                    "@toLower(items('Apply_to_each_Category'))",
                  ],
                },
              },
              actions: {
                Create_Master_Category: {
                  runAfter: {},
                  type: 'OpenApiConnection',
                  inputs: {
                    host: {
                      connectionName: 'shared_office365',
                      operationId: 'HttpRequest',
                      apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
                    },
                    parameters: {
                      Uri: 'https://graph.microsoft.com/v1.0/me/outlook/masterCategories',
                      Method: 'POST',
                      ContentType: 'application/json',
                      Body: "@{string(createObject('displayName', items('Apply_to_each_Category'), 'color', coalesce(first(body('Filter_Config_Items'))?['categoryColorPreset'], 'preset7')))}",
                    },
                  },
                },
              },
              else: {
                actions: {},
              },
            },
          },
        },
      },
      else: {
        actions: {},
      },
    },
    Get_Existing_Synced_Events: {
      runAfter: {
        Condition_Ensure_Categories: ['Succeeded'],
      },
      type: 'OpenApiConnection',
      inputs: {
        host: {
          connectionName: 'shared_office365',
          operationId: 'HttpRequest',
          apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
        },
        parameters: {
          Uri: "@first(body('Filter_Config_Items'))?['existingEventsGraphUri']",
          Method: 'GET',
        },
      },
    },
    Select_Existing_Events: {
      runAfter: {
        Get_Existing_Synced_Events: ['Succeeded'],
      },
      type: 'Select',
      inputs: {
        from: "@coalesce(body('Get_Existing_Synced_Events')?['value'], json('[]'))",
        select: {
          eventId: "@item()?['id']",
          fullSyncTag: "@coalesce(first(item()?['singleValueExtendedProperties'])?['value'], '')",
          syncKey: "@if(greater(length(split(coalesce(first(item()?['singleValueExtendedProperties'])?['value'], ''), '|')), 1), concat(split(coalesce(first(item()?['singleValueExtendedProperties'])?['value'], ''), '|')[0], '|', split(coalesce(first(item()?['singleValueExtendedProperties'])?['value'], ''), '|')[1]), '')",
        },
      },
    },
    Apply_to_each_Desired_Event: {
      runAfter: {
        Select_Existing_Events: ['Succeeded'],
      },
      type: 'Foreach',
      foreach: "@body('Filter_Event_Items')",
      actions: {
        Filter_Matching_Existing: {
          runAfter: {},
          type: 'Query',
          inputs: {
            from: "@body('Select_Existing_Events')",
            where: "@equals(item()?['syncKey'], items('Apply_to_each_Desired_Event')?['syncKey'])",
          },
        },
        Condition_Event_Exists: {
          runAfter: {
            Filter_Matching_Existing: ['Succeeded'],
          },
          type: 'If',
          expression: {
            equals: [
              "@length(body('Filter_Matching_Existing'))",
              0,
            ],
          },
          actions: {
            Create_Outlook_Event: {
              runAfter: {},
              type: 'OpenApiConnection',
              inputs: {
                host: {
                  connectionName: 'shared_office365',
                  operationId: 'HttpRequest',
                  apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
                },
                parameters: {
                  Uri: 'https://graph.microsoft.com/v1.0/me/calendar/events',
                  Method: 'POST',
                  ContentType: 'application/json',
                  Body: "@{string(items('Apply_to_each_Desired_Event')?['eventPayload'])}",
                },
              },
            },
          },
          else: {
            actions: {
              Condition_Event_Changed: {
                runAfter: {},
                type: 'If',
                expression: {
                  not: {
                    equals: [
                      "@first(body('Filter_Matching_Existing'))?['fullSyncTag']",
                      "@items('Apply_to_each_Desired_Event')?['fullSyncTag']",
                    ],
                  },
                },
                actions: {
                  Update_Outlook_Event: {
                    runAfter: {},
                    type: 'OpenApiConnection',
                    inputs: {
                      host: {
                        connectionName: 'shared_office365',
                        operationId: 'HttpRequest',
                        apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
                      },
                      parameters: {
                        Uri: "https://graph.microsoft.com/v1.0/me/events/@{uriComponent(first(body('Filter_Matching_Existing'))?['eventId'])}",
                        Method: 'PATCH',
                        ContentType: 'application/json',
                        Body: "@{string(items('Apply_to_each_Desired_Event')?['eventPayload'])}",
                      },
                    },
                  },
                },
                else: {
                  actions: {},
                },
              },
            },
          },
        },
      },
    },
    Apply_to_each_Existing_Event: {
      runAfter: {
        Apply_to_each_Desired_Event: ['Succeeded'],
      },
      type: 'Foreach',
      foreach: "@body('Select_Existing_Events')",
      actions: {
        Filter_Desired_By_Key: {
          runAfter: {},
          type: 'Query',
          inputs: {
            from: "@body('Filter_Event_Items')",
            where: "@equals(item()?['syncKey'], items('Apply_to_each_Existing_Event')?['syncKey'])",
          },
        },
        Condition_Event_Removed: {
          runAfter: {
            Filter_Desired_By_Key: ['Succeeded'],
          },
          type: 'If',
          expression: {
            equals: [
              "@length(body('Filter_Desired_By_Key'))",
              0,
            ],
          },
          actions: {
            Delete_Outlook_Event: {
              runAfter: {},
              type: 'OpenApiConnection',
              inputs: {
                host: {
                  connectionName: 'shared_office365',
                  operationId: 'HttpRequest',
                  apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
                },
                parameters: {
                  Uri: "https://graph.microsoft.com/v1.0/me/events/@{uriComponent(items('Apply_to_each_Existing_Event')?['eventId'])}",
                  Method: 'DELETE',
                },
              },
            },
          },
          else: {
            actions: {},
          },
        },
      },
    },
  }

  if (options?.deleteTriggerEmail) {
    innerActions.Delete_Sync_Email = {
      runAfter: {
        Apply_to_each_Existing_Event: ['Succeeded'],
      },
      type: 'OpenApiConnection',
      inputs: {
        host: {
          connectionName: 'shared_office365',
          operationId: 'DeleteEmail_V2',
          apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
        },
        parameters: {
          messageId: "@triggerOutputs()?['body/id']",
        },
      },
    }
  }

  return {
    runAfter: {
      Filter_Event_Items: ['Succeeded'],
    },
    type: 'If',
    expression: {
      greater: [
        "@length(body('Filter_Config_Items'))",
        0,
      ],
    },
    actions: innerActions,
    else: {
      actions: {},
    },
  }
}

export function buildPowerAutomatePackageZip(options: PowerAutomatePackageOptions): Uint8Array {
  const intervalHours = options.intervalHours ?? 6
  const displayName = (options.flowDisplayName?.trim() || 'Urlaubsplaner → Outlook Kalender Sync').slice(0, 80)
  const feedUrlWithBust = `${options.feedRssUrl}${options.feedRssUrl.includes('?') ? '&' : '?'}_ts=@{utcNow('yyyyMMddHHmm')}`

  const flowGuid = deterministicUuid(`flow:${options.feedRssUrl}`)
  const rssApiResId = deterministicUuid(`rss-api:${options.feedRssUrl}`)
  const rssConnResId = deterministicUuid(`rss-conn:${options.feedRssUrl}`)
  const o365ApiResId = deterministicUuid(`o365-api:${options.feedRssUrl}`)
  const o365ConnResId = deterministicUuid(`o365-conn:${options.feedRssUrl}`)
  const telemetryId = deterministicUuid(`telemetry:${options.feedRssUrl}`)

  const rootManifest = {
    schema: '1.0',
    details: {
      displayName,
      description: 'Synchronisiert geplante Urlaube und Abwesenheiten aus dem Urlaubsplaner automatisch in den primären Outlook-Kalender (inkl. Kategorien und Verfügbarkeitsstatus).',
      createdTime: '2026-12-03T00:00:00.0000000Z',
      packageTelemetryId: telemetryId,
      creator: 'Urlaubsplaner',
      sourceEnvironment: '',
    },
    resources: {
      [flowGuid]: {
        type: 'Microsoft.Flow/flows',
        suggestedCreationType: 'New',
        creationType: 'Existing, New, Update',
        details: { displayName },
        configurableBy: 'User',
        hierarchy: 'Root',
        dependsOn: [rssApiResId, rssConnResId, o365ApiResId, o365ConnResId],
      },
      [rssApiResId]: {
        id: '/providers/Microsoft.PowerApps/apis/shared_rss',
        name: 'shared_rss',
        type: 'Microsoft.PowerApps/apis',
        suggestedCreationType: 'Existing',
        details: { displayName: 'RSS' },
        configurableBy: 'System',
        hierarchy: 'Child',
        dependsOn: [],
      },
      [rssConnResId]: {
        type: 'Microsoft.PowerApps/apis/connections',
        suggestedCreationType: 'Existing',
        creationType: 'Existing',
        details: { displayName: 'RSS' },
        configurableBy: 'User',
        hierarchy: 'Child',
        dependsOn: [rssApiResId],
      },
      [o365ApiResId]: {
        id: '/providers/Microsoft.PowerApps/apis/shared_office365',
        name: 'shared_office365',
        type: 'Microsoft.PowerApps/apis',
        suggestedCreationType: 'Existing',
        details: { displayName: 'Office 365 Outlook' },
        configurableBy: 'System',
        hierarchy: 'Child',
        dependsOn: [],
      },
      [o365ConnResId]: {
        type: 'Microsoft.PowerApps/apis/connections',
        suggestedCreationType: 'Existing',
        creationType: 'Existing',
        details: { displayName: 'Office 365 Outlook' },
        configurableBy: 'User',
        hierarchy: 'Child',
        dependsOn: [o365ApiResId],
      },
    },
  }

  const flowsManifest = {
    packageSchemaVersion: '1.0',
    flowAssets: {
      assetPaths: [flowGuid],
    },
  }

  const apisMap = {
    shared_rss: rssApiResId,
    shared_office365: o365ApiResId,
  }

  const connectionsMap = {
    shared_rss: rssConnResId,
    shared_office365: o365ConnResId,
  }

  const definition = {
    name: flowGuid,
    id: `/providers/Microsoft.Flow/flows/${flowGuid}`,
    type: 'Microsoft.Flow/flows',
    properties: {
      apiId: '/providers/Microsoft.PowerApps/apis/shared_logicflows',
      displayName,
      definition: {
        $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
        contentVersion: '1.0.0.0',
        parameters: {
          $connections: { defaultValue: {}, type: 'Object' },
          $authentication: { defaultValue: {}, type: 'SecureObject' },
        },
        triggers: {
          Recurrence: {
            recurrence: {
              frequency: 'Hour',
              interval: intervalHours,
            },
            type: 'Recurrence',
          },
        },
        actions: {
          List_all_RSS_feed_items: {
            runAfter: {},
            type: 'OpenApiConnection',
            inputs: {
              host: {
                connectionName: 'shared_rss',
                operationId: 'ListFeedItems',
                apiId: '/providers/Microsoft.PowerApps/apis/shared_rss',
              },
              parameters: {
                feedUrl: feedUrlWithBust,
              },
            },
          },
          Parse_Feed_Items: {
            runAfter: {
              List_all_RSS_feed_items: ['Succeeded'],
            },
            type: 'Select',
            inputs: {
              from: "@coalesce(body('List_all_RSS_feed_items'), json('[]'))",
              select: "@json(item()?['summary'])",
            },
          },
          Filter_Config_Items: {
            runAfter: {
              Parse_Feed_Items: ['Succeeded'],
            },
            type: 'Query',
            inputs: {
              from: "@body('Parse_Feed_Items')",
              where: "@equals(item()?['kind'], 'config')",
            },
          },
          Filter_Event_Items: {
            runAfter: {
              Filter_Config_Items: ['Succeeded'],
            },
            type: 'Query',
            inputs: {
              from: "@body('Parse_Feed_Items')",
              where: "@equals(item()?['kind'], 'event')",
            },
          },
          Verify_Feed_Healthy: buildVerifyFeedHealthyAction(),
        },
        outputs: {},
      },
      connectionReferences: {
        shared_rss: {
          connectionName: '',
          source: 'Embedded',
          id: '/providers/Microsoft.PowerApps/apis/shared_rss',
          tier: 'NotSpecified',
        },
        shared_office365: {
          connectionName: '',
          source: 'Embedded',
          id: '/providers/Microsoft.PowerApps/apis/shared_office365',
          tier: 'NotSpecified',
        },
      },
      flowFailureAlertSubscribed: false,
      isManaged: false,
    },
  }

  return createZipArchive([
    { path: 'manifest.json', content: JSON.stringify(rootManifest, null, 2) },
    { path: 'Microsoft.Flow/flows/manifest.json', content: JSON.stringify(flowsManifest, null, 2) },
    { path: `Microsoft.Flow/flows/${flowGuid}/apisMap.json`, content: JSON.stringify(apisMap, null, 2) },
    { path: `Microsoft.Flow/flows/${flowGuid}/connectionsMap.json`, content: JSON.stringify(connectionsMap, null, 2) },
    { path: `Microsoft.Flow/flows/${flowGuid}/definition.json`, content: JSON.stringify(definition, null, 2) },
  ])
}

export interface OutlookEmailPackageOptions {
  flowDisplayName?: string
  subjectFilter?: string
  deleteEmailAfterSync?: boolean
}

/**
 * Builds a 1-connector Power Automate package that uses ONLY Office 365 Outlook (`shared_office365`),
 * so it is never blocked by DLP policies like 'Personal Productivity' that block RSS/HTTP connectors.
 */
export function buildPowerAutomateOutlookEmailPackageZip(options: OutlookEmailPackageOptions = {}): Uint8Array {
  const displayName = (options.flowDisplayName?.trim() || 'Urlaubsplaner → Outlook Kalender Sync (E-Mail)').slice(0, 80)
  const subjectFilter = (options.subjectFilter?.trim() || '[Urlaubsplaner-Sync]').slice(0, 60)
  const deleteEmailAfterSync = options.deleteEmailAfterSync ?? true

  const seed = `outlook-email:${displayName}:${subjectFilter}`
  const flowGuid = deterministicUuid(`flow:${seed}`)
  const o365ApiResId = deterministicUuid(`o365-api:${seed}`)
  const o365ConnResId = deterministicUuid(`o365-conn:${seed}`)
  const telemetryId = deterministicUuid(`telemetry:${seed}`)

  const rootManifest = {
    schema: '1.0',
    details: {
      displayName,
      description: 'Synchronisiert geplante Urlaube aus dem Urlaubsplaner per [Urlaubsplaner-Sync]-E-Mail direkt in deinen primären Outlook-Kalender (nur Office 365 Outlook Connector, DLP-kompatibel).',
      createdTime: '2026-12-03T00:00:00.0000000Z',
      packageTelemetryId: telemetryId,
      creator: 'Urlaubsplaner',
      sourceEnvironment: '',
    },
    resources: {
      [flowGuid]: {
        type: 'Microsoft.Flow/flows',
        suggestedCreationType: 'New',
        creationType: 'Existing, New, Update',
        details: { displayName },
        configurableBy: 'User',
        hierarchy: 'Root',
        dependsOn: [o365ApiResId, o365ConnResId],
      },
      [o365ApiResId]: {
        id: '/providers/Microsoft.PowerApps/apis/shared_office365',
        name: 'shared_office365',
        type: 'Microsoft.PowerApps/apis',
        suggestedCreationType: 'Existing',
        details: { displayName: 'Office 365 Outlook' },
        configurableBy: 'System',
        hierarchy: 'Child',
        dependsOn: [],
      },
      [o365ConnResId]: {
        type: 'Microsoft.PowerApps/apis/connections',
        suggestedCreationType: 'Existing',
        creationType: 'Existing',
        details: { displayName: 'Office 365 Outlook' },
        configurableBy: 'User',
        hierarchy: 'Child',
        dependsOn: [o365ApiResId],
      },
    },
  }

  const flowsManifest = {
    packageSchemaVersion: '1.0',
    flowAssets: {
      assetPaths: [flowGuid],
    },
  }

  const apisMap = {
    shared_office365: o365ApiResId,
  }

  const connectionsMap = {
    shared_office365: o365ConnResId,
  }

  const definition = {
    name: flowGuid,
    id: `/providers/Microsoft.Flow/flows/${flowGuid}`,
    type: 'Microsoft.Flow/flows',
    properties: {
      apiId: '/providers/Microsoft.PowerApps/apis/shared_logicflows',
      displayName,
      definition: {
        $schema: 'https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#',
        contentVersion: '1.0.0.0',
        parameters: {
          $connections: { defaultValue: {}, type: 'Object' },
          $authentication: { defaultValue: {}, type: 'SecureObject' },
        },
        triggers: {
          When_a_new_email_arrives_V3: {
            type: 'OpenApiConnectionNotification',
            splitOn: "@triggerOutputs()?['body/value']",
            inputs: {
              host: {
                connectionName: 'shared_office365',
                operationId: 'OnNewEmailV3',
                apiId: '/providers/Microsoft.PowerApps/apis/shared_office365',
              },
              parameters: {
                folderPath: 'Inbox',
                subjectFilter,
                includeAttachments: true,
                fetchOnlyWithAttachment: true,
                importance: 'Any',
              },
            },
          },
        },
        actions: {
          Filter_Sync_Attachment: {
            runAfter: {},
            type: 'Query',
            inputs: {
              from: "@coalesce(triggerOutputs()?['body/attachments'], json('[]'))",
              where: "@endsWith(toLower(coalesce(item()?['name'], '')), '.json')",
            },
          },
          Condition_Has_Json_Attachment: {
            runAfter: {
              Filter_Sync_Attachment: ['Succeeded'],
            },
            type: 'If',
            expression: {
              greater: [
                "@length(body('Filter_Sync_Attachment'))",
                0,
              ],
            },
            actions: {
              Parse_Sync_Items: {
                runAfter: {},
                type: 'Compose',
                inputs: "@json(base64ToString(first(body('Filter_Sync_Attachment'))?['contentBytes']))",
              },
              Filter_Config_Items: {
                runAfter: {
                  Parse_Sync_Items: ['Succeeded'],
                },
                type: 'Query',
                inputs: {
                  from: "@outputs('Parse_Sync_Items')",
                  where: "@equals(item()?['kind'], 'config')",
                },
              },
              Filter_Event_Items: {
                runAfter: {
                  Filter_Config_Items: ['Succeeded'],
                },
                type: 'Query',
                inputs: {
                  from: "@outputs('Parse_Sync_Items')",
                  where: "@equals(item()?['kind'], 'event')",
                },
              },
              Verify_Feed_Healthy: buildVerifyFeedHealthyAction({ deleteTriggerEmail: deleteEmailAfterSync }),
            },
            else: {
              actions: {},
            },
          },
        },
        outputs: {},
      },
      connectionReferences: {
        shared_office365: {
          connectionName: '',
          source: 'Embedded',
          id: '/providers/Microsoft.PowerApps/apis/shared_office365',
          tier: 'NotSpecified',
        },
      },
      flowFailureAlertSubscribed: false,
      isManaged: false,
    },
  }

  return createZipArchive([
    { path: 'manifest.json', content: JSON.stringify(rootManifest, null, 2) },
    { path: 'Microsoft.Flow/flows/manifest.json', content: JSON.stringify(flowsManifest, null, 2) },
    { path: `Microsoft.Flow/flows/${flowGuid}/apisMap.json`, content: JSON.stringify(apisMap, null, 2) },
    { path: `Microsoft.Flow/flows/${flowGuid}/connectionsMap.json`, content: JSON.stringify(connectionsMap, null, 2) },
    { path: `Microsoft.Flow/flows/${flowGuid}/definition.json`, content: JSON.stringify(definition, null, 2) },
  ])
}
