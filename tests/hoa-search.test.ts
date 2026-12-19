import { expect, it } from 'vitest'
import { pageResult } from '../search/page'
import { compare, search } from '../search/index'
import type { Home } from '../contract'

const features: Home['features'][] = [
  { monthly: 400, hoaIncludes: 'roof' },
  { hoaQuote: { amount: 1200, period: 'quarterly' } },
  { hoaQuote: { amount: 250, period: 'unknown' } },
  undefined,
  { monthly: 401 },
]
const homes: Home[] = features.map((features, i) => ({
  id: String(i),
  address: i + ' Main St',
  city: 'San Jose',
  state: 'CA',
  lat: 37,
  lng: -122,
  priceType: 'sold',
  price: 900000,
  date: '2025-09-17',
  beds: 2,
  baths: 1,
  sqft: 850,
  source: 'fixture',
  features,
  places: [],
}))

it('applies an inclusive HOA cap without confirming missing amounts or unknown periods', () => {
  const result = search(homes, undefined, { type: 'refine', criteria: { maxMonthlyHoa: 400 } })
  expect(pageResult(result, 0).confirmed).toBe(2)
  expect(result.matches.filter((m) => !m.unknown.length).map((m) => m.home.id)).toEqual(['0', '1'])
  expect(result.matches.some((m) => m.home.id === '4')).toBe(false)
  expect(
    pageResult(search(homes, undefined, { type: 'refine', criteria: { maxMonthlyHoa: 0 } }), 0).confirmed,
  ).toBe(0)
})

it('compares historical quotes in their original periods', () => {
  const result = search(homes, undefined, { type: 'refine' })
  expect(compare(result.matches, {}, {}).find((r) => r.label === 'HOA at sale')?.values).toEqual([
    '$400/mo',
    '$1,200/quarter',
    '$250 · frequency unknown',
    'Unknown',
    '$401/mo',
  ])
})
