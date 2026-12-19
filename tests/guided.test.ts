import { expect, test } from 'vitest'
import { nextPrompt, promptAction, questions } from '../widget/guided/questions'
import type { Result } from '../contract'

const result: Result = {
  matches: [],
  open: [],
  compared: [],
  saved: [],
  alternatives: [],
  comparison: [],
  criteria: {},
  state: {
    base: {},
    preferences: {},
    inferred: [],
    saved: [],
    open: [],
    viewed: [],
    dismissed: [],
    mode: 'results',
    revision: 1,
  },
}

test('skips completed, skipped and already preferred topics while respecting chat context', () => {
  const search = {
    ...result,
    criteria: { near: 'tennis', minBeds: 3 },
    state: { ...result.state, preferences: { maxPrice: 2000000 }, skipped: ['cities'] },
  }
  expect(nextPrompt(search)?.key).toBe('maxMiles')
  expect(nextPrompt({ ...search, state: { ...search.state, skipped: ['cities', 'maxMiles'] } })?.key).toBe(
    'roadRange',
  )
})

test('both place pickers offer every mapped amenity and accept all eight together', () => {
  const kinds = ['school', 'supermarket', 'park', 'pool', 'trail', 'playground', 'tennis', 'pickleball']
  const prompts = questions(result)
  const single = prompts.find((q) => q.key === 'near')!
  const multi = prompts.find((q) => q.key === 'proximity')!
  expect(single.choices).toEqual(kinds)
  expect(multi.choices).toEqual(kinds)
  for (const near of kinds) {
    expect(promptAction(single, [near], false, result)).toMatchObject({ criteria: { near } })
  }
  expect(promptAction(multi, kinds, false, result)).toMatchObject({
    criteria: { proximity: kinds.map((near) => ({ near })) },
  })
})

test('a multi-place preference keeps existing radii and discounts duplicates', () => {
  const search = {
    ...result,
    state: { ...result.state, preferences: { proximity: [{ near: 'park', maxMiles: 0.5 }] } },
  }
  const prompt = questions(search).find((q) => q.key === 'proximity')!
  expect(promptAction(prompt, ['park', 'tennis', 'Tennis'], true, search)).toEqual({
    type: 'refine',
    skip: 'proximity',
    remove: ['proximity'],
    preferences: { proximity: [{ near: 'park', maxMiles: 0.5 }, { near: 'tennis' }] },
  })
})

test('accepts custom price shorthand and prevents invalid answers', () => {
  const price = questions(result).find((q) => q.key === 'maxPrice')!
  expect(promptAction(price, ['$1.82m'], false, result)?.criteria).toEqual({ maxPrice: 1820000 })
  expect(promptAction(price, ['$1,820,000'], false, result)?.criteria).toEqual({ maxPrice: 1820000 })
  expect(promptAction(price, ['-1'], false, result)).toBeUndefined()
  expect(promptAction(price, [''], false, result)).toBeUndefined()
})

test('multiple destinations keep identical marker and link order by source', async () => {
  const { destinationsFor, matchingPlaces } = await import('../widget/places')
  const place = { name: 'Town park', lat: 37, lng: -122, source: 'park', kind: 'park' }
  const home = {
    ...place,
    places: [place, { ...place, kind: 'tennis' }, { ...place, source: 'shop', kind: 'supermarket' }],
    id: 'a',
    city: 'City',
    state: 'CA',
    address: '1 Main',
    price: null,
    priceType: 'unknown',
    date: '',
    beds: null,
    baths: null,
    sqft: null,
  } as const
  const targets = destinationsFor(
    { near: 'Supermarket' },
    { proximity: [{ near: 'Tennis' }, { near: 'Park' }] },
  )
  expect(matchingPlaces({ ...home, places: [...home.places] }, targets).map((p) => p.source)).toEqual([
    'shop',
    'park',
  ])
})

test('selecting sort options gives them equal weight even with a previous ranking', () => {
  const search = { ...result, state: { ...result.state, preferences: { weights: { maxPrice: 5 } } } }
  const q = questions(search).find((q) => q.key === 'weights')!
  expect(promptAction(q, ['maxPrice', 'minSqft'], true, search)?.preferences).toEqual({
    weights: { maxPrice: 1, minSqft: 1 },
  })
})
test('a custom priority preserves existing preferred features', () => {
  const search = { ...result, state: { ...result.state, preferences: { keywords: ['Deck'] } } }
  const q = questions(search).find((q) => q.key === 'weights')!
  expect(promptAction(q, ['minYear', 'Townhouse'], true, search)?.preferences).toEqual({
    weights: { minYear: 1, keywords: 1 },
    keywords: ['Deck', 'Townhouse'],
  })
})
test('a custom priority leaves required features alone', () => {
  const search = { ...result, criteria: { keywords: ['Deck'] } }
  const q = questions(search).find((q) => q.key === 'weights')!
  expect(promptAction(q, ['Townhouse'], true, search)?.remove).toEqual(['weights'])
})

test('offers priorities once after the user answers contextual questions', () => {
  const search = {
    ...result,
    criteria: { maxPrice: 2000000, minBeds: 3, cities: ['San Jose'], proximity: [{ near: 'park' }] },
    state: { ...result.state, preferences: { minFreewayMiles: 1 }, skipped: ['minFreewayMiles'] },
  }
  expect(nextPrompt(search)?.key).toBe('weights')
  expect(nextPrompt({ ...search, state: { ...search.state, skipped: ['weights'] } })).toBeUndefined()
})
