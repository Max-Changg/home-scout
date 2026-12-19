import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { decodeSnapshot } from '../ingestion/snapshot'
import type { Criteria, Home } from '../contract'
import { search } from '../search/index'
import { answerQuestion, nextQuestion } from '../search/questions'
import { act } from '../session'
import { nextPrompt } from '../widget/guided/questions'

const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
const court = { kind: 'tennis', name: 'Court', source: 'https://example.org', lat: 37, lng: -122 }
const store = { ...court, kind: 'supermarket', name: 'Market', lat: 37.01 }
const base: Home = {
  ...homes[0],
  id: 'a',
  address: '1 Main',
  beds: 3,
  price: 2e6,
  type: 'Condo',
  sqft: 1500,
  lat: 37,
  lng: -122,
  places: [court, store],
}
const sample = [
  base,
  { ...base, id: 'b', type: 'Single family', price: 2.3e6, beds: 4, lat: 37.01, sqft: 1800 },
  { ...base, id: 'c', price: 2.2e6, beds: 3, lat: 37.005, sqft: 2000 },
]
const budget = { target: 2e6, ceiling: 2.3e6, minBeds: 4 }
const anyProximity = [
  { near: 'tennis', maxMiles: 0.2 },
  { near: 'groceries', maxMiles: 0.2 },
]
const find = (criteria: Criteria, preferences: Criteria = {}, data: Home[] = sample) =>
  search(data, undefined, { type: 'refine', criteria, preferences })
const ids = (result: ReturnType<typeof find>) =>
  result.matches.filter((m) => !m.unknown.length).map((m) => m.home.id)

it('reproduces the verified South Bay stretch count without duplicate homes', () => {
  const { result } = act(homes, {
    type: 'refine',
    criteria: { budget, minBeds: 3, proximity: anyProximity.map((p) => ({ ...p, maxMiles: 0.5 })) },
  })
  expect(result.confirmed).toBe(1940)
  const rows = find(
    { budget, minBeds: 3, proximity: anyProximity.map((p) => ({ ...p, maxMiles: 0.5 })) },
    {},
    homes,
  )
  expect(new Set(ids(rows)).size).toBe(1940)
})
it('understands no condos without interpreting unfamiliar negatives as exclusions', () => {
  expect(ids(find({ keywords: ['no condos'] }, {}, homes))).toHaveLength(
    homes.filter((h) => h.type !== 'Condo').length,
  )
  expect(ids(find({ keywords: ['no basement'] }))).toEqual([])
})
it('combines exclusions with other criteria and preserves missing evidence', () => {
  const result = find({ excludeTypes: ['condominiums'] }, {}, [
    ...sample,
    { ...base, id: 'd', type: undefined },
  ])
  expect(ids(result)).toEqual(['b'])
  expect(result.matches.at(-1)?.unknown.length).toBe(1)
})
it('keeps a dismissal unanswered until the budget materially changes the matches', () => {
  const inventory = [...sample, { ...base, id: 'd', type: 'Townhouse' }]
  const initial = find({ maxPrice: 2.5e6 }, {}, inventory)
  const question = nextQuestion(initial)!
  expect(question.kind).toBe('condo')
  const skipped = search(inventory, initial.state, { type: 'refine', skip: question.key })
  expect(skipped.criteria).toEqual(initial.criteria)
  expect(nextQuestion(skipped)?.kind).not.toBe('condo')
  const saved = search(inventory, skipped.state, { type: 'save', id: 'a' })
  expect(nextQuestion(saved)?.kind).not.toBe('condo')
  const same = search(inventory, saved.state, { type: 'refine', criteria: { maxPrice: 2_500_001 } })
  expect(ids(same)).toEqual(ids(saved))
  expect(nextQuestion(same)?.kind).not.toBe('condo')
  const cheaper = search(inventory, same.state, { type: 'refine', criteria: { maxPrice: 2e6 } })
  expect(nextQuestion(cheaper)?.kind).toBe('condo')
})
it('excludes condos on No and keeps that exclusion when dismissing or combining alternatives', () => {
  const inventory = [...sample, { ...base, id: 'd', type: 'Townhouse' }]
  const initial = find({}, {}, inventory)
  const no = answerQuestion(initial, nextQuestion(initial)!, ['No'])!
  const excluded = search(inventory, initial.state, no)
  expect(excluded.criteria.excludeTypes).toEqual(['Condo'])
  expect(ids(excluded).sort()).toEqual(['b', 'd'])
  const followUp = nextQuestion(excluded)!
  expect(followUp.kind).toBe('types')
  const skipped = search(inventory, excluded.state, { type: 'refine', skip: followUp.key })
  expect(skipped.criteria).toEqual(excluded.criteria)
  expect(nextQuestion(skipped)?.kind).not.toBe('types')
  const both = answerQuestion(excluded, followUp, ['Single family', 'Townhouse'])!
  const applied = search(inventory, excluded.state, both)
  expect(ids(applied).sort()).toEqual(['b', 'd'])
  expect(applied.criteria.excludeTypes).toEqual(['Condo'])
  expect(search(inventory, applied.state, { type: 'back' }).criteria).toEqual(excluded.criteria)
})
it('accepts a lower price without knowing bedrooms and flags higher unverified ones', () => {
  const result = find(
    { budget },
    {},
    sample.map((home) => ({ ...home, beds: null })),
  )
  expect(ids(result)).toEqual(['a'])
  expect(result.matches[1].unknown.length).toBe(1)
})
it('does not pass a missing sales price off as below the target', () => {
  expect(ids(find({ budget }, {}, [{ ...base, price: null }]))).toEqual([])
})
it('respects a flexible ceiling and ranks the target first', () => {
  const result = find({ budget: { target: 2e6, ceiling: 2.2e6 } }, {}, sample.toReversed())
  expect(ids(result)).toEqual(['a', 'c'])
  expect(result.matches[1].reasons.join(' ')).toMatch(/above|stretch/i)
})
it('changes an existing budget and restores it after a trial', () => {
  const initial = find({ maxPrice: 2e6, minBeds: 3 })
  const trial = search(sample, initial.state, { type: 'explore', criteria: { budget } })
  expect(trial.criteria.maxPrice).toBeUndefined()
  expect(ids(trial)).toEqual(['a', 'b'])
  expect(search(sample, trial.state, { type: 'back' }).criteria).toEqual(initial.criteria)
  expect(
    search(sample, find({ budget }).state, { type: 'refine', criteria: { maxPrice: 1e6 } }).criteria.budget,
  ).toBeUndefined()
})
it('does not ask for a budget after a conditional budget', () => {
  expect(nextPrompt(find({ budget }))?.key).toBe('minBeds')
})
it('distinguishes OR places from AND and suppresses duplicate matches', () => {
  expect(ids(find({ anyProximity }))).toEqual(['a', 'b'])
  expect(ids(find({ proximity: anyProximity }))).toEqual([])
  expect(ids(find({ anyProximity: anyProximity.map((p) => ({ ...p, maxMiles: 1 })) })).sort()).toEqual([
    'a',
    'b',
    'c',
  ])
})
it('verifies one qualifying place, leaves an unknown alternative unresolved and rejects two distant ones', () => {
  const result = find({ anyProximity }, {}, [
    ...sample.map((h) => ({ ...h, places: [court] })),
    { ...sample[2], id: 'd' },
  ])
  expect(ids(result)).toEqual(['a'])
  expect(result.matches.map((m) => m.home.id).sort()).toEqual(['a', 'b', 'c'])
})
it('weights a preference without changing hard eligibility', () => {
  const preferences = { minBeds: 4, keywords: ['Condo'] }
  expect(ids(find({ minBeds: 3 }, { ...preferences, weights: { minBeds: 4 } }))).toEqual(['b', 'a', 'c'])
  expect(ids(find({ minBeds: 3 }, { ...preferences, weights: { keywords: 4 } }))).toEqual(['a', 'c', 'b'])
})
it('compares price and floor area against the exact reference ID', () => {
  expect(ids(find({ relativeTo: { id: 'b', minSavings: 100000, minExtraSqft: 200 } }))).toEqual(['c'])
  expect(() => find({ relativeTo: { id: 'missing', minSavings: 1 } })).toThrow()
})
it('flags unlike price bases and missing floor area as unverified', () => {
  const result = find({ relativeTo: { id: 'b', minSavings: 1, minExtraSqft: 1 } }, {}, [
    sample[1],
    { ...base, priceType: 'assessed', sqft: null },
  ])
  expect(ids(result)).toEqual([])
  expect(result.matches[0].unknown.length).toBeGreaterThan(0)
})
it('rejects malformed conditions at the tool boundary', () => {
  for (const criteria of [
    { budget: { target: 2, ceiling: 1 } },
    { budget: { ...budget, minBeds: 3.5 } },
    { relativeTo: { id: 'b' } },
    { anyProximity: [] },
  ])
    expect(() => act(sample, { type: 'refine', criteria })).toThrow()
  expect(() => act(sample, { type: 'refine', preferences: { weights: { minBeds: 6 } } })).toThrow()
})
it('reports repeatable single-change counts with compound filters', () => {
  const result = find({ anyProximity, budget, excludeTypes: ['Condo'] })
  expect(ids(result)).toEqual(['b'])
  expect(result.alternatives.length).toBeGreaterThan(0)
  for (const alt of result.alternatives)
    expect(ids(search(sample, result.state, alt.action))).toHaveLength(alt.count)
})

it('honors broad price and space priorities even without thresholds', () => {
  expect(ids(find({}, { weights: { minSqft: 3 } }))).toEqual(['c', 'b', 'a'])
  expect(ids(find({}, { weights: { maxPrice: 4 } }))).toEqual(['a', 'c', 'b'])
})
it('honors one preference weight for a matched threshold rather than adding it twice', () => {
  const result = find({}, { minSqft: 1800, weights: { minSqft: 3 } })
  expect(ids(result)).toEqual(['b', 'c', 'a'])
})

it('canonicalizes duplicate excluded home types and repeated OR destinations', () => {
  const result = find({
    excludeTypes: ['Condos', 'condominium'],
    anyProximity: [
      { near: 'Groceries', maxMiles: 1 },
      { near: 'supermarket', maxMiles: 1 },
    ],
  })
  expect(result.criteria.excludeTypes).toEqual(['Condo'])
  expect(result.criteria.anyProximity).toHaveLength(1)
})
it('applies an OR requirement alongside all required places without weakening either', () => {
  const result = find({ proximity: [{ near: 'tennis', maxMiles: 0.2 }], anyProximity })
  expect(ids(result)).toEqual(['a'])
})
it('routes OR destinations through the named-place catalog at the tool boundary', () => {
  const result = act(sample, {
    type: 'refine',
    criteria: { anyProximity: [{ near: 'Rinconada Park', maxMiles: 80 }] },
  })
  expect(result.result.confirmed).toBe(3)
})
it('prohibits weights in hard criteria and conflicting budget instructions', () => {
  expect(() => act(sample, { type: 'refine', criteria: { weights: { minBeds: 3 } } })).toThrow()
  expect(() => act(sample, { type: 'refine', criteria: { budget, maxPrice: 2e6 } })).toThrow()
})

it('applies custom lifestyle answers only on confirmation and preserves existing places', () => {
  const criteria = { maxPrice: 2e6, proximity: [{ near: 'school', maxMiles: 1 }] }
  const { result, searchId } = act(sample, {
    type: 'refine',
    criteria: { ...criteria, keywords: ['low-noise'] },
  })
  expect(result.criteria).toEqual(criteria)
  expect(answerQuestion(result, result.question!, ['-1'])).toBeUndefined()
  const custom = answerQuestion(result, result.question!, ['0.75 miles'])!
  const next = act(sample, {
    ...custom,
    searchId,
    revision: result.state.revision,
    criteria: { ...custom.criteria, keywords: ['walkable'] },
  }).result
  expect(next.criteria).toEqual({ ...criteria, minFreewayMiles: 0.75 })
  expect(next.question?.kind).toBe('walkable')
  const park = answerQuestion(next, next.question!, ['Tennis court'])!
  const last = act(sample, { ...park, searchId, revision: next.state.revision }).result
  expect(last.criteria.proximity).toEqual([...criteria.proximity, { near: 'tennis', maxMiles: 0.5 }])
  expect(last.state.inferred).toEqual([])
})

it('applies nearby choices once, preserving named places and tighter limits', () => {
  const proximity = [
    { near: 'school', maxMiles: 0.5 },
    { near: 'school', maxMiles: 0.5 },
    { near: 'tennis', maxMiles: 0.25 },
    { near: 'Court', maxMiles: 1 },
  ]
  const { result } = act(sample, { type: 'refine', criteria: { keywords: ['walkable'], proximity } })
  const question = result.question!
  expect(question.multiple).toBe(true)
  const answer = answerQuestion(result, question, ['Schools', 'Tennis', 'Groceries', 'Parks'])!
  expect(answer.criteria?.proximity).toEqual([
    proximity[2], proximity[3], proximity[0],
    { near: 'supermarket', maxMiles: 0.5 },
    { near: 'park', maxMiles: 0.5 },
  ])
  expect(answerQuestion(result, question, ['Tennis'])?.criteria?.proximity).toEqual(proximity.slice(2))
})

it('keeps road ranges distinct at shared boundaries and leaves unknown distances unverified', () => {
  const inventory = [0, 0.999, 1, 1.999, 2, 5, 5.001, null].map((freewayMiles, i) => ({
    ...base,
    id: String(i),
    freewayMiles,
  }))
  const { result } = act(inventory, { type: 'refine', criteria: { keywords: ['quiet neighborhood'] } })
  const q = result.question!
  expect(q.options.map((o) => o.label)).toEqual(['0–1 mi', '1–2 mi', '2–5 mi'])
  for (const [i, { label }] of q.options.entries()) {
    const action = answerQuestion(result, q, [label])!
    const next = act(inventory, action).result
    expect(ids(next)).toEqual([String(2 * i), String(2 * i + 1)])
    expect(next.matches.find((m) => m.home.id === '7')?.unknown).toHaveLength(1)
  }
})

it('restores legacy nearby filters once and keeps distinct distances', () => {
  const school = { near: 'school', maxMiles: 0.5 }
  const store = { near: 'supermarket', maxMiles: 0.5 }
  const filters = { maxPrice: 2e6, minBeds: 2, proximity: [school, store, school] }
  const buyer = { owner: 'fixture', saved: [], areas: [{ city: 'Palo Alto', filters }], commit() {} }
  const cities = ['Cupertino']
  const { result } = act(homes, { type: 'refine', criteria: { cities } }, 'start', buyer)
  expect(result.question?.memory?.filters.proximity).toEqual([school, store])
  expect(filters.proximity).toHaveLength(3)
  const restored = act(homes, { type: 'refine', criteria: { cities, ...filters } })
  expect(restored.result.state.base.proximity).toEqual([school, store])
  const farther = { near: 'school', maxMiles: 1 }
  const criteria = { proximity: [school, { ...school, near: 'Schools' }, farther] }
  expect(act(homes, { type: 'refine', criteria }).result.criteria.proximity).toEqual([school, farther])
})
