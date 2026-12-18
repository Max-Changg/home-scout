import { expect, it } from 'vitest'
import type { Action, Home, Result } from '../contract'
import { search } from '../search/index'

const court = { name: 'Court Park', kind: 'tennis', lat: 37, lng: -122, source: 'https://example.org/park' }
const home: Home = {
  id: 'a',
  address: '1 Orchard St',
  city: 'Palo Alto',
  state: 'CA',
  lat: 37.01,
  lng: -122,
  price: 1_800_000,
  priceType: 'asking',
  date: '2026-01-01',
  beds: 3,
  baths: 2,
  sqft: 1500,
  type: 'Ranch',
  source: 'https://example.org/home',
  places: [court],
  downstairs: true,
  freewayMiles: 0.5,
}
const sample: Home[] = [
  home,
  { ...home, id: 'b', city: 'Sunnyvale', price: 2_100_000, lat: 37.001, downstairs: null },
  { ...home, id: 'c', price: 1_500_000, priceType: 'sold', downstairs: false, places: [] },
]
const run = (...actions: Action[]) =>
  actions.reduce<Result | undefined>((last, action) => search(sample, last?.state, action), undefined)!
const ids = (result: Result) => result.matches.map((m) => m.home.id)

it('preserves saves, viewed homes and preferences across a temporary search', () => {
  const start = run({
    type: 'refine',
    criteria: { priceType: 'asking', maxPrice: 2e6 },
    preferences: { near: 'tennis' },
  })
  expect(ids(start)).toEqual(['a'])
  const stretch = search(sample, start.state, { type: 'explore', criteria: { maxPrice: 2.2e6 } })
  expect(ids(stretch)).toEqual(['b', 'a'])
  const selected = search(sample, stretch.state, { type: 'select', id: 'b' })
  const saved = search(sample, selected.state, { type: 'save', id: 'b' })
  const back = search(sample, saved.state, { type: 'back' })
  expect(back.state).toMatchObject({
    saved: ['b'],
    viewed: ['b'],
    revision: 5,
    preferences: { near: 'tennis' },
  })
  expect(back.criteria).toEqual(start.criteria)
  expect(ids(back)).toEqual(['a'])
  expect(back.saved[0].conflicts.length).toBeGreaterThan(0)
  expect(start.state.saved).toEqual([])
  expect(run({ type: 'results' }).state.saved).toEqual([])
})

it('treats inferred signals and missing preferences as nonbinding', () => {
  const result = run({ type: 'refine', inferred: ['likes stairs'], preferences: { downstairs: true } })
  expect(ids(result)).toHaveLength(3)
  expect(ids(result)[0]).toBe('a')
  expect(result.matches.every((m) => !m.unknown.length)).toBe(true)
})

it('updates preferences independently, removes criteria and resets memory', () => {
  const result = run(
    { type: 'refine', criteria: { minBeds: 3 }, preferences: { near: 'tennis' }, inferred: ['garden'] },
    { type: 'refine', criteria: { maxPrice: 2e6 }, remove: ['near'], inferred: [] },
  )
  expect(result.state).toMatchObject({ base: { minBeds: 3, maxPrice: 2e6 }, inferred: [] })
  expect(result.state.preferences.near).toBeUndefined()
  expect(search(sample, result.state, { type: 'reset' }).state).toEqual({
    ...run({ type: 'results' }).state,
    revision: 3,
  })
})

it('keeps stable selection and shortlist membership by home ID', () => {
  const result = run(
    { type: 'select', id: 'a' },
    { type: 'save', id: 'a' },
    { type: 'save', id: 'a' },
    { type: 'refine', criteria: { near: 'tennis' } },
  )
  expect(result.state).toMatchObject({ selected: 'a', saved: ['a'] })
  const closed = search(sample, result.state, { type: 'select' })
  expect(closed.state.selected).toBeUndefined()
  const dismissed = search(sample, closed.state, { type: 'dismiss', id: 'a' })
  expect(ids(dismissed)).not.toContain('a')
  expect(dismissed.saved).toEqual([])
  expect(ids(search(sample, dismissed.state, { type: 'restore', id: 'a' }))).toContain('a')
})

it('combines attributes with city, state and price type without guessing the price', () => {
  const criteria = {
    cities: [' palo ALTO '],
    states: ['ca'],
    priceType: 'asking' as const,
    maxPrice: 1_800_000,
    minBeds: 3,
    minBaths: 2,
    minSqft: 1500,
    minFreewayMiles: 0.5,
  }
  expect(ids(run({ type: 'refine', criteria }))).toEqual(['a'])
  for (const patch of [
    { minBeds: 4 },
    { minBaths: 2.5 },
    { minSqft: 1501 },
    { minFreewayMiles: 0.51 },
    { states: ['WA'] },
  ]) {
    expect(ids(run({ type: 'refine', criteria: { ...criteria, ...patch } }))).toEqual([])
  }
  const result = search([{ ...home, price: null, beds: null }], undefined, { type: 'refine', criteria })
  expect(result.matches[0].unknown).toHaveLength(2)
})

it('distinguishes missing evidence from conflicts and attaches straight-line reasons', () => {
  const result = run({ type: 'refine', criteria: { downstairs: true, near: 'tennis', maxMiles: 1 } })
  expect(ids(result)).toEqual(['a', 'b'])
  expect(result.matches[0].reasons.join(' ')).toMatch(/0.69 mi to Court Park/)
  expect(result.matches[1].unknown.join(' ')).toMatch(/downstairs/i)
  expect(ids(run({ type: 'refine', criteria: { anchor: court, maxMiles: 0.5 } }))).toEqual(['b'])
  const unverified = run({ type: 'refine', criteria: { keywords: ['covered patio'] } })
  expect(unverified.matches.filter((m) => m.unknown.length)).toHaveLength(3)
  const known = run({ type: 'refine', criteria: { keywords: ['ranch'] } })
  expect(known.matches[0].unknown).toHaveLength(0)
})

it('suggests only reproducible single changes and excludes dismissed or uncertain homes from counts', () => {
  const start = run(
    { type: 'dismiss', id: 'c' },
    { type: 'refine', criteria: { maxPrice: 1.7e6, downstairs: true } },
  )
  expect(ids(start)).toEqual([])
  expect(start.alternatives.length).toBeGreaterThan(0)
  for (const alternative of start.alternatives) {
    const expanded = search(sample, start.state, alternative.action)
    expect(expanded.matches.filter((m) => !m.unknown.length)).toHaveLength(alternative.count)
    expect(alternative.count).toBe(1)
    expect(search(sample, expanded.state, { type: 'back' }).criteria).toEqual(start.criteria)
  }
})

it('compares saved homes in saved order, including disqualified and unknown facts', () => {
  const result = run(
    { type: 'save', id: 'b' },
    { type: 'save', id: 'a' },
    { type: 'refine', criteria: { downstairs: true, maxPrice: 2e6 }, preferences: { near: 'tennis' } },
    { type: 'compare', scope: 'saved' },
  )
  expect(result.state.mode).toBe('compare')
  expect(result.saved.map((m) => m.home.id)).toEqual(['b', 'a'])
  const row = (pattern: RegExp) => result.comparison.find((r) => pattern.test(r.label))?.values
  expect(row(/downstairs/i)).toEqual(['Unknown', 'Yes'])
  expect(row(/tennis/i)?.[0]).toContain('0.07')
  expect(row(/price/i)?.[0]).toContain('2,100,000')
})

it('bounds year built inclusively and leaves missing years unknown', () => {
  const years = sample.map((h, i) => ({ ...h, year: [1970, 1980, null][i] }))
  const result = search(years, undefined, { type: 'refine', criteria: { minYear: 1980, maxYear: 1980 } })
  expect(ids(result)).toEqual(['b', 'c'])
  expect(result.matches[1].unknown).toHaveLength(1)
  expect(ids(search(years, undefined, { type: 'refine', criteria: { maxYear: 1975 } }))).toEqual(['a', 'c'])
})

it('clears stale distances with their destination and supports demoting a requirement', () => {
  const start = run({ type: 'refine', criteria: { near: 'tennis', maxMiles: 0.5 } })
  const broadened = search(sample, start.state, { type: 'refine', remove: ['near'] })
  expect(broadened.criteria).toEqual({})
  const unresolved = run({ type: 'refine', criteria: { maxMiles: 0.5 } })
  expect(unresolved.matches.some((m) => !m.unknown.length)).toBe(false)
  const soft = run({ type: 'refine', criteria: { downstairs: true } })
  expect(soft.state.base.downstairs).toBe(true)
  const revised = search(sample, soft.state, {
    type: 'refine',
    remove: ['downstairs'],
    preferences: { downstairs: false },
  })
  expect(ids(revised)[0]).toBe('c')
})

it('does not pass a historical sale off as an asking price and flags unknown price types', () => {
  const result = search([...sample, { ...home, id: 'd', priceType: 'unknown' }], undefined, {
    type: 'refine',
    criteria: { priceType: 'asking' },
  })
  expect(ids(result)).toEqual(['a', 'b', 'd'])
  expect(result.matches[2].unknown).toHaveLength(1)
})

it('normalizes common court and state names before handing filters to the map', () => {
  const result = run({
    type: 'refine',
    criteria: { states: ['California'], near: 'Tennis courts', maxMiles: 0.1 },
  })
  expect(result.criteria.near).toBe('tennis')
  expect(result.matches.filter((m) => !m.unknown.length).map((m) => m.home.id)).toEqual(['b'])
})

it('undo hide restores only prior shortlist membership and respects explicit unsaves', () => {
  const hidden = run({ type: 'save', id: 'a' }, { type: 'dismiss', id: 'a' }, { type: 'dismiss', id: 'b' })
  expect(hidden.saved).toEqual([])
  const restored = search(sample, hidden.state, { type: 'restore', id: 'a' })
  expect(restored.state.saved).toEqual(['a'])
  expect(search(sample, restored.state, { type: 'restore', id: 'b' }).state.saved).toEqual(['a'])

  const resaved = search(sample, hidden.state, { type: 'save', id: 'a' })
  const unsaved = search(sample, resaved.state, { type: 'unsave', id: 'a' })
  const hiddenAgain = search(sample, unsaved.state, { type: 'dismiss', id: 'a' })
  expect(search(sample, hiddenAgain.state, { type: 'restore', id: 'a' }).saved).toEqual([])
  const unsavedWhileHidden = search(sample, hidden.state, { type: 'unsave', id: 'a' })
  expect(search(sample, unsavedWhileHidden.state, { type: 'restore', id: 'a' }).saved).toEqual([])
})

it('matches grocery store searches against supermarket data', () => {
  const grocery = { ...court, name: 'Corner Market', kind: 'supermarket' }
  for (const near of ['grocery store', 'Grocery stores', 'supermarkets']) {
    const result = search([{ ...home, places: [grocery] }], undefined, { type: 'refine', criteria: { near } })
    expect(result.criteria.near).toBe('supermarket')
    expect(result.matches[0].reasons[0]).toContain('Corner Market')
  }
})

it('excludes proven property type conflicts and preserves unverified details', () => {
  const homes = sample.map((h, i) => ({ ...h, type: ['Single family', 'Condo', 'Townhouse'][i] }))
  const find = (...keywords: string[]) => search(homes, undefined, { type: 'refine', criteria: { keywords } })
  expect(ids(find('single-family'))).toEqual(['a'])
  expect(ids(find('Single-family homes'))).toEqual(['a'])
  expect(ids(find('condo'))).toEqual(['b'])
  expect(ids(find('condominiums'))).toEqual(['b'])
  expect(ids(find('townhome'))).toEqual(['c'])
  const missing = find('condo', 'balcony')
  expect(ids(missing)).toEqual(['b'])
  expect(missing.matches[0].unknown).toEqual(['balcony'])
  const unknown = search([{ ...home, type: undefined }], undefined, {
    type: 'refine',
    criteria: { keywords: ['condo'] },
  })
  expect(unknown.matches[0].unknown).toEqual(['condo'])
})

it('limits location alternatives to the actual coverage area', () => {
  expect(run({ type: 'refine', criteria: { states: ['WA'] } }).alternatives[0].label).toBe(
    'Search covered California cities',
  )
  expect(run({ type: 'refine', criteria: { cities: ['Austin'] } }).alternatives[0].label).toBe(
    'Search all six covered cities',
  )
})
