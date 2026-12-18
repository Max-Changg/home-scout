import { afterEach, expect, test, vi } from 'vitest'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import parks from '../ingestion/parks.json'
import { refreshTennis, researchTennis, tennisEvidence, tennisParks } from '../ingestion/evidence'

const court = parks.find((p) => p.kind === 'tennis' && p.name === 'Rinconada Park')!
const policy = `<h1>Field and Tennis Court Reservations</h1>
<p>Tennis courts are available for reservation for organized tournament use only. Otherwise, tennis courts are available for individual use on a first-come, first-served basis.</p>`

function cityPage(url: string) {
  const park = parks.find((p) => p.source === url)
  return park
    ? `<h1>${park.name}</h1><ul class="park-feature-list"><li>Tennis Courts</li><li>Restrooms</li><li>Unknown label</li></ul>`
    : policy
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('only attributes city evidence to the exact source and facility, without a network lookup', async () => {
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  expect(tennisEvidence(court)).toMatchObject({
    name: court.name,
    source: court.source,
    policy: {
      source: expect.stringContaining('www.paloalto.gov/'),
      individualUse: expect.stringContaining('first-come'),
    },
    availability: 'unknown',
  })
  expect(tennisEvidence({ ...court, source: 'https://www.openstreetmap.org/node/1' })).toBeUndefined()
  expect(tennisEvidence({ ...court, kind: 'pickleball' })).toBeUndefined()
  expect(tennisEvidence({ ...court, name: 'Peers Park' })).toBeUndefined()
  expect(await researchTennis('https://example.org/')).toEqual({ status: 'unknown' })
  expect(request).not.toHaveBeenCalled()
})

test('batch fetches the shared policy once and preserves the previous file on changed evidence', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'tennis-')), 'evidence.json')
  await writeFile(file, 'previous')
  const request = vi.fn(async (url: string) => new Response(cityPage(url)))
  vi.stubGlobal('fetch', request)
  await refreshTennis(file)
  const saved = await readFile(file, 'utf8')
  const result = JSON.parse(saved)
  expect(result.parks).toHaveLength(tennisParks.length)
  expect(result.parks[0].parkFeatures).toEqual(['Restrooms'])
  expect(result.policy.checkedAt).toMatch(/^\d{4}-\d\d-\d\dT/)
  expect(request).toHaveBeenCalledTimes(tennisParks.length + 1)
  for (const [url] of request.mock.calls) expect(new URL(url).hostname).toBe('www.paloalto.gov')
  for (const altered of ['first-come', 'Tennis Courts', 'Rinconada Park']) {
    request.mockImplementation(async (url) => new Response(cityPage(url).replace(altered, 'changed')))
    await expect(refreshTennis(file)).rejects.toThrow()
    expect(await readFile(file, 'utf8')).toBe(saved)
  }
})

test('parallel lookups share pending city requests and serve later searches from memory', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2090-01-01'))
  const request = vi.fn(async (url: string) => new Response(cityPage(url)))
  vi.stubGlobal('fetch', request)
  const results = await Promise.all([court.name, 'Peers Park', court.name].map(researchTennis))
  expect(results.map((r) => r.status)).toEqual(['refreshed', 'refreshed', 'refreshed'])
  expect(results[0].evidence?.parkFeatures).toEqual(['Restrooms'])
  expect((await researchTennis('  rinconada park  ')).status).toBe('cached')
  expect(tennisEvidence(court)?.stale).toBe(false)
  expect(request).toHaveBeenCalledTimes(3)
  vi.setSystemTime(new Date('2090-05-01'))
  request.mockRejectedValue(new Error('timeout'))
  expect(await researchTennis(court.name)).toMatchObject({
    status: 'stale',
    evidence: { checkedAt: '2090-01-01T00:00:00.000Z', stale: true },
  })
  expect((await researchTennis(court.name)).status).toBe('stale')
  expect(request).toHaveBeenCalledTimes(5)
})
