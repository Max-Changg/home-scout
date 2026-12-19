import { expect, it, vi } from 'vitest'
import { handler } from '../server'
const run = handler(
  Array.from({ length: 8 }, (_, i) => ({
    id: i === 0 ? 'test' : String(i),
    address: '123 Test',
    image: i ? 'https://example.org/' + i + '.jpg' : undefined,
    imageSource: i ? 'https://example.org/listing/' + i : undefined,
    city: 'Sunnyvale',
    state: 'CA',
    lat: 37,
    lng: -122,
    price: 1050000,
    priceType: 'sold',
    date: '2025-01-01',
    beds: 2,
    baths: 1,
    sqft: 1000,
    source: 'https://example.org',
    places: [],
  })),
  '<html>test</html>',
)
async function rpc(method: string, params: object = {}) {
  const response = await run(
    new Request('https://example.org/mcp', {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method, id: 1, params }),
    }),
  )
  expect(response.status).toBe(200)
  return (await response.json()).result
}
it('publishes an MCP app and provides selected home context after a click', async () => {
  const { tools } = await rpc('tools/list')
  const uri = tools.find((t: { name: string }) => t.name === 'home_dashboard')._meta.ui.resourceUri
  const { contents } = await rpc('resources/read', { uri })
  expect(contents[0].mimeType).toContain('mcp-app')
  const call = (args: object) => rpc('tools/call', { name: 'home_search', arguments: args })
  const first = await call({ type: 'refine', criteria: { maxPrice: 2000000 } })
  const { searchId, revision } = first.structuredContent
  const result = await call({ type: 'select', searchId, revision, id: 'test' })
  expect(result.structuredContent.selected.id).toBe('test')
  expect(result._meta.packet.result.state.selected).toBe('test')
  expect((await call({ type: 'select', id: 'invalid' })).isError).toBe(true)
})

it('requests inline photos plus original links and explains the fallback', async () => {
  const { tools } = await rpc('tools/list')
  const tool = tools.find((t: { name: string }) => t.name === 'record_home_photos')
  expect(tool.description).toMatch(/embed.*verified.*inline in chat/i)
  expect(tool.description).toMatch(/always.*original photo link/i)
  expect(tool.description).toMatch(/gallery link/i)
  expect(tool.description).toMatch(/if embedding is unavailable/i)
  const { contents } = await rpc('resources/read', { uri: tool._meta.ui.resourceUri })
  expect(contents[0]._meta.ui.csp.resourceDomains).toEqual(
    expect.arrayContaining(['https://ssl.cdn-redfin.com', 'https://images.homes.com']),
  )
})

it('keeps home and anchor coordinates in the widget and directs chat to open one dashboard', async () => {
  const response = await rpc('tools/call', {
    name: 'home_search',
    arguments: { type: 'refine', criteria: { anchor: { name: 'Work', lat: 37, lng: -122 } } },
  })
  expect(response.structuredContent.top).toHaveLength(8)
  expect(JSON.stringify(response.structuredContent)).not.toMatch(/"(lat|lng)":/)
  expect(response._meta.packet.result.matches[0].home.lat).toBe(37)
  expect(response.content[0].text).toMatch(/home_dashboard/i)
})

it('analyzes the whole confirmed search without changing the shortlist or accepting arbitrary SQL', async () => {
  const call = (name: string, args: object) => rpc('tools/call', { name, arguments: args })
  const { searchId, revision } = (
    await call('home_search', {
      type: 'refine',
      criteria: { minBeds: 2 },
      resumeSaved: ['test'],
    })
  ).structuredContent
  const plan = { operation: 'median', metric: 'pricePerSqft', groupBy: 'city' }
  const args = { searchId, revision, plan }
  const saved = await call('analyze_homes', { ...args, scope: 'saved', plan: { operation: 'count' } })
  expect(saved.structuredContent.rows).toEqual([{ group: null, value: 1 }])
  const report = await call('analyze_homes', args)
  expect(report.structuredContent?.rows).toEqual([{ group: 'Sunnyvale', value: 1050 }])
  for (const invalid of [
    { revision: revision + 1 },
    { sql: 'SELECT 1' },
    { plan: { operation: 'rank' } },
    { criteria: { minBeds: 3 } },
    { plan: { ...plan, metric: 'price DESC' } },
  ]) {
    expect((await call('analyze_homes', { ...args, ...invalid })).isError).toBe(true)
  }
  const synced = (await call('home_search', { type: 'sync', searchId, revision })).structuredContent
  expect(synced.revision).toBe(revision)
  expect(synced.saved.map((s: { id: string }) => s.id)).toEqual(['test'])
})

it('compares known parks in one call and rejects unknown locations', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-19'))
  try {
    const lookup = (parks: string[]) => rpc('tools/call', { name: 'research_tennis', arguments: { parks } })
    const result = await lookup(['Rinconada Park', 'Peers Park', 'Peers Park'])
    expect(result.structuredContent.facilities).toHaveLength(2)
    expect(result.structuredContent.facilities[0].evidence.availability).toBe('unknown')
    expect((await lookup(['Unknown court'])).isError).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('separates unknown constraints from missing measurements and non-sale records', async () => {
  const evaluate = handler(
    Array.from({ length: 16 }, (_, i) => ({
      id: String(i),
      address: 'Test St',
      city: 'Sunnyvale',
      state: 'CA',
      lat: 37,
      lng: -122,
      date: '2026-01-03',
      beds: i === 0 ? null : 2,
      baths: 1,
      priceType: i === 1 ? 'asking' : 'sold',
      price: 10000,
      sqft: i === 2 ? null : 100,
      source: 'https://example.org',
      places: [],
    })),
    '',
  )
  const response = await evaluate(
    new Request('https://example.org/mcp', {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'analyze_homes',
          arguments: {
            criteria: { minBeds: 2 },
            plan: { operation: 'mean', metric: 'pricePerSqft' },
          },
        },
      }),
    }),
  )
  expect((await response.json()).result.structuredContent).toMatchObject({
    confirmedSales: 14,
    excludedUnverifiedOrConflicting: 2,
    measured: 13,
    missingMeasurements: 1,
    rows: [{ group: null, value: 100 }],
  })
})

it('opens an isolated thread dashboard or follows a specific search and its revision', async () => {
  const { tools } = await rpc('tools/list')
  const meta = (name: string) => tools.find((t: { name: string }) => t.name === name)._meta
  expect(meta('home_dashboard')['openai/ui'].entrypoints).toEqual([{ type: 'thread' }])
  expect(meta('home_street_view').ui.visibility).toEqual(['app'])
  expect(meta('dashboard_status').ui.visibility).toEqual(['app'])
  for (const [name, mode] of [
    ['record_home_photos', 'inline'],
    ['home_question', 'inline'],
    ['home_dashboard', 'fullscreen'],
  ]) {
    const { contents } = await rpc('resources/read', { uri: meta(name).ui.resourceUri })
    expect(contents[0]._meta['openai/ui'].preferredDisplayMode).toBe(mode)
  }
  const call = (name: string, args: object) => rpc('tools/call', { name, arguments: args })
  expect(meta('home_search').ui.resourceUri).toBeUndefined()
  expect(meta('home_search')['openai/outputTemplate']).toBeUndefined()
  expect(
    tools.find((t: { name: string }) => t.name === 'home_search').inputSchema.properties.type.enum,
  ).not.toContain('explore')
  const first = await call('home_dashboard', { criteria: { minBeds: 2 } })
  expect(first.structuredContent.confirmed).toBe(8)
  expect(first.structuredContent.criteria.minBeds).toBe(2)
  const { searchId, revision } = first.structuredContent
  expect(first._meta.dashboard).toBe(true)
  const card = await call('home_question', { searchId })
  expect(card._meta.question).toBe(true)
  expect(card._meta.packet.result.state.revision).toBe(revision)
  expect((await call('home_question', { searchId: crypto.randomUUID() })).isError).toBe(true)
  expect((await call('home_dashboard', { searchId, criteria: { minBeds: 4 } })).isError).toBe(true)
  const other = await call('home_dashboard', {})
  expect(other.structuredContent.searchId).not.toBe(searchId)
  await call('home_search', { searchId, revision, type: 'save', id: 'test' })
  expect((await call('dashboard_status', { searchId })).structuredContent.revision).toBe(revision + 1)
  expect((await call('home_dashboard', { searchId }))._meta.packet.result.state.saved).toEqual(['test'])
  expect(
    (await call('home_dashboard', { searchId: other.structuredContent.searchId }))._meta.packet.result.state
      .saved,
  ).toEqual([])
  expect(
    (await call('dashboard_status', { searchId: crypto.randomUUID() })).structuredContent.revision,
  ).toBeNull()
})

it('explains unsupported asking prices without erasing the current sales search', async () => {
  const call = (name: string, args: object) => rpc('tools/call', { name, arguments: args })
  const { searchId, revision } = (await call('home_dashboard', { criteria: { minBeds: 2 } }))
    .structuredContent
  const result = await call('home_search', {
    type: 'refine',
    searchId,
    revision,
    criteria: { priceType: 'asking' },
  })
  expect(result.isError).toBe(true)
  expect(result.content[0].text).toMatch(/active listings/i)
  const current = await call('home_dashboard', { searchId })
  expect(current.structuredContent).toMatchObject({ revision, confirmed: 8, criteria: { minBeds: 2 } })
})

it('uses whole lifestyle phrases, preserves property types and leaves unrelated terms alone', async () => {
  const open = (keywords: string[]) =>
    rpc('tools/call', { name: 'home_dashboard', arguments: { criteria: { keywords } } })
  const first = await open(['Condo', 'Quiet NEIGHBORHOOD!', 'pedestrian-friendly'])
  const { criteria, question, searchId, revision } = first.structuredContent
  expect(criteria.keywords).toEqual(['Condo'])
  expect(question.kind).toBe('lifestyle')
  expect(first.content[0].text).toContain('unconfirmed')
  const dismiss = await rpc('tools/call', {
    name: 'home_search',
    arguments: { type: 'refine', searchId, revision, skip: question.key },
  })
  expect(dismiss.structuredContent.criteria).toEqual(criteria)
  expect(dismiss.structuredContent.question?.kind).not.toBe('lifestyle')
  expect(dismiss.structuredContent.inferred).toEqual([])
  const unrelated = ['unwalkable', 'not quiet', 'quiet dishwasher']
  const other = await open(unrelated)
  expect(other.structuredContent.criteria.keywords).toEqual(unrelated)
  expect(other.structuredContent.inferred).toEqual([])
})

it('explains unavailable amenities without replacing filters, saves or the current revision', async () => {
  const call = (args: object) => rpc('tools/call', { name: 'home_search', arguments: args })
  const criteria = { cities: ['Sunnyvale'], minBeds: 2 }
  const start = await call({ type: 'refine', criteria, resumeSaved: ['test'] })
  const { searchId, revision } = start.structuredContent
  const unsupported = { near: 'basketball courts', maxMiles: 0.5 }
  for (const change of [
    { criteria: { ...unsupported, minBeds: 4 } },
    { preferences: { proximity: [unsupported] } },
    { criteria: { anyProximity: [{ near: 'park' }, unsupported] } },
  ]) {
    const response = await call({ type: 'refine', searchId, revision, ...change })
    expect(response.isError).toBe(true)
    expect(response.structuredContent).toBeUndefined()
    expect(response.content[0].text).toMatch(/basketball courts.*schools.*groceries.*parks/i)
  }
  const current = (await call({ type: 'sync', searchId })).structuredContent
  expect(current).toMatchObject({ revision, criteria, saved: [{ id: 'test' }], confirmed: 8 })
  expect(current.criteria).toEqual(criteria)
  const retry = await call({ type: 'refine', searchId, revision, criteria: { near: 'Greer Park' } })
  expect(retry.structuredContent).toMatchObject({
    revision: revision + 1, criteria: { ...criteria, near: 'Greer Park' }, saved: [{ id: 'test' }],
  })
})

it('distinguishes unsupported places from known destinations with zero qualifying sales', async () => {
  const dashboard = (near: string) =>
    rpc('tools/call', { name: 'home_dashboard', arguments: { criteria: { near, maxPrice: 1 } } })
  const unknown = await dashboard('basketball court')
  expect(unknown.isError).toBe(true)
  expect(unknown.content[0].text).toMatch(/basketball court/i)
  for (const near of ['grocery stores', 'public schools', 'tennis courts', 'Greer Park', 'Addison Elementary']) {
    const result = await dashboard(near)
    expect(result.structuredContent).toMatchObject({ total: 0, confirmed: 0 })
  }
})

it('compares in chat with ordered listing photos and leaves Saved unchanged', async () => {
  const call = (args: object) => rpc('tools/call', { name: 'home_search', arguments: args })
  const start = await call({ type: 'refine', resumeSaved: ['test', '1', '2'] })
  const { searchId, revision } = start.structuredContent
  const saved = (await call({ type: 'saved', searchId, revision })).structuredContent
  const args = { searchId, revision: saved.revision }
  const reply = await call({ ...args, type: 'compare', ids: ['2', 'test', '1'] })
  expect(reply.content[0].text).toMatch(/inline.*photo/i)
  expect(
    reply.structuredContent.compared.map((h: { listingPhoto?: { url: string } }) => h.listingPhoto?.url),
  ).toEqual(['https://example.org/2.jpg', undefined, 'https://example.org/1.jpg'])
  expect(reply.structuredContent.compared[0].listingPhoto.source).toBe('https://example.org/listing/2')
  const sync = await call({ ...args, type: 'sync' })
  expect(sync.structuredContent).toMatchObject({ mode: 'saved', revision: saved.revision })
})
