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
