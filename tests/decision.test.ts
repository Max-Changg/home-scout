import { test, expect } from 'vitest'
import type { Home, Result, Action } from '../contract'
import { search } from '../search/index'
const base: Home = {
  id: 'a',
  address: '1 Oak',
  city: 'San Jose',
  state: 'CA',
  lat: 37,
  lng: -122,
  beds: 3,
  baths: 2,
  year: 1952,
  sqft: 1000,
  price: 1000000,
  priceType: 'sold',
  type: 'Condo',
  date: '2026-06-02',
  freewayMiles: 0.5,
  source: 'https://example.org',
  places: [{ lat: 37, lng: -122, kind: 'tennis', name: 'Court', source: 'https://example.org' }],
}
const homes: Home[] = Array.from({ length: 8 }, (_, i) => ({
  ...base,
  id: String(i),
  address: i + ' Oak',
  lat: 37 + 0.001 * i,
  price: [1e6, 1.1e6, 1.2e6, 800000, 1150000, 1300000, 1700000, 1200000][i],
  sqft: [1000, 900, 850, 920, 1400, 1550, 1050, 1200][i],
  year: 1952 + i,
}))
const run = (...actions: Action[]) =>
  actions.reduce<Result | undefined>((r, a) => search(homes, r?.state, a), undefined)!
test('each city reports the median of individual unit prices and measured amenity distances', () => {
  const result = search([base, { ...homes[1], price: 1500000, sqft: 3000, freewayMiles: 1.5 }], undefined, {
    type: 'refine',
    criteria: { near: 'tennis' },
  })
  expect(result.areas?.[0]).toMatchObject({
    medianPricePerSqft: 750,
    medianFreewayMiles: 1,
    amenities: [{ name: 'tennis', count: 2 }],
  })
  expect(result.areas?.[0].amenities[0].medianMiles).toBeCloseTo(0.0345, 2)
})
test('missing areas and non-sales do not create fictitious unit prices or amenity evidence', () => {
  const result = search(
    [
      { ...base, sqft: null, places: [] },
      { ...homes[1], priceType: 'asking', places: [] },
    ],
    undefined,
    { type: 'refine', preferences: { near: 'tennis' } },
  )
  expect(result.areas?.[0]).toMatchObject({ medianPricePerSqft: null, amenities: [] })
})
test('weighted proximity keeps the strongest fit and offers lower price and larger alternatives', () => {
  const result = run({ type: 'refine', preferences: { near: 'tennis' } })
  expect(result.recommendations?.map((x) => x.id)).toEqual(['0', '3', '4'])
  expect(result.recommendations?.[1].reason).toContain('$200,000 less')
  expect(result.recommendations?.[2].reason).toContain('400 sq ft larger')
})
test('personalized alternatives never cross a required price cap or resurrect hidden homes', () => {
  const result = run(
    { type: 'dismiss', id: '3' },
    { type: 'refine', criteria: { maxPrice: 1200000 }, preferences: { near: 'tennis' } },
  )
  expect(result.recommendations?.every((x) => x.id !== '3' && x.id !== '6' && x.id !== '5')).toBe(true)
})
test('a change shows the exact gain in confirmed matches and is reversible', () => {
  const result = run({ type: 'refine', criteria: { maxPrice: 1e6, minBeds: 3 } })
  const alt = result.alternatives.find((a) => a.action.criteria?.maxPrice)!
  const trial = search(homes, result.state, alt.action)
  expect(alt.gain).toBe(trial.matches.length - result.matches.length)
  expect(search(homes, trial.state, { type: 'back' }).criteria).toEqual(result.criteria)
})
test('a concrete wider radius changes only the distance and reproduces the exact advertised count', () => {
  const result = run({ type: 'refine', criteria: { near: 'tennis', maxMiles: 0.1, minBeds: 3 } })
  const alt = result.alternatives.find((a) => a.action.criteria?.maxMiles)!
  expect(alt?.action.criteria?.maxMiles).toBeGreaterThan(0.1)
  const trial = search(homes, result.state, alt.action)
  expect(trial.matches).toHaveLength(alt.count)
  expect(trial.criteria.minBeds).toBe(3)
})
test('shared construction era is a dismissible suggestion until explicitly confirmed', () => {
  const result = run({ type: 'save', id: '0' }, { type: 'save', id: '1' })
  const idea = result.suggestions?.find((s) => s.action.preferences?.minYear)!
  expect(result.state.preferences).toEqual({})
  expect(idea?.action.preferences).toEqual({ minYear: 1950, maxYear: 1959 })
  expect(search(homes, result.state, idea.action).state.preferences.minYear).toBe(1950)
  expect(
    search(homes, result.state, { type: 'refine', skip: idea.label }).suggestions?.some(
      (s) => s.label === idea.label,
    ),
  ).toBe(false)
})
test('a year preference is never suggested when one year limit is already set', () => {
  const result = run(
    { type: 'refine', criteria: { maxYear: 2001 } },
    { type: 'save', id: '0' },
    { type: 'save', id: '1' },
  )
  expect(result.suggestions?.some((s) => s.action.preferences?.minYear)).toBe(false)
})
test('checklist distinguishes unverified floor plan and access from historical sale facts', () => {
  const result = run(
    { type: 'refine', criteria: { downstairs: true, near: 'tennis' } },
    { type: 'select', id: '0' },
  )
  const text = result.checklist?.join(' ')
  expect(text).toMatch(/floor plan/i)
  expect(text).toMatch(/access/i)
  expect(text).toMatch(/availability/i)
  expect(search(homes, result.state, { type: 'select' }).checklist).toEqual([])
})
test('forgetting a preference removes only its ranking weight', () => {
  const r = run(
    { type: 'refine', preferences: { maxPrice: 2e6, weights: { maxPrice: 5, minSqft: 3 } } },
    { type: 'refine', remove: ['maxPrice'] },
  )
  expect(r.state.preferences).toEqual({ weights: { minSqft: 3 } })
})
test('an explicit corrected home type clears only its prior exclusion', () => {
  const r = run(
    { type: 'refine', criteria: { excludeTypes: ['Townhouse', 'Condo'] } },
    { type: 'refine', criteria: { keywords: ['Condo'] } },
  )
  expect(r.criteria.excludeTypes).toEqual(['Townhouse'])
  expect(r.matches).toHaveLength(8)
})
test('conditional preferences survive negative price feedback', () => {
  const r = run(
    { type: 'refine', preferences: { budget: { target: 2e6, ceiling: 2.3e6, minBeds: 4 } } },
    { type: 'dismiss', id: '0', reason: 'Too expensive' },
  )
  expect(r.suggestions?.some((s) => s.action.preferences?.maxPrice)).toBe(false)
})
test('skip and explicit exclusion override learned suggestions', () => {
  const r = run(
    { type: 'save', id: '0' },
    { type: 'save', id: '1' },
    { type: 'refine', criteria: { excludeTypes: ['Condo'] }, skip: 'cities' },
  )
  expect(r.suggestions?.some((s) => s.action.preferences?.cities || s.action.preferences?.keywords)).toBe(
    false,
  )
})
test('recommendations leave distance-ordered results in place', () => {
  const r = run({ type: 'refine', criteria: { near: 'tennis' } })
  expect(r.matches.map((m) => m.home.id)).toEqual(homes.map((h) => h.id))
})
test('a new cap preserves a standalone lower-price priority', () => {
  const r = run(
    { type: 'refine', preferences: { weights: { maxPrice: 3, minYear: 3 } } },
    { type: 'refine', criteria: { maxPrice: 2e6 }, remove: ['maxPrice'] },
  )
  expect(r.state.preferences.weights).toEqual({ maxPrice: 3, minYear: 3 })
})
