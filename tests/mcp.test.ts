import { expect, it } from 'vitest'
import { handler } from '../server'
const run = handler(
  Array.from({ length: 8 }, (_, i) => ({
    id: i === 0 ? 'test' : String(i),
    address: '123 Test',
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
  const uri = tools[0]._meta.ui.resourceUri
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

it('keeps home and anchor coordinates in the widget and tells chat the map is already visible', async () => {
  const response = await rpc('tools/call', {
    name: 'home_search',
    arguments: { type: 'refine', criteria: { anchor: { name: 'Work', lat: 37, lng: -122 } } },
  })
  expect(response.structuredContent.top).toHaveLength(8)
  expect(JSON.stringify(response.structuredContent)).not.toMatch(/"(lat|lng)":/)
  expect(response._meta.packet.result.matches[0].home.lat).toBe(37)
  expect(response.content[0].text).toMatch(/already displays/i)
})
