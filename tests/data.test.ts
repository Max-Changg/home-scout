import { expect, test } from 'vitest'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parsePark, parseSales, refresh, freewayDistance } from '../ingestion/refresh'

const page = `<h1>Rinconada Park</h1><div class="gmap" data-params='{"centerPoint":"37.4437395,-122.1409135"}'></div>
<ul class="park-feature-list"><li>Tennis Courts</li><li>Swimming Pool</li></ul>`
const csv = `id,street,city,state,zip,lat,lng,property_type,beds,baths,sqft,year_built,last_sold_price,last_sold_date
stp_test,1 Test St,Palo Alto,CA,94301,37.44,-122.14,single_family,3,2.5,1250,,1135000,2026-04-07`

test('uses the city park marker and confirmed amenities only', () => {
  const places = parsePark(page, 'https://www.paloalto.gov/')
  expect(places.map((p) => p.kind)).toEqual(['park', 'tennis', 'pool'])
  expect(places[1]).toMatchObject({ name: 'Rinconada Park', lat: 37.4437395, lng: -122.1409135 })
  expect(() => parsePark('Service unavailable', '')).toThrow()
})

test('preserves historical status, nulls and source IDs', () => {
  const [home] = parseSales(csv, '94301')
  expect(home).toMatchObject({ id: 'stp_test', priceType: 'sold', price: 1135000, baths: 2.5, year: null })
  expect(parseSales(csv.replace('1135000', ''), '94301')).toEqual([])
  expect(parseSales(csv.replace('-122.14', '0'), '94301')).toEqual([])
  expect(parseSales(csv.replace('2026-04-07', '2026-02-31'), '94301')).toEqual([])
})
test('computes miles to road segments rather than endpoints', () => {
  expect(
    freewayDistance(37.41, -122.14, [
      [
        [-122.16, 37.4],
        [-122.12, 37.4],
      ],
    ]),
  ).toBeCloseTo(0.691, 2)
})

test('identical imports are stable and a failed refresh preserves the last snapshot', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'homes-')), 'sample.json')
  const get = async (url: string) => (url.includes('zip=') ? csv : page)
  const inputs = { file, zips: ['94301'], parks: ['Rinconada-Park'], get }
  expect(await refresh(inputs)).toEqual({ added: 1, removed: 0, changed: 0 })
  const previous = await readFile(file, 'utf8')
  expect(await refresh(inputs)).toEqual({ added: 0, removed: 0, changed: 0 })
  await expect(
    refresh({
      ...inputs,
      get: async () => {
        throw Error('offline')
      },
    }),
  ).rejects.toThrow('offline')
  expect(await readFile(file, 'utf8')).toBe(previous)
})

test('bundled sales are traceable, unique and geographically bounded', async () => {
  const records = JSON.parse(
    await readFile(new URL('../ingestion/homes.json', import.meta.url), 'utf8'),
  ) as import('../contract').Home[]
  expect(new Set(records.map((h) => h.id)).size).toBe(records.length)
  expect(new Set(records.map((h) => h.city)).size).toBeGreaterThanOrEqual(6)
  for (const h of records) {
    expect(h.priceType).toBe('sold')
    expect(h.source).toMatch(/^https:\/\/realestatedataset\.com\/california\/\d{5}$/)
    expect(h.freewayMiles).toBeGreaterThanOrEqual(0)
    for (const p of h.places) {
      expect(p.source).toMatch(/^https:\/\/www\.(openstreetmap\.org|paloalto\.gov)\//)
      expect(Math.hypot(69.09 * (h.lat - p.lat), 54.9 * (h.lng - p.lng))).toBeLessThanOrEqual(3)
    }
  }
})
