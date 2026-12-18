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

test('concrete changes keep the other filters, omit hidden sales, and can be undone', () => {
  const inventory = [
    { ...homes[0], beds: 4 },
    { ...homes[1], beds: 4, price: 1520000 },
    { ...homes[0], id: 'c', beds: 3 },
    { ...homes[0], id: 'd', beds: 2 },
    { ...homes[0], id: 'e', beds: 3, price: 1600000 },
    { ...homes[0], id: 'f', beds: 4, city: 'Sunnyvale' },
    { ...homes[0], id: 'g', beds: null },
    { ...homes[0], id: 'h', beds: 3 },
    // A farther city with more matching sales should not outrank a closer one.
    { ...homes[0], id: 'i', city: 'San Jose', lat: 37.35, beds: 4 },
    { ...homes[0], id: 'j', city: 'San Jose', lat: 37.36, beds: 4 },
  ]
  const criteria = { cities: ['Palo Alto'], minBeds: 4, maxPrice: 1500000 }
  const { searchId } = act(inventory, { type: 'refine', criteria, resumeSaved: ['a'] })
  const start = act(inventory, { type: 'dismiss', id: 'h', searchId, revision: 1 }).result
  expect(start.confirmed).toBe(1)
  expect(start.criteria).toEqual(criteria)
  expect(start.alternatives.map((o) => o.action.criteria)).toEqual(
    expect.arrayContaining([{ minBeds: 3 }, { maxPrice: 1550000 }, { cities: ['Palo Alto', 'Sunnyvale'] }]),
  )
  let revision = start.state.revision
  for (const option of start.alternatives) {
    expect(option.gain).toBe(1)
    const changed = act(inventory, {
      type: 'refine',
      criteria: option.action.criteria,
      searchId,
      revision,
    }).result
    expect(changed.criteria).toEqual({ ...criteria, ...option.action.criteria })
    expect(changed.confirmed).toBe(option.count)
    expect(changed.state.preferences).toEqual({})
    expect(changed.state.saved).toEqual(['a'])
    const restored = act(inventory, {
      type: 'recall',
      historyRevision: revision,
      searchId,
      revision: changed.state.revision,
    }).result
    expect(restored.criteria).toEqual(criteria)
    expect(restored.confirmed).toBe(1)
    revision = restored.state.revision
  }
})

test('restores the active home and page without replaying stale tab or question actions', () => {
  const inventory = Array.from({ length: 15 }, (_, index) => ({
    ...homes[0],
    id: String(index),
    price: 1e6 + 10000 * index,
    year: 1952,
  }))
  const { searchId } = act(inventory, { type: 'results', offset: 12 })
  const opened = act(inventory, { searchId, revision: 1, type: 'open', id: '13' }).result
  expect(opened.question?.kind).toBe('year')
  expect(opened.question?.detail).toContain('1952')
  expect(opened.criteria).toEqual({})
  const narrowed = act(inventory, {
    searchId,
    revision: 2,
    type: 'refine',
    criteria: { maxPrice: 1e6 },
  }).result
  expect(narrowed.offset).toBe(0)
  expect(narrowed.state.activeTab).toBe('13')
  expect(narrowed.selected?.conflicts.length).toBeGreaterThan(0)
  for (const change of [
    { type: 'close', id: '13' },
    { type: 'select', id: '0' },
    { type: 'refine', criteria: { minYear: 1960 } },
  ] as const) {
    expect(() => act(inventory, { searchId, revision: 2, ...change })).toThrow(/changed/)
  }
  act(inventory, { type: 'back', searchId, revision: 3 })
  const resumed = act(inventory, { searchId, type: 'sync' }).result
  expect(resumed.offset).toBe(12)
  expect(resumed.state).toMatchObject({ activeTab: '13', selected: '13', open: ['13'] })
  expect(resumed.criteria).toEqual({})
  const fresh = act(inventory, { type: 'results' }).result
  expect(fresh.open).toEqual([])
  expect(fresh.selected).toBeUndefined()
  expect(fresh.offset).toBe(0)
})
