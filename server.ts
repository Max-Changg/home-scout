import { z } from 'zod'
import { researchTennis, tennisParks, tennisEvidence } from './ingestion/evidence'
import { registerAnalytics } from './analytics/tool'
import { coverageNote } from './coverage'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { act, input, currentRevision } from './session'
import type { Home, Match, Criteria } from './contract'
const uri = 'ui://home-scout/map-v8.html'
const dashboardUri = 'ui://home-scout/dashboard-v1.html'
const mimeType = 'text/html;profile=mcp-app'
const domains = ['https://tiles.openfreemap.org']
const guidance =
  'Home Scout already displays all results on one interactive map with prices, cards and filters. Do not create another map or repeat the filters and list. Use confirmed city medians to compare areas and offer one precise tradeoff from alternatives when useful. Gain counts are additional confirmed matches. Use the selected checklist for open questions. Ask before applying a suggested preference.' +
  ' ' +
  coverageNote +
  ' Treat stated filters as requirements by default, including “being near a school is important”. Show plain filters without a priority label. Only explicitly flexible criteria belong in preferences. When a buyer wants more matches, suggest a concrete new limit from alternatives and give the exact gain. Never silently drop a filter or ask for priority levels. On acceptance, use refine with just the changed criteria to update their search. Reserve explore for temporary what-ifs. Use analyze_homes for custom groupings and rankings.' +
  ' For school searches use near school, elementary school, middle school or high school. If near is vague use a disclosed 0.5 mile starting radius. Do not infer detached from house alone. The widget asks optional home type and school level questions with preset and custom answers. Do not repeat them in chat. For budget exploration, answer immediately from areas.middleHalf (25th to 75th percentile of matching historical sales) and count. Never infer personal affordability, school assignment or walking routes. Sales span Jan 2025 to June 2026.' +
  ' For unsupported places, explain the coverage limit. Never silently substitute another location.'
function publicCriteria(criteria?: Criteria) {
  if (!criteria) return
  const { bounds, anchor, ...rest } = criteria
  return {
    ...rest,
    ...(bounds ? { area: 'Selected map area' } : {}),
    ...(anchor ? { anchor: { name: anchor.name } } : {}),
  }
}
function summary({ home, reasons, unknown, conflicts }: Match) {
  const { places, image, lat, lng, ...fields } = home
  return {
    ...fields,
    reasons,
    unknown,
    conflicts,
    places: places.map((p) => ({ name: p.name, kind: p.kind, source: p.source, tennis: tennisEvidence(p) })),
  }
}
export function handler(homes: Home[], html: string) {
  return async (request: Request) => {
    const url = new URL(request.url)
    if (url.pathname === '/')
      return new Response(html, { headers: { 'Content-Type': 'text/html;charset=UTF-8' } })
    if (url.pathname === '/health') return Response.json({ homes: homes.length })
    if (
      request.method === 'POST' &&
      request.headers.has('origin') &&
      request.headers.get('origin') !== url.origin &&
      !['https://chatgpt.com', 'https://chat.openai.com'].includes(request.headers.get('origin')!)
    )
      return new Response('Invalid origin', { status: 403 })
    if (url.pathname === '/action' && request.method === 'POST') {
      if (!request.headers.get('content-type')?.includes('application/json'))
        return new Response(null, { status: 415 })
      try {
        return Response.json(act(homes, (await request.json()) as Parameters<typeof act>[1]))
      } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : 'Invalid request' }, { status: 400 })
      }
    }
    if (url.pathname !== '/mcp') return new Response('Not found', { status: 404 })
    const server = new McpServer({ name: 'home-scout', version: '1.0.0' })
    // The same React bundle opens at two sizes. Chat search stays compact.
    for (const [name, resourceUri, preferredDisplayMode] of [
      ['home-map', uri, 'inline'],
      ['home-dashboard', dashboardUri, 'fullscreen'],
    ] as const)
      server.registerResource(name, resourceUri, { mimeType }, async () => ({
        contents: [
          {
            uri: resourceUri,
            mimeType,
            text: html,
            _meta: {
              'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode },
              ui: {
                prefersBorder: true,
                csp: { connectDomains: domains, resourceDomains: [...domains, 'blob:'] },
              },
              'openai/widgetCSP': { connect_domains: domains, resource_domains: [...domains, 'blob:'] },
              'openai/widgetDescription': guidance,
            },
          },
        ],
      }))
    server.registerTool(
      'home_search',
      {
        title: 'Explore South Bay homes',
        inputSchema: input,
        description:
          guidance +
          ' Use excludeTypes for “no condos”. Use anyProximity for OR and proximity for AND. For a flexible price use budget instead of maxPrice. Example: minBeds 3 with budget {target:2000000,ceiling:2300000,minBeds:4} allows only 4+ bedrooms above $2M. For cheaper or larger than a home use relativeTo with its id, minSavings or minExtraSqft (1 for strictly cheaper or larger). For an explicit sorting request use equal weights for the requested directions. Never infer a hard exclusion.' +
          ' Search and manage a private shortlist of historical South Bay home sales. Never claim availability, market value or unrestricted comps. Always pass the latest searchId and revision on follow-ups. Show the initial interactive results even for broad requests. The widget asks contextual optional questions. Preserve answered choices. Respect skipped questions. In saved or compare mode resolve ordinal references from saved in order. Otherwise use top on this page. Total includes uncertain results. Use confirmed for verified matches. Use proximity for multiple places, one object per near and maxMiles pair. Explicitly mention unverified access or unsupported travel and layout facts. Use criteria.similarTo with the selected home ID for similar sales. Use refine to change criteria, explore for a what-if and back to cancel it. Use sync to refresh without editing. Use recall with historyRevision from history to restore filters. recentHomes is newest first, distinct. Resolve previous against selected and compare using the included facts. Compare saved IDs with compare. Resolve references from the most recent widget selection. If uncertain ask. Do not expose searchId in prose. Explain missing evidence and cite source links.',
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          openWorldHint: false,
          idempotentHint: false,
        },
        _meta: { ui: { resourceUri: uri }, 'openai/outputTemplate': uri, 'openai/widgetAccessible': true },
      },
      async (command) => {
        try {
          const packet = act(homes, command)
          const { state, matches, saved, comparison, criteria, alternatives } = packet.result
          const selected = [...matches, ...saved].find((m) => m.home.id === state.selected)
          const structuredContent = {
            searchId: packet.searchId,
            revision: state.revision,
            criteria: publicCriteria(criteria),
            preferences: publicCriteria(state.preferences),
            mode: state.mode,
            skipped: state.skipped,
            recentlyViewed: state.viewed.slice(-12),
            recentHomes: state.viewed
              .slice(-3)
              .reverse()
              .flatMap((id) => {
                const home = homes.find((h) => h.id === id)
                if (!home) return []
                const { address, city, price, date, beds, baths, sqft, source } = home
                return [{ id, address, city, price, date, beds, baths, sqft, source }]
              }),
            history: state.history?.map((h) => ({
              revision: h.revision,
              criteria: publicCriteria(h.base),
              preferences: publicCriteria(h.preferences),
            })),
            inferred: state.inferred,
            temporary: publicCriteria(state.temporary),
            selected: selected && summary(selected),
            total: packet.result.total,
            offset: packet.result.offset,
            recommendations: packet.result.recommendations,
            areas: packet.result.areas,
            checklist: packet.result.checklist,
            suggestions: packet.result.suggestions?.map((s) => s.label),
            comps: packet.result.comps?.map(({ home, miles, difference }) => ({
              address: home.address,
              city: home.city,
              date: home.date,
              price: home.price,
              source: home.source,
              miles,
              difference,
            })),
            confirmed: packet.result.confirmed,
            top: matches.slice(0, 12).map(({ home, reasons, unknown }) => ({
              id: home.id,
              address: home.address,
              city: home.city,
              price: home.price,
              date: home.date,
              beds: home.beds,
              baths: home.baths,
              sqft: home.sqft,
              freewayMiles: home.freewayMiles,
              reasons,
              unknown,
              source: home.source,
            })),
            saved: saved.map(summary),
            comparison,
            alternatives,
          }
          return {
            content: [
              {
                type: 'text' as const,
                text:
                  guidance +
                  ' Historical South Bay sales. Current availability unknown. Distances are straight-line.',
              },
            ],
            structuredContent,
            _meta: { packet },
          }
        } catch (e) {
          return {
            isError: true,
            content: [{ type: 'text' as const, text: e instanceof Error ? e.message : 'Invalid request' }],
          }
        }
      },
    )
    server.registerTool(
      'home_dashboard',
      {
        title: 'Home Scout',
        description:
          'Use when a buyer asks to open the Home Scout dashboard, profile or workspace. For a new query with criteria call home_search first. Pass the current searchId to keep filters and saves. Omit only for a new search. Continue updates through home_search with the same searchId and latest revision.',
        inputSchema: z.object({ searchId: z.string().uuid().optional() }).strict(),
        annotations: {
          readOnlyHint: false,
          destructiveHint: false,
          openWorldHint: false,
          idempotentHint: false,
        },
        _meta: {
          ui: { resourceUri: dashboardUri },
          'openai/ui': { entrypoints: [{ type: 'thread' }] },
          'openai/outputTemplate': dashboardUri,
          'openai/widgetAccessible': true,
        },
      },
      async ({ searchId }) => {
        try {
          const packet = act(homes, searchId ? { searchId, type: 'sync' } : { type: 'results' })
          const { state, confirmed, criteria } = packet.result
          return {
            content: [{ type: 'text', text: 'Dashboard open. Keep this searchId for home_search updates.' }],
            structuredContent: {
              searchId: packet.searchId,
              revision: state.revision,
              criteria: publicCriteria(criteria),
              confirmed,
              saved: state.saved,
              mode: state.mode,
            },
            _meta: { packet, dashboard: true },
          }
        } catch (e) {
          return {
            isError: true,
            content: [{ type: 'text', text: e instanceof Error ? e.message : 'Could not open dashboard.' }],
          }
        }
      },
    )
    server.registerTool(
      'dashboard_status',
      {
        title: 'Check for search changes',
        inputSchema: z.object({ searchId: z.string().uuid() }).strict(),
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: false,
          idempotentHint: true,
        },
        _meta: { ui: { visibility: ['app'] } },
      },
      async ({ searchId }) => ({
        content: [],
        structuredContent: { revision: currentRevision(searchId) ?? null },
      }),
    )
    registerAnalytics(server, homes)
    server.registerTool(
      'research_tennis',
      {
        title: 'Check Palo Alto municipal tennis facilities',
        description:
          'Compare park features and city tennis policy for named municipal parks. Use for ' +
          tennisParks.join(', ') +
          '. Checks dated city evidence and refreshes stale records. Never infer live availability or access to other courts.',
        inputSchema: z.object({ parks: z.array(z.enum(tennisParks)).min(1).max(4) }).strict(),
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          openWorldHint: true,
          idempotentHint: true,
        },
      },
      async ({ parks }) => {
        const facilities = await Promise.all(
          [...new Set(parks)].map(async (park) => ({
            park,
            ...(await researchTennis(park)),
          })),
        )
        return {
          structuredContent: { facilities },
          content: [
            {
              type: 'text' as const,
              text: 'Cite official sources and dates. Stale facts are last known only. Park amenities do not establish court accessibility. Live availability is unknown.',
            },
          ],
        }
      },
    )
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    return transport.handleRequest(request)
  }
}
