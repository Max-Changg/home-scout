import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { act, input } from './session'
import type { Home, Match, Criteria } from './contract'
const uri = 'ui://home-scout/map-v2.html'
const mimeType = 'text/html;profile=mcp-app'
const domains = ['https://tiles.openfreemap.org']
const guidance =
  'Home Scout already displays all results on one interactive map with prices, cards and filters. Do not create another map or repeat the filters and list. Give one useful comparison or tradeoff grounded in the buyer’s priorities.'
function publicCriteria(criteria?: Criteria) {
  if (!criteria?.anchor) return criteria
  return { ...criteria, anchor: { name: criteria.anchor.name } }
}
function summary({ home, reasons, unknown, conflicts }: Match) {
  const { places, image, lat, lng, ...fields } = home
  return {
    ...fields,
    reasons,
    unknown,
    conflicts,
    places: places.map((p) => ({ name: p.name, kind: p.kind, source: p.source })),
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
    server.registerResource('home-map', uri, { mimeType }, async () => ({
      contents: [
        {
          uri,
          mimeType,
          text: html,
          _meta: {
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
          ' Search and manage a private shortlist of historical South Bay home sales. Never claim availability, market value or unrestricted comps. Always pass the latest searchId and revision on follow-ups. Use refine to change criteria, explore for a what-if and back to cancel it. Use results to resync. Compare saved IDs with compare. Resolve references from the most recent widget selection. If uncertain ask. Do not expose searchId in prose. Explain missing evidence and cite source links.',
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
            inferred: state.inferred,
            temporary: publicCriteria(state.temporary),
            selected: selected && summary(selected),
            total: matches.length,
            confirmed: matches.filter((m) => !m.unknown.length).length,
            top: matches.map(({ home, reasons, unknown }) => ({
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
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    return transport.handleRequest(request)
  }
}
