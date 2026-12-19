import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { attachArchive, attachCovers } from '../ingestion/listingPhotos'
import { decodeSnapshot } from '../ingestion/snapshot'
import { act } from '../session'
import { handler } from '../server'
const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
attachCovers(homes)
attachArchive(homes)
test('broad results include total, bounded pages, numbered homes and a selectable off-page home', () => {
  const { searchId, result } = act(homes, { type: 'results' })
  expect(result.total).toBe(homes.length)
  expect(result.matches.length).toBe(12)
  expect([...result.matches, ...result.mapExtras!].map((m) => m.number)).toEqual(
    Array.from({ length: 48 }, (_, i) => i + 1),
  )
  const next = act(homes, { type: 'results', searchId, offset: 12, revision: result.state.revision }).result
  expect(next.offset).toBe(12)
  expect(next.matches[0].number).toBe(13)
  expect(next.matches[0].home.id).toBe(result.mapExtras![0].home.id)
  const later = act(homes, { type: 'results', offset: 48 }).result
  expect(later.matches[0].number).toBe(49)
  expect(next.matches.some((m) => result.matches.some((r) => r.home.id === m.home.id))).toBe(false)
  const id = result.matches[0].home.id
  const selected = act(homes, { type: 'select', id, searchId, revision: next.state.revision }).result
  expect(selected.matches.some((m) => m.home.id === id)).toBe(true)
})
test('filtered place pins cover the whole map window and stay stable as the list grows', () => {
  const proximity = ['school', 'supermarket', 'park'].map((near) => ({ near, maxMiles: 0.5 }))
  const { result, searchId } = act(homes, {
    type: 'refine',
    criteria: { cities: ['Mountain View', 'Palo Alto'], minBeds: 3, maxPrice: 2e6, proximity },
  })
  expect(result.total).toBeGreaterThan(48)
  const pins = result.mapPlaces!
  const sources = new Set(pins.map((p) => p.source))
  expect(sources.size).toBe(pins.length)
  for (const { near } of proximity) expect(pins.some((p) => p.kind.endsWith(near))).toBe(true)
  const first = new Set(result.matches.flatMap((m) => m.home.places.map((p) => p.source)))
  expect(pins.some((p) => !first.has(p.source))).toBe(true)
  const next = act(homes, { type: 'results', searchId, revision: result.state.revision, offset: 12 })
  expect(next.result.mapPlaces).toEqual(pins)
})

test('MCP separates aggregate coverage from detailed cards and hides geography coordinates', async () => {
  const run = handler(homes, '')
  const res = await run(
    new Request('https://example.org/mcp', {
      method: 'POST',
      headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'home_search', arguments: { type: 'results' } },
      }),
    }),
  )
  const { result } = await res.json()
  expect(result.structuredContent.total).toBe(homes.length)
  expect(result.structuredContent.homeNumbers[43]).toBe(result._meta.packet.result.mapExtras[30].home.id)
  expect(result.structuredContent.top.length).toBeLessThanOrEqual(12)
  expect(JSON.stringify(result.structuredContent)).not.toMatch(/"(lat|lng|west|east|north|south)":/)
  expect(JSON.stringify(result).length).toBeLessThan(100000)
})

test('each home including shared coordinates keeps its own number when selected or saved', () => {
  const identical = homes.slice(0, 43).map((h) => ({ ...h, lat: 37.4, lng: -122.1 }))
  const { result, searchId } = act(identical, { type: 'results' })
  const item = result.mapExtras!.at(-1)!
  expect(item.number).toBe(43)
  const id = item.home.id
  const saved = act(identical, { type: 'save', searchId, revision: result.state.revision, id }).result
  expect(saved.saved[0].number).toBe(43)
  const selected = act(identical, {
    type: 'select',
    searchId,
    revision: saved.state.revision,
    id,
    offset: 36,
  }).result
  expect(selected.selected?.number).toBe(43)
  expect(selected.matches[6].home.id).toBe(id)
})

test('explicit restart keeps available saves without importing private search state', () => {
  const id = homes[0].id
  const { result, searchId } = act(homes, { type: 'refine', resumeSaved: [id, id, 'removed'] })
  expect(result.saved.map((m) => m.home.id)).toEqual([id])
  expect(() =>
    act(homes, { searchId, revision: result.state.revision, type: 'refine', resumeSaved: [id] }),
  ).toThrow(/fresh search/)
})

test('analytics ranks all eligible sales independently of the map page and scoped filters', async () => {
  const run = handler(homes, '')
  const query = async (args: object) => {
    const res = await run(
      new Request('https://example.org/mcp', {
        method: 'POST',
        headers: { accept: 'application/json, text/event-stream', 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'analyze_homes', arguments: args },
        }),
      }),
    )
    return (await res.json()).result
  }
  const criteria = { minBeds: 3, maxPrice: 2000000, near: 'tennis', maxMiles: 0.5 }
  const { searchId, result } = act(homes, { type: 'refine', criteria })
  const plan = { operation: 'rank', metric: 'pricePerSqft', groupBy: 'city' }
  const report = (await query({ searchId, revision: result.state.revision, plan })).structuredContent
  expect(report.measured).toBe(3121)
  expect(report.rows).toHaveLength(6)
  const direct = (await query({ criteria, plan })).structuredContent
  expect(direct).toEqual(report)
  expect(report.rows.some((row: { id: string }) => !result.matches.some((m) => m.home.id === row.id))).toBe(
    true,
  )
  for (const row of report.rows) {
    expect(row.value).toBeCloseTo(row.price / row.sqft, 6)
    expect(row.city).toBe(row.group)
    expect(row.price).toBeLessThanOrEqual(criteria.maxPrice)
  }
  expect((await query({ criteria: { cities: ['Boston'] }, plan })).isError).toBe(true)
})
