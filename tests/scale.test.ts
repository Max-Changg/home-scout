import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { decodeSnapshot } from '../ingestion/snapshot'
import { act } from '../session'
import { handler } from '../server'
const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
test('broad results include total, bounded pages, clusters and a selectable off-page home', () => {
  const { searchId, result } = act(homes, { type: 'results' })
  expect(result.total).toBe(homes.length)
  expect(result.matches.length).toBe(12)
  expect(result.pins!.length).toBeLessThanOrEqual(6)
  expect(result.pins!.reduce((sum, pin) => sum + pin.count, 0)).toBe(homes.length)
  const next = act(homes, { type: 'results', searchId, offset: 12, revision: result.state.revision }).result
  expect(next.offset).toBe(12)
  expect(next.matches.some((m) => result.matches.some((r) => r.home.id === m.home.id))).toBe(false)
  const id = result.matches[0].home.id
  const selected = act(homes, { type: 'select', id, searchId, revision: next.state.revision }).result
  expect(selected.matches.some((m) => m.home.id === id)).toBe(true)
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
  expect(result.structuredContent.top.length).toBeLessThanOrEqual(12)
  expect(JSON.stringify(result.structuredContent)).not.toMatch(/"(lat|lng|west|east|north|south)":/)
  expect(JSON.stringify(result).length).toBeLessThan(100000)
})

test('opening each area reproduces its displayed sales count', () => {
  const { result } = act(homes, { type: 'results' })
  for (const pin of result.pins!) {
    expect(pin.bounds).toBeDefined()
    expect(act(homes, { type: 'explore', criteria: { bounds: pin.bounds } }).result.total).toBe(pin.count)
  }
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
