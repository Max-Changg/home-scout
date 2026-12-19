import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { decodeSnapshot } from '../ingestion/snapshot'
import { configuredMemory } from '../memoryAuth'
import { handler } from '../server'

test('the same demo subject remembers across conversations without linking an account', async () => {
  vi.stubEnv('SCOUT_DEMO_MEMORY', '1')
  vi.stubEnv('SCOUT_MEMORY_PATH', undefined)
  const memory = configuredMemory()
  try {
    const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
    const run = handler(homes, '', {}, memory)
    const chat =
      (subject: unknown, session: string) =>
      async (name: string, args: object = {}) => {
        const params = {
          name,
          arguments: args,
          _meta: { 'openai/subject': subject, 'openai/session': session },
        }
        const res = await run(
          new Request('https://demo.example/mcp', {
            method: 'POST',
            headers: { accept: 'text/event-stream, application/json', 'content-type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }),
          }),
        )
        expect(res.status).toBe(200)
        return (await res.json()).result
      }
    const first = chat('demo-person-a', 'chat-1')
    const again = chat('demo-person-a', 'chat-2')
    const city = { cities: ['Palo Alto'] }
    const filters = { minBeds: 2, minBaths: 2, maxPrice: 2000000 }
    const opened = await first('home_dashboard', { criteria: { ...city, ...filters } })
    const { searchId, revision, top } = opened.structuredContent
    const id = top[0].id
    await first('home_search', { type: 'save', searchId, revision, id })
    const broad = { type: 'refine', criteria: city }
    const next = await again('home_search', broad)
    expect(next.structuredContent.question.kind).toBe('memory')
    expect(next.structuredContent.criteria).toEqual(city)
    expect(next._meta.packet.offerLink).toBeUndefined()
    const ref = { searchId: next.structuredContent.searchId }
    const card = await again('home_question', ref)
    expect(card.structuredContent.question.memory.filters).toEqual(filters)
    expect(card._meta.packet.result.state.saved).toEqual([id])
    expect(JSON.stringify(card)).not.toContain('demo-person-a')
    expect((await again('dashboard_status', ref)).structuredContent.revision).toBe(1)
    expect((await again('home_memory')).structuredContent.saved[0].id).toBe(id)
    expect(
      (await again('analyze_homes', { ...ref, revision: 1, scope: 'saved', plan: { operation: 'count' } }))
        .isError,
    ).toBeFalsy()
    for (const subject of ['demo-person-b', undefined, ' ', false]) {
      const other = chat(subject, 'chat-2')
      const fresh = await other('home_search', broad)
      expect(fresh.structuredContent.question.kind).toBe('budget')
      expect(fresh._meta.packet.result.state.saved).toEqual([])
      expect((await other('home_question', ref)).isError).toBe(true)
      expect((await other('dashboard_status', ref)).structuredContent.revision).toBeNull()
    }
    await again('forget_area', { city: 'Palo Alto' })
    expect((await first('home_memory')).structuredContent.areas).toEqual([])
    expect((await first('home_memory')).structuredContent.saved[0].id).toBe(id)
  } finally {
    memory?.store.close()
    vi.unstubAllEnvs()
  }
})
