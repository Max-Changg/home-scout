import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { act } from '../session'
import { decodeSnapshot } from '../ingestion/snapshot'
import { placesFor } from '../widget/places'
const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
const criteria = { cities: ['Palo Alto'], minBeds: 2, near: 'school', maxMiles: 0.5 }
test('School Park is not a school', () => {
  const park = {
    ...homes[0],
    places: [{ name: 'Monta Loma School Park', kind: 'park', source: 'test', lat: 37, lng: -122 }],
  }
  expect(placesFor(park, 'school')).toEqual([])
})
test('the Palo Alto search has school evidence and a price distribution', () => {
  const { result } = act(homes, { type: 'refine', criteria })
  expect(result.confirmed).toBeGreaterThan(100)
  expect(result.areas![0].middleHalf).toHaveLength(2)
  for (const { home } of result.matches) {
    const [school] = placesFor(home, 'school')
    expect(school.source).toContain('cde.ca.gov')
    expect(school.miles).toBeLessThanOrEqual(0.5)
  }
})
test.each(['elementary school', 'middle school', 'high school', 'El Carmelo Elementary'])(
  'supports %s',
  (near) => {
    const { result } = act(homes, { type: 'refine', criteria: { ...criteria, near } })
    expect(result.confirmed).toBeGreaterThan(0)
    const [place] = placesFor(result.matches[0].home, near)
    expect([place.kind, place.name]).toContain(near)
  },
)
