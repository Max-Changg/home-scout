import { expect, test } from 'vitest'
import { act } from '../session'
import type { Home } from '../contract'
const homes: Home[] = ['a', 'b'].map((id, i) => ({
  id,
  address: id,
  city: 'Palo Alto',
  state: 'CA',
  lat: 37,
  lng: -122,
  price: 1500000 + i * 600000,
  priceType: 'sold',
  date: '2025-10-01',
  beds: 3,
  baths: 2,
  sqft: 1300,
  source: 'https://example.org',
  places: [],
}))
test('isolate searches, reject stale cards and restore the shortlist after exploring', () => {
  const first = act(homes, { type: 'refine', criteria: { maxPrice: 2000000 } })
  const { searchId } = first
  const saved = act(homes, { searchId, revision: first.result.state.revision, type: 'save', id: 'a' })
  expect(() =>
    act(homes, { searchId, revision: first.result.state.revision, type: 'dismiss', id: 'a' }),
  ).toThrow(/changed/)
  const preview = act(homes, {
    searchId,
    revision: saved.result.state.revision,
    type: 'explore',
    criteria: { maxPrice: 2200000 },
  })
  expect(preview.result.matches).toHaveLength(2)
  const back = act(homes, { searchId, revision: preview.result.state.revision, type: 'back' })
  expect(back.result.matches).toHaveLength(1)
  expect(back.result.state.saved).toEqual(['a'])
  expect(act(homes, { type: 'results' }).result.state.saved).toEqual([])
})
test('finds a named park even if another park is closer', () => {
  const { result } = act(homes, { type: 'refine', criteria: { near: 'Greer Park' } })
  expect(result.matches[0].unknown).toEqual([])
  expect(result.matches[0].reasons.join(' ')).toContain('Greer Park')
})

test('an older widget can save by ID without changing newer filters', () => {
  const a = act(homes, { type: 'results' })
  const b = act(homes, { searchId: a.searchId, revision: 1, type: 'refine', criteria: { maxPrice: 1800000 } })
  const c = act(homes, { searchId: a.searchId, revision: 1, type: 'save', id: 'b' })
  expect(c.result.state.base).toEqual(b.result.state.base)
  expect(c.result.saved[0].home.id).toBe('b')
})
test('refreshing a stale widget never invalidates a newer one', () => {
  const { searchId } = act(homes, { type: 'results' })
  const b = act(homes, { searchId, revision: 1, type: 'saved' })
  const c = act(homes, { searchId, revision: 1, type: 'results' })
  expect(c.result.state).toEqual(b.result.state)
})
test('recency reflects A B A, distinct and oldest first', () => {
  const { searchId } = act(homes, { type: 'select', id: 'a' })
  act(homes, { searchId, revision: 1, type: 'select', id: 'b' })
  expect(act(homes, { searchId, revision: 2, type: 'select', id: 'a' }).result.state.viewed).toEqual([
    'b',
    'a',
  ])
})
test('recall restores requirements and preferences without discarding later saves', () => {
  const { searchId } = act(homes, { type: 'refine', criteria: { minBeds: 3 }, preferences: { minBaths: 2 } })
  act(homes, { searchId, revision: 1, type: 'refine', criteria: { minBeds: 4 }, remove: ['minBaths'] })
  act(homes, { searchId, revision: 2, type: 'save', id: 'b' })
  const recalled = act(homes, { searchId, revision: 3, type: 'recall', historyRevision: 1 }).result.state
  expect(recalled.base).toEqual({ minBeds: 3 })
  expect(recalled.preferences).toEqual({ minBaths: 2 })
  expect(recalled.saved).toEqual(['b'])
})
test('recall cannot cross sessions', () => {
  expect(() => act(homes, { type: 'recall', historyRevision: 1 })).toThrow(/history/)
})
test('history bounded and cleared by reset', () => {
  const { searchId } = act(homes, { type: 'results' })
  for (let i = 1; i <= 20; i++)
    act(homes, { searchId, revision: i, type: 'refine', criteria: { minBeds: i } })
  const r = act(homes, { searchId, revision: 21, type: 'sync' })
  expect(r.result.state.history).toHaveLength(8)
  expect(r.result.state.revision).toBe(21)
  expect(act(homes, { searchId, revision: 21, type: 'reset' }).result.state.history).toBeUndefined()
})
test('a stale save never un-hides a home dismissed in a newer widget', () => {
  const { searchId } = act(homes, { type: 'results' })
  act(homes, { searchId, revision: 1, type: 'dismiss', id: 'a' })
  expect(() => act(homes, { searchId, revision: 1, type: 'save', id: 'a' })).toThrow(/changed/)
  expect(act(homes, { searchId, type: 'sync' }).result.state.dismissed).toEqual(['a'])
})
test('a stale selection outside the latest search syncs instead of disappearing', () => {
  const { searchId } = act(homes, { type: 'results' })
  act(homes, { searchId, revision: 1, type: 'refine', criteria: { maxPrice: 1800000 } })
  expect(() => act(homes, { searchId, revision: 1, type: 'select', id: 'b' })).toThrow(/changed/)
  expect(act(homes, { searchId, type: 'sync' }).result.state.viewed).toEqual([])
})

test('a priority change widens a single filter by the previewed amount and leaves other filters intact', () => {
  const inventory = [
    { ...homes[0], beds: 2 },
    { ...homes[1], beds: 4 },
    { ...homes[0], id: 'c', beds: 4, city: 'Sunnyvale' },
    { ...homes[0], id: 'd', beds: 2, city: 'Sunnyvale' },
  ]
  const first = act(inventory, {
    type: 'refine',
    criteria: { cities: ['Palo Alto'], minBeds: 4 },
    resumeSaved: ['b'],
  })
  expect(first.result.confirmed).toBe(1)
  expect(first.result.priorityGains).toEqual({ cities: 1, minBeds: 1 })
  const adjust = (revision: number, field: 'cities' | 'minBeds', level: 'high' | 'low' | 'required') =>
    act(inventory, { type: 'refine', searchId: first.searchId, revision, priority: { field, level } }).result
  const high = adjust(1, 'minBeds', 'high')
  expect(high.confirmed).toBe(2)
  expect(high.matches.map((m) => m.home.id)).toEqual(['b', 'a'])
  expect(high.state.saved).toEqual(['b'])
  expect(high.criteria).toEqual({ cities: ['Palo Alto'] })
  const low = adjust(2, 'cities', 'low')
  expect(low.state.preferences.weights).toEqual({ minBeds: 5, cities: 1 })
  expect(low.matches.map((m) => m.home.id)).toEqual(['b', 'c', 'a', 'd'])
  expect(adjust(3, 'minBeds', 'low').matches.map((m) => m.home.id)).toEqual(['b', 'a', 'c', 'd'])
  const strict = adjust(4, 'minBeds', 'required')
  expect(strict.confirmed).toBe(2)
  expect(strict.state.preferences).toEqual({ cities: ['Palo Alto'], weights: { cities: 1 } })
  expect(() => adjust(2, 'minBeds', 'high')).toThrow(/changed/)
})

test('a radius moves with its destination and undo restores both', () => {
  const place = { name: 'Park', kind: 'park', lat: 37, lng: -122, source: 'test' }
  const inventory = [
    { ...homes[0], places: [place] },
    { ...homes[1], lat: 37.02, places: [place] },
  ]
  const criteria = { near: 'park', maxMiles: 0.5 }
  const first = act(inventory, { type: 'refine', criteria })
  expect(first.result.priorityGains).toEqual({ near: 1 })
  const { searchId } = first
  const next = act(inventory, {
    type: 'refine',
    searchId,
    revision: 1,
    priority: { field: 'near', level: 'low' },
  })
  expect(next.result.confirmed).toBe(2)
  expect(next.result.state.preferences).toEqual({ ...criteria, weights: { near: 1 } })
  expect(next.result.criteria).toEqual({})
  expect(
    act(inventory, { type: 'recall', searchId, revision: 2, historyRevision: 1 }).result.criteria,
  ).toEqual(criteria)
})
