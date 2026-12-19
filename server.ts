import { photoInput } from './photos'
import { streetView } from './streetView'
import { z } from 'zod'
import { researchTennis, tennisParks, tennisEvidence } from './ingestion/evidence'
import { registerAnalytics } from './analytics/tool'
import type { MemoryConfig } from './memoryAuth'
import { coverageCities, coverageNote, outsideCoverage } from './coverage'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { act, input, currentRevision, attachPhotos, pendingGuestSearch } from './session'
import { galleriesFor, listingPhoto, photoReplyGuidance, type Home, type Match, type Result, type Criteria } from './contract'
const uri = 'ui://home-scout/map-v31.html'
const dashboardUri = 'ui://home-scout/dashboard-v24.html'
const questionUri = 'ui://home-scout/question-v12.html'
const photoUri = 'ui://home-scout/photos-v2.html'
const mimeType = 'text/html;profile=mcp-app'
const domains = ['https://tiles.openfreemap.org']
const resources = [
  ...domains,
  'https://ssl.cdn-redfin.com',
  'https://images.homes.com',
  'https://media.mlslmedia.com',
  'https://zimg.paragon.ice.com',
  'https://cdnparap30.paragonrels.com',
  'https://sfarmedia.rapmls.com',
  'blob:',
]
const guidance =
  'For a new location without an explicit request to keep existing filters, start a fresh search without searchId. For a broad first request (city alone or one general filter), call home_search with type refine and follow its instruction. Never apply remembered filters without the buyer’s agreement. On acceptance, pass only the accepted filters in criteria and skip intro:show. For Start fresh use skip intro:memory. For explicit browse, map or dashboard requests or a detailed search, use home_dashboard immediately. If no area is known, ask for the location in chat. Start with available criteria and disclose a 0.5 mile radius for vague proximity. Do not infer detached from house. Historical sales only. If asked for active listings, explain that limitation and offer recorded sales. Never set asking prices or add a map in chat. ' +
  'Use maxMonthlyHoa for a monthly HOA cap. HOA amounts are historical. Missing fees or billing periods are unknown, never zero. Report only documented coverage. ' +
  'For a positive request for a quiet neighborhood or walkable lifestyle, pass each short phrase separately in criteria.keywords. Preserve existing home types. Do not assume a tradeoff, distance limits, noise or walking access. Distance is measured to mapped primary highways only. It cannot verify noise, lot spacing or privacy. Use home_question for clarification. ' +
  'Pass nearby places as requested in near, proximity or anyProximity, never as property keywords. On a location coverage error, explain the missing data, offer the supported choices and wait for the buyer. Do not report zero matches, drop a requirement, invent coordinates or substitute a place. A park cannot confirm basketball courts. ' +
  'Use homeNumbers to resolve a map or list number to its home ID in the current search. Numbers identify homes in result order, not scores. ' +
  'Use home_search with type compare to get the ordered homes and their photos. Compare homes in chat only. Include an inline listing photo under each address when available. Do not open the dashboard for comparisons. ' +
  'When showing a home photo, embed the selected listingPhoto inline with its source and known listing year. Do not infer the photo year from the sale. ' +
  coverageNote +
  ' Stated filters are requirements. Only explicitly flexible criteria go in preferences. Use near school, elementary school, middle school or high school. Use excludeTypes for no condos, keywords for accepted home types (OR), anyProximity for OR and proximity for AND. Use budget for a flexible ceiling, relativeTo for cheaper or larger than a home and equal weights for explicit sorting directions. Never silently weaken filters.'
const answer =
  'Answer briefly using confirmed historical sales (Jan 2025 to June 2026). Availability unknown. Distances are straight-line. Never infer access, walking routes, school assignment, layout or personal affordability. For budget exploration use areas.middleHalf and sample size. Explain unsupported places or missing evidence. Cite sources. The dashboard owns the only map. Do not render any map in chat or repeat the filter list. Never expose searchId. '
const annotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
  idempotentHint: false,
}
function publicCriteria(criteria?: Criteria) {
  if (!criteria) return
  const { bounds, anchor, ...rest } = criteria
  return {
    ...rest,
    ...(bounds ? { area: 'Selected map area' } : {}),
    ...(anchor ? { anchor: { name: anchor.name } } : {}),
  }
}
function summary({ home, reasons, unknown, conflicts, number }: Match) {
  const { places, image, archivedGallery, lat, lng, ...fields } = home
  return {
    ...fields,
    number,
    reasons,
    unknown,
    conflicts,
    places: places.map((p) => ({ name: p.name, kind: p.kind, source: p.source, tennis: tennisEvidence(p) })),
  }
}

function comparisonReply(searchId: string, result: Result) {
  const { state, compared, comparison, criteria } = result
  const instructions =
    compared.length < 2
      ? 'Ask which homes to compare in chat. Do not open another view.'
      : 'Compare only the supplied homes in order, in chat. Do not open Home Scout or a question card. ' +
        'Directly below the address headers, add an inline photo row with each listingPhoto as [![address](url)](source). ' +
        'Keep every image in its own home’s column. Use “No photo” for missing images. Never infer a listing year from a sale date.'
  return {
    content: [{ type: 'text' as const, text: answer + instructions }],
    structuredContent: {
      searchId,
      revision: state.revision,
      mode: state.mode,
      criteria: publicCriteria(criteria),
      preferences: publicCriteria(state.preferences),
      compared: compared.map((match) => {
        const { home } = match
        const gallery = galleriesFor(home, state)?.find((g) =>
          g.photos.some((photo) => photo.room === 'Exterior'),
        )
        const exterior = gallery?.photos.find((photo) => photo.room === 'Exterior')
        const cover = listingPhoto(home)
        return {
          ...summary(match),
          listingPhoto:
            cover ?? (exterior && { url: exterior.url, source: gallery?.source, year: gallery?.year }),
        }
      }),
      comparison,
    },
  }
}

export function handler(
  homes: Home[],
  html: string,
  panoramaIds: Record<string, string> = {},
  config?: MemoryConfig,
) {
  const memory = config && 'verify' in config ? config : undefined
  const demo = config && 'demoOwner' in config ? config : undefined
  const viewFor = (id: string) => {
    const home = homes.find((item) => item.id === id)
    return home ? streetView(home, panoramaIds[id]) : { error: 'Unknown home' }
  }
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
    if (url.pathname === '/street-view' && request.method === 'POST')
      return Response.json(await viewFor(url.searchParams.get('id') || ''), {
        headers: { 'Cache-Control': 'no-store' },
      })
    if (url.pathname === '/action' && request.method === 'POST') {
      if (!request.headers.get('content-type')?.includes('application/json'))
        return new Response(null, { status: 415 })
      try {
        return Response.json(act(homes, (await request.json()) as Parameters<typeof act>[1]))
      } catch (e) {
        return Response.json({ error: e instanceof Error ? e.message : 'Invalid request' }, { status: 400 })
      }
    }
    if (
      memory &&
      ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'].includes(
        url.pathname,
      )
    )
      return Response.json(memory.metadata)
    if (url.pathname !== '/mcp') return new Response('Not found', { status: 404 })
    let owner: string | undefined
    if (memory && request.headers.has('authorization')) {
      try {
        owner = await memory.verify(request.headers.get('authorization')!)
      } catch {
        return new Response('Sign in again to access Home Scout memory.', {
          status: 401,
          headers: { 'WWW-Authenticate': memory.challenge },
        })
      }
    }
    const ownerFor = (meta?: Record<string, unknown>) => owner ?? demo?.demoOwner(meta)
    const account = (meta?: Record<string, unknown>) => {
      const id = ownerFor(meta)
      return id ? config?.store.forBuyer(id) : undefined
    }
    const server = new McpServer({ name: 'home-scout', version: '1.0.0' })
    const frames = ['https://www.google.com']
    // The chat card and dashboard share the same bundle and search session.
    for (const [name, resourceUri, preferredDisplayMode] of [
      ['home-photos', photoUri, 'inline'],
      ['home-map', uri, 'inline'],
      ['home-question', questionUri, 'inline'],
      ['home-dashboard', dashboardUri, 'fullscreen'],
    ] as const)
      server.registerResource(name, resourceUri, { mimeType }, async () => ({
        contents: [
          {
            uri: resourceUri,
            mimeType,
            text: html,
            _meta: {
              'openai/ui': {
                availableDisplayModes:
                  resourceUri === questionUri || resourceUri === photoUri
                    ? ['inline']
                    : ['inline', 'fullscreen'],
                preferredDisplayMode,
              },
              ui: {
                prefersBorder: true,
                csp: {
                  connectDomains: domains,
                  resourceDomains: resources,
                  frameDomains: resourceUri === questionUri || resourceUri === photoUri ? [] : frames,
                },
              },
              'openai/widgetCSP': {
                connect_domains: domains,
                resource_domains: resources,
                frame_domains: resourceUri === questionUri || resourceUri === photoUri ? [] : frames,
              },
              'openai/widgetDescription':
                resourceUri === photoUri
                  ? 'Verified listing photo links with room labels and gallery year. Keep original links in the reply.'
                  : resourceUri === questionUri
                    ? 'One optional question with quick answers, custom input and dismissal. Do not repeat it in prose.'
                    : 'Home Scout displays the map, search filters, property tabs and saved homes. Comparisons stay in chat. Do not add a map.',
            },
          },
        ],
      }))
    function respond(
      command: z.infer<typeof input>,
      view?: 'dashboard' | 'question',
      meta?: Record<string, unknown>,
    ) {
      try {
        const packet = act(
          homes,
          command,
          view ??
            (!command.searchId && command.type === 'refine' && !command.resumeSaved ? 'start' : undefined),
          account(meta),
          () => memory?.returningGuest(meta) ?? false,
        )
        if (command.type === 'compare') return comparisonReply(packet.searchId, packet.result)
        const { state, matches, saved, comparison, criteria, alternatives } = packet.result
        const { selected, open, compared, question } = packet.result
        const starting = question?.key.startsWith('intro:')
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
          selected: selected && summary(selected),
          photoSources: selected && galleriesFor(selected.home, state),
          listingPhoto: selected && listingPhoto(selected.home),
          activeTab: state.activeTab,
          open: open.map(summary),
          scope: state.scope,
          compared: compared.map(summary),
          question,
          homeNumbers: Object.fromEntries(
            [...matches, ...(packet.result.mapExtras ?? [])].map((m) => [m.number, m.home.id]),
          ),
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
            hoaAtSale: home.features && (home.features.monthly != null || home.features.hoaQuote)
              ? {
                  monthly: home.features.monthly,
                  quote: home.features.hoaQuote,
                  includes: home.features.hoaIncludes,
                  source: home.features.listing,
                  periodSource: home.features.hoaPeriodSource,
                  coverageSource: home.features.hoaIncludesSource,
                }
              : undefined,
            reasons,
            unknown,
            source: home.source,
          })),
          saved: saved.map(summary),
          comparison,
          alternatives,
        }
        const next =
          outsideCoverage(criteria).length && !packet.result.total
            ? 'Explain coverage and ask which supported city to explore. Do not open another view or suggest remembered filters.'
            : view === 'question'
              ? 'The card has the next choices. Do not repeat the question or call another tool.'
              : starting
                ? 'Call home_question with this searchId now. Wait for the answer in chat before opening the dashboard. Do not list homes or repeat the question.'
                : packet.openDashboard || (!view && !command.searchId)
                  ? 'Now call home_dashboard once with this searchId to display results.'
                  : question
                    ? 'Call home_question once with this searchId to offer the next useful choice. Do not repeat it in prose.'
                    : 'When useful, offer a concrete tradeoff from alternatives or a next step.'
        const clarification = question?.key.startsWith('lifestyle:')
          ? 'The lifestyle request is unconfirmed. Do not claim these homes are quiet or walkable. '
          : ''
        return {
          content: [{ type: 'text' as const, text: answer + clarification + next }],
          structuredContent:
            view === 'question' || starting
              ? {
                  searchId: packet.searchId,
                  revision: state.revision,
                  criteria: publicCriteria(criteria),
                  confirmed: packet.result.confirmed,
                  question,
                }
              : structuredContent,
          _meta: { packet, ...(view && { [view]: true }) },
        }
      } catch (e) {
        return {
          isError: true,
          content: [{ type: 'text' as const, text: e instanceof Error ? e.message : 'Invalid request' }],
        }
      }
    }
    server.registerTool(
      'home_dashboard',
      {
        title: 'Open Home Scout',
        description:
          'Open one dashboard for explicit browsing or a detailed request. For a broad initial search use home_search first. To explicitly reopen the same dashboard, pass searchId alone. For subsequent edits use home_search without reopening. ' +
          guidance,
        inputSchema: input.pick({ searchId: true, criteria: true, preferences: true }),
        annotations,
        _meta: {
          ...memory?.optional,
          ui: { resourceUri: dashboardUri },
          'openai/ui': { entrypoints: [{ type: 'thread' }] },
          'openai/outputTemplate': dashboardUri,
          'openai/widgetAccessible': true,
        },
      },
      async ({ searchId, criteria, preferences }, extra) => {
        if (searchId && (criteria || preferences))
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: 'Reopen with searchId alone. Change criteria using home_search with the latest revision.',
              },
            ],
          }
        return respond(
          searchId ? { type: 'sync', searchId } : { type: 'refine', criteria, preferences },
          'dashboard',
          extra._meta,
        )
      },
    )
    server.registerTool(
      'home_search',
      {
        title: 'Update Home Scout',
        description:
          'Start broad searches here with type refine. For follow-ups use latest searchId and revision from the widget. Use sync to refresh. Apply changes including what-ifs immediately with refine and only changed fields. Offer back to undo or recall with historyRevision. Preserve answered choices and respect dismissals. Use selected for “this home”, compared for comparison order, saved for shortlist order or top for page order. Use open with id for a property tab, comps for comparable sales, criteria.similarTo for similar homes. For compare set scope open or saved only if explicitly requested, choose with ids for specific homes, otherwise omit scope so the buyer chooses. Use analyze_homes for custom rankings and groupings. ' +
          guidance,
        inputSchema: input.extend({ type: input.shape.type.exclude(['explore']) }),
        annotations,
        _meta: { ...memory?.optional, ui: { visibility: ['model', 'app'] }, 'openai/widgetAccessible': true },
      },
      async (command, extra) => respond(command, undefined, extra._meta),
    )
    server.registerTool(
      'home_question',
      {
        title: 'Refine your search',
        description:
          'Before opening the dashboard when home_search directs you, or after answering the buyer, show one compact choice card for the current search when a question is available, or when the buyer asks for next steps. Do not repeat the question in prose. Does not open a dashboard or change filters.',
        inputSchema: z.object({ searchId: z.string().uuid() }).strict(),
        annotations: { ...annotations, readOnlyHint: true, idempotentHint: true },
        _meta: {
          ...memory?.optional,
          ui: { resourceUri: questionUri },
          'openai/outputTemplate': questionUri,
          'openai/widgetAccessible': true,
        },
      },
      async ({ searchId }, extra) => respond({ type: 'sync', searchId }, 'question', extra._meta),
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
        _meta: { ...memory?.optional, ui: { visibility: ['app'] } },
      },
      async ({ searchId }, extra) => ({
        content: [],
        structuredContent: { revision: currentRevision(searchId, ownerFor(extra._meta)) ?? null },
      }),
    )
    server.registerTool(
      'record_home_photos',
      {
        title: 'Keep photo links with a home',
        description:
          'After a buyer requests photo search, use native web and image search. Open the exact listing and verify photos, street, unit, city and ZIP. For each match on Redfin, Zillow, Compass, Homes.com or Coldwell Banker Homes call this with its source URL and the original home ID. Never guess URLs or use neighboring homes. Does not add a home to Saved. ' +
          photoReplyGuidance,
        inputSchema: photoInput,
        _meta: { ...memory?.optional, ui: { resourceUri: photoUri }, 'openai/outputTemplate': photoUri },
        annotations,
      },
      async (request, extra) => {
        try {
          const result = attachPhotos(homes, request, ownerFor(extra._meta))
          return {
            content: [
              { type: 'text', text: 'Keep the original photo links and dated gallery link in your reply.' },
            ],
            structuredContent: result,
            _meta: { photoCard: { address: result.address, gallery: result.gallery } },
          }
        } catch (error) {
          return {
            isError: true,
            content: [
              { type: 'text', text: error instanceof Error ? error.message : 'Invalid photo source.' },
            ],
          }
        }
      },
    )
    server.registerTool(
      'home_street_view',
      {
        title: 'Find a nearby outdoor panorama',
        inputSchema: z.object({ id: z.string() }).strict(),
        annotations: { ...annotations, readOnlyHint: true, openWorldHint: true, idempotentHint: true },
        _meta: { ...memory?.optional, ui: { visibility: ['app'] } },
      },
      async ({ id }) => ({ content: [], _meta: { view: await viewFor(id) } }),
    )
    registerAnalytics(server, homes, account, memory?.optional)
    if (config) {
      const unavailable = {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: memory
              ? 'Connect your Home Scout account to remember saved homes and confirmed filters by city.'
              : 'No ChatGPT subject was supplied. This search stays in the current chat.',
          },
        ],
        _meta: memory ? { 'mcp/www_authenticate': [memory.challenge] } : undefined,
      }
      server.registerTool(
        'home_memory',
        {
          title: 'Review Home Scout memory',
          description: demo
            ? 'Only on explicit request to review remembered filters and saved homes across chats for this demo.'
            : 'Only on explicit request. When the buyer asks to connect to check saved filters for this search, pass the current guest searchId as continueSearchId. Follow the new search instructions and discard the old ID. Omit continueSearchId only to review all saved homes and remembered filters. Never require sign-in for browsing.',
          inputSchema: demo
            ? z.object({}).strict()
            : z.object({ continueSearchId: z.string().uuid().optional() }).strict(),
          annotations,
          _meta: memory?.required,
        },
        async (args, extra) => {
          const buyer = account(extra._meta)
          if (!buyer) return unavailable
          const continueSearchId = 'continueSearchId' in args ? args.continueSearchId : undefined
          if (memory && typeof continueSearchId === 'string') {
            const fresh = pendingGuestSearch(continueSearchId)
            if (!fresh)
              return {
                isError: true,
                content: [
                  {
                    type: 'text' as const,
                    text: 'This prompt is no longer available. Start a new search with the current criteria.',
                  },
                ],
              }
            return respond({ type: 'refine', ...fresh })
          }
          const saved = homes
            .filter((h) => buyer.saved.includes(h.id))
            .map(({ id, address, city }) => ({ id, address, city }))
          return {
            content: [
              {
                type: 'text' as const,
                text: 'These saved homes and confirmed filters are available across chats. Ask before applying filters.',
              },
            ],
            structuredContent: { areas: buyer.areas, saved },
          }
        },
      )
      server.registerTool(
        'forget_area',
        {
          title: 'Forget remembered filters for one city',
          description:
            'Only when the buyer explicitly asks to forget their remembered filters in a named city. Keeps saved homes and current searches.',
          inputSchema: z.object({ city: z.enum(coverageCities) }).strict(),
          annotations: { ...annotations, destructiveHint: true, idempotentHint: true },
          _meta: memory?.required,
        },
        async ({ city }, extra) => {
          const buyer = account(extra._meta)
          if (!buyer) return unavailable
          buyer.commit({ areas: buyer.areas.filter((item) => item.city !== city) })
          return {
            content: [
              {
                type: 'text' as const,
                text: 'Forgot saved filters for ' + city + '. Saved homes and open searches are unchanged.',
              },
            ],
          }
        },
      )
    }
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
