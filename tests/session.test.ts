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
