import { describe, expect, it } from 'vitest'
import type { Action, Home, Place, Result } from '../contract'
import { search } from '../search/index'

// A small synthetic neighborhood isolates the effects of a single changed priority.
const source = 'https://example.org/fixture'
const court: Place = { kind: 'tennis', name: 'Oak Courts', lat: 37, lng: -122, source }
const grocery: Place = { kind: 'supermarket', name: 'Valley Market', lat: 37.02, lng: -122, source }
const base: Home = {
  id: 'oak',
  address: '1 Oak St',
  city: 'Palo Alto',
  state: 'CA',
  lat: 37.001,
  lng: -122,
  priceType: 'sold',
  price: 1_950_000,
  date: '2026-06-01',
  type: 'Single family',
  beds: 3,
  baths: 2,
  sqft: 1700,
  year: 1985,
  downstairs: true,
  freewayMiles: 0.25,
  places: [court, grocery],
  source,
}
const homes: Home[] = [
  base,
  {
    ...base,
    id: 'elm',
    address: '5 Elm St',
    price: 1_800_000,
    lat: 37.01,
    sqft: 1650,
    freewayMiles: 1.3,
    date: '2026-04-01',
    downstairs: null,
  },
  {
    ...base,
    id: 'ash',
    address: '2 Ash Ct',
    price: 2_150_000,
    lat: 37.019,
    sqft: 1900,
    freewayMiles: 0.8,
    date: '2026-05-01',
    downstairs: false,
  },
  {
    ...base,
    id: 'pine',
    address: '3 Pine Way',
    city: 'Mountain View',
    lat: 37.03,
    beds: 2,
    sqft: 1050,
    type: 'Condo',
    price: 1_200_000,
    year: 2001,
    freewayMiles: 1.5,
    places: [grocery],
  },
  {
    ...base,
    id: 'bay',
    address: '4 Bay Ave',
    city: 'Mountain View',
    lat: 37.05,
    beds: 4,
    sqft: 2300,
    type: 'Townhouse',
    price: 1_990_000,
    year: 2012,
    freewayMiles: 1.9,
    downstairs: null,
  },
]
const run = (...actions: Action[]) =>
  actions.reduce<Result | undefined>((previous, action) => search(homes, previous?.state, action), undefined)!
const ids = (result: Result) => result.matches.map((m) => m.home.id)

describe('Revising a search over multiple turns', () => {
  it('corrects a city and keeps the existing price and space requirements', () => {
    const result = run(
      { type: 'refine', criteria: { maxPrice: 2e6, minBeds: 3, cities: ['Palo Alto'] } },
      { type: 'refine', criteria: { cities: ['Mountain View'] } },
    )
    expect(ids(result)).toEqual(['bay'])
  })
  it('lets a buyer change a must-have to a preference without losing it', () => {
    const result = run(
      { type: 'refine', criteria: { minYear: 2000, minBeds: 3 } },
      { type: 'refine', remove: ['minYear'], preferences: { minYear: 2000 } },
    )
    expect(ids(result)[0]).toEqual('bay')
    expect(ids(result)).toHaveLength(4)
    expect(result.state.base).toEqual({ minBeds: 3 })
  })
  it('keeps a saved property after city changes and reports the conflict', () => {
    const result = run(
      { type: 'save', id: 'oak' },
      { type: 'refine', criteria: { cities: ['Mountain View'] } },
    )
    expect(ids(result)).not.toContain('oak')
    expect(result.saved[0].conflicts).toContain('Palo Alto')
  })
  it('remembers the selected record after a ranking change', () => {
    const result = run({ type: 'select', id: 'elm' }, { type: 'refine', preferences: { near: 'tennis' } })
    expect(result.state.selected).toBe('elm')
    expect(ids(result)[0]).toBe('oak')
  })
  it('aborts a temporary radius experiment even after another exploratory turn', () => {
    const result = run(
      { type: 'refine', criteria: { maxPrice: 2e6 } },
      { type: 'explore', criteria: { near: 'tennis', maxMiles: 0.4 } },
      { type: 'explore', criteria: { minBeds: 4 } },
      { type: 'back' },
    )
    expect(result.criteria).toEqual({ maxPrice: 2e6 })
    expect(ids(result)).toHaveLength(4)
  })
  it('keeps intent and a shortlist through twenty turns, including a budget correction', () => {
    const result = run(
      { type: 'refine', criteria: { maxPrice: 1_850_000 } },
      { type: 'refine', criteria: { minBeds: 3 } },
      { type: 'select', id: 'elm' },
      { type: 'save', id: 'elm' },
      { type: 'explore', criteria: { maxPrice: 2_200_000 } },
      { type: 'select', id: 'ash' },
      { type: 'save', id: 'ash' },
      { type: 'compare', scope: 'saved' },
      { type: 'back' },
      { type: 'refine', criteria: { maxPrice: 2_000_000 } },
      { type: 'dismiss', id: 'ash' },
      { type: 'restore', id: 'ash' },
      { type: 'refine', preferences: { near: 'tennis' } },
      { type: 'select', id: 'oak' },
      { type: 'save', id: 'oak' },
      { type: 'unsave', id: 'ash' },
      { type: 'saved' },
      { type: 'explore', criteria: { downstairs: true } },
      { type: 'back' },
      { type: 'compare', scope: 'saved' },
    )
    expect(result.state).toMatchObject({
      revision: 20,
      mode: 'compare',
      viewed: ['elm', 'ash', 'oak'],
      saved: ['elm', 'oak'],
      base: { maxPrice: 2e6, minBeds: 3 },
      preferences: { near: 'tennis' },
    })
    expect(result.criteria).toEqual({ maxPrice: 2e6, minBeds: 3 })
    expect(ids(result)).toEqual(['oak', 'elm', 'bay'])
  })
})

describe('Combining geography with other priorities', () => {
  const proximity = [
    { near: 'tennis courts', maxMiles: 0.9 },
    { near: 'grocery stores', maxMiles: 0.9 },
  ]
  it('requires BOTH the tennis court and the grocery store within their radii', () => {
    const result = run({ type: 'refine', criteria: { proximity, minBeds: 3 } })
    expect(ids(result)).toEqual(['elm'])
    expect(result.matches[0].reasons.join(' ')).toMatch(/Valley Market.*Oak Courts/)
  })
  it('combines the legacy anchor and a separate amenity cutoff', () => {
    const result = run({
      type: 'refine',
      criteria: {
        anchor: { name: 'Office', lat: 37.02, lng: -122 },
        maxMiles: 0.8,
        proximity: [{ near: 'tennis', maxMiles: 1 }],
        minBeds: 3,
      },
    })
    expect(ids(result)).toEqual(['elm'])
  })
  it('preserves the grocery criterion while testing a shorter walk to tennis', () => {
    const initial = run({ type: 'refine', criteria: { proximity, minBeds: 3 } })
    const trial = search(homes, initial.state, {
      type: 'explore',
      criteria: {
        proximity: [{ near: 'tennis', maxMiles: 0.2 }, proximity[1]],
      },
    })
    expect(trial.matches).toHaveLength(0)
    expect(search(homes, trial.state, { type: 'back' }).criteria).toEqual(initial.criteria)
  })
  it('keeps a missing amenity unverified while prioritizing confirmed amenities', () => {
    const result = run({
      type: 'refine',
      criteria: { proximity: [{ near: 'tennis' }, { near: 'supermarket' }] },
    })
    expect(result.matches.at(-1)).toMatchObject({ home: { id: 'pine' }, unknown: ['Distance to tennis'] })
    expect(result.recommendations?.map((r) => r.id)).not.toContain('pine')
  })
  it('uses distance preferences without eliminating the homes outside the radius', () => {
    const result = run({ type: 'refine', preferences: { proximity } })
    expect(result.matches).toHaveLength(5)
    expect(ids(result)[0]).toBe('elm')
  })
  it('compares the two distances for the exact saved pair', () => {
    const result = run(
      { type: 'save', id: 'pine' },
      { type: 'save', id: 'oak' },
      { type: 'refine', criteria: { proximity } },
      { type: 'compare', scope: 'saved' },
    )
    expect(result.comparison.find((row) => row.label.startsWith('tennis'))?.values[0]).toBe('Unknown')
    expect(result.comparison.find((row) => row.label.startsWith('supermarket'))?.values[1]).toContain(
      'Valley Market',
    )
  })
  it('applies the visible map bounds inclusively and removes only map limits', () => {
    const result = run({
      type: 'refine',
      criteria: { minBeds: 3, bounds: { south: 37.01, north: 37.019, east: -122, west: -122.01 } },
    })
    expect(ids(result)).toEqual(['elm', 'ash'])
    expect(ids(search(homes, result.state, { type: 'refine', remove: ['bounds'] })).sort()).toEqual([
      'ash',
      'bay',
      'elm',
      'oak',
    ])
  })
})

describe('Finding similar homes', () => {
  it('uses the reference ID, excludes the original and explains similarity', () => {
    const result = run({ type: 'refine', criteria: { similarTo: 'oak' } })
    expect(ids(result)[0]).toBe('elm')
    expect(ids(result)).not.toContain('oak')
    expect(result.matches[0].reasons.join(' ')).toContain('1 Oak St')
  })
  it('keeps the price ceiling while looking for a cheaper alternative', () => {
    const result = run({ type: 'refine', criteria: { similarTo: 'ash', maxPrice: 1_900_000 } })
    expect(ids(result)).toEqual(['elm', 'pine'])
  })
  it('does not substitute an unrelated home when a reference disappears', () => {
    expect(() => run({ type: 'refine', criteria: { similarTo: 'retired' } })).toThrow(/reference|unknown/i)
  })
})

describe('Reviewing recommendations and area trends', () => {
  it('highlights distinct verified homes at the head of the results, with a measured tradeoff', () => {
    const result = run({ type: 'refine', criteria: { maxPrice: 2e6 }, preferences: { minFreewayMiles: 1 } })
    const picks = result.recommendations!
    expect(picks.map((p) => p.id)).toEqual(ids(result).slice(0, 3))
    expect(new Set(picks.map((p) => p.id)).size).toBe(3)
    expect(picks[0].reason).toContain('1.3 mi from a highway')
    expect(picks.slice(1).some((p) => /less|more|larger|smaller|closer|farther/.test(p.reason))).toBe(true)
  })
  it('keeps nearest first when the buyer asks for tennis proximity', () => {
    const result = run({ type: 'refine', criteria: { near: 'tennis' } })
    expect(result.recommendations?.map((p) => p.id)).toEqual(['oak', 'elm', 'ash'])
    expect(result.recommendations?.[0].reason).toContain('Oak Courts')
  })
  it('offers no recommendations when a required floor plan is unverified', () => {
    const result = run({
      type: 'refine',
      criteria: { cities: ['Mountain View'], downstairs: true, minBeds: 4 },
    })
    expect(result.matches[0].unknown).toHaveLength(1)
    expect(result.recommendations).toEqual([])
    expect(result.areas).toEqual([])
  })
  it('compares medians across cities within the actual search', () => {
    const result = run({ type: 'refine', criteria: { maxPrice: 2e6 } })
    expect(result.areas?.find((a) => a.city === 'Palo Alto')).toEqual({
      city: 'Palo Alto',
      count: 2,
      medianPrice: 1_875_000,
      medianSqft: 1675,
      medianPricePerSqft: (1950000 / 1700 + 1800000 / 1650) / 2,
      medianFreewayMiles: 0.775,
      amenities: [],
    })
    expect(result.areas?.find((a) => a.city === 'Mountain View')?.count).toBe(2)
  })
  it('does not mix assessed values and asking prices into historic sale medians', () => {
    const result = search(
      [base, { ...homes[1], priceType: 'assessed' }, { ...homes[2], priceType: 'asking' }],
      undefined,
      { type: 'results' },
    )
    expect(result.areas?.[0].medianPrice).toBe(base.price)
  })
  it('shows at most three nearby earlier sales and the signed price difference', () => {
    const result = run({ type: 'select', id: 'oak' })
    expect(result.comps?.map((c) => c.home.id).sort()).toEqual(['ash', 'elm'])
    expect(result.comps?.find((c) => c.home.id === 'elm')?.difference).toBe(-150_000)
    expect(result.comps?.find((c) => c.home.id === 'ash')?.difference).toBe(200_000)
  })
  it('ignores non-sales, future sales, stale sales and unsuitable home sizes in comps', () => {
    const variants: Partial<Home>[] = [
      { priceType: 'asking' },
      { date: '2026-07-01' },
      { date: '2018-06-05' },
      { sqft: 400 },
      { lat: 38 },
      { price: null },
      { type: 'Townhouse' },
    ]
    const result = search(
      [base, ...variants.map((v, i) => ({ ...homes[1], id: String(i), ...v }))],
      undefined,
      { type: 'select', id: 'oak' },
    )
    expect(result.comps).toEqual([])
  })
  it('finds nearby comparable sales even when they are outside the current budget', () => {
    const result = run({ type: 'refine', criteria: { maxPrice: 2e6 } }, { type: 'select', id: 'oak' })
    expect(ids(result)).not.toContain('ash')
    expect(result.comps?.some((c) => c.home.id === 'ash')).toBe(true)
  })
})

describe('Learning only with confirmation', () => {
  it('proposes a common home type after two saves and keeps rankings unchanged until accepted', () => {
    const first = run({ type: 'results' })
    const result = run({ type: 'save', id: 'oak' }, { type: 'save', id: 'elm' })
    const suggestion = result.suggestions?.find((s) => s.action.preferences?.keywords)
    expect(suggestion?.action.preferences?.keywords).toEqual(['Single family'])
    expect(ids(result)).toEqual(ids(first))
    expect(result.state.preferences).toEqual({})
    const accepted = search(homes, result.state, suggestion!.action)
    expect(accepted.state.preferences.keywords).toEqual(['Single family'])
    expect(accepted.matches).toHaveLength(5)
    expect(ids(accepted).slice(0, 3).sort()).toEqual(['ash', 'elm', 'oak'])
  })
  it('does not overwrite a buyer’s explicitly stated preference', () => {
    const result = run(
      { type: 'refine', preferences: { cities: ['Mountain View'] } },
      { type: 'save', id: 'oak' },
      { type: 'save', id: 'elm' },
    )
    expect(result.suggestions?.some((s) => s.action.preferences?.cities)).toBe(false)
    expect(result.state.preferences.cities).toEqual(['Mountain View'])
  })
  it('keeps a volunteered reason until undo and offers a freeway preference', () => {
    const result = run({ type: 'dismiss', id: 'oak', reason: 'Too close to freeway' })
    expect(result.state.dismissalReasons?.oak).toBe('Too close to freeway')
    expect(result.suggestions?.[0].action.preferences?.minFreewayMiles).toBeGreaterThan(0.25)
    expect(result.state.preferences).toEqual({})
    const restored = search(homes, result.state, { type: 'restore', id: 'oak' })
    expect(restored.state.dismissalReasons?.oak).toBeUndefined()
    expect(restored.suggestions).toEqual([])
  })
  it('suggests more space after an explicit size concern and forgets it on re-save', () => {
    const result = run({ type: 'dismiss', id: 'pine', reason: 'Too small' })
    expect(result.suggestions?.[0].action.preferences?.minSqft).toBeGreaterThan(1050)
    const saved = search(homes, result.state, { type: 'save', id: 'pine' })
    expect(saved.state.dismissalReasons?.pine).toBeUndefined()
  })
  it('keeps a skipped price suggestion hidden after a later refinement', () => {
    const result = run({ type: 'dismiss', id: 'ash', reason: 'Too expensive' })
    const label = result.suggestions?.[0].label
    expect(result.suggestions?.[0].action.preferences?.maxPrice).toBeLessThan(2_150_000)
    const skipped = search(homes, result.state, { type: 'refine', skip: label })
    const updated = search(homes, skipped.state, { type: 'refine', criteria: { minBeds: 2 } })
    expect(updated.state.skipped).toContain(label)
    expect(updated.suggestions).toEqual([])
  })
  it('skips a question without cancelling the current temporary budget', () => {
    const result = run(
      { type: 'refine', criteria: { maxPrice: 1_800_000 } },
      { type: 'explore', criteria: { maxPrice: 2e6 } },
      { type: 'refine', skip: 'minBeds' },
      { type: 'refine', skip: 'minBeds' },
    )
    expect(result.state.skipped).toEqual(['minBeds'])
    expect(result.criteria.maxPrice).toBe(2e6)
    expect(search(homes, result.state, { type: 'back' }).criteria.maxPrice).toBe(1_800_000)
  })
  it('keeps unrecognized dismissal text without manufacturing a criterion', () => {
    const result = run({ type: 'dismiss', id: 'ash', reason: 'The fireplace looks strange' })
    expect(result.suggestions).toEqual([])
    expect(result.state.dismissalReasons?.ash).toBe('The fireplace looks strange')
    const reset = search(homes, result.state, { type: 'reset' })
    expect(reset.state.dismissalReasons).toBeUndefined()
    expect(reset.state.dismissed).toEqual([])
  })
})

describe('Testing one tradeoff at a time', () => {
  it('starts around the middle of a broad price range, with useful nearby tradeoffs', () => {
    const market = [
      350000, 1200000, 1400000, 1500000, 1650000, 1700000, 1750000, 1800000, 1900000, 2100000, 5100000,
    ].map((price, i) => ({
      ...base,
      id: String(i),
      price,
      sqft: 1000 + i * 180,
    }))
    const result = search(market, undefined, { type: 'results' })
    const picks = result.matches.slice(0, 3).map((m) => m.home)
    expect(picks[0].price).toBe(1700000)
    expect(picks[1].price).toBeLessThan(1700000)
    expect(picks[2].sqft).toBeGreaterThan(picks[0].sqft!)
    expect(picks.every((h) => h.price! >= 1275000 && h.price! <= 2125000)).toBe(true)
  })
  it('relaxes one nearby requirement while preserving the other', () => {
    const start = run({
      type: 'refine',
      criteria: {
        minBeds: 3,
        proximity: [
          { near: 'tennis', maxMiles: 0.2 },
          { near: 'supermarket', maxMiles: 0.2 },
        ],
      },
    })
    expect(start.matches).toHaveLength(0)
    expect(start.alternatives).toHaveLength(2)
    for (const alt of start.alternatives) {
      const changed = search(homes, start.state, alt.action)
      expect(changed.criteria.proximity).toHaveLength(1)
      expect(changed.matches).toHaveLength(1)
      expect(alt.count).toBe(1)
    }
  })
  it('shows a concrete budget alternative even with existing matches', () => {
    const start = run({ type: 'refine', criteria: { maxPrice: 1_800_000, minBeds: 3 } })
    const alt = start.alternatives.find((a) => a.action.criteria?.maxPrice)
    expect(alt?.count).toBe(2)
    const changed = search(homes, start.state, alt!.action)
    expect(ids(changed).sort()).toEqual(['elm', 'oak'])
    expect(search(homes, changed.state, { type: 'back' }).criteria).toEqual(start.criteria)
  })
  it('never inflates a relaxation by counting the reference home as an alternative', () => {
    const start = run({ type: 'refine', criteria: { maxPrice: 500_000, similarTo: 'elm' } })
    expect(start.alternatives.length).toBeGreaterThan(0)
    for (const alt of start.alternatives) {
      const changed = search(homes, start.state, alt.action)
      expect(changed.matches.filter((m) => !m.unknown.length)).toHaveLength(alt.count)
    }
  })
})

describe('Property tabs and comparisons', () => {
  it('previews without opening, reuses open tabs and keeps saves independent of closing', () => {
    const preview = run({ type: 'select', id: 'oak' })
    expect(preview.state.selected).toBe('oak')
    expect(preview.state.activeTab).toBeUndefined()
    expect(preview.open).toEqual([])
    const changed = run(
      { type: 'open', id: 'oak' },
      { type: 'save', id: 'oak' },
      { type: 'open', id: 'elm' },
      { type: 'open', id: 'oak' },
      { type: 'refine', criteria: { maxPrice: 1_850_000 } },
    )
    expect(changed.state).toMatchObject({ activeTab: 'oak', selected: 'oak', open: ['oak', 'elm'] })
    expect(changed.selected?.conflicts.length).toBeGreaterThan(0)
    expect(ids(changed)).not.toContain('oak')
    const closed = search(homes, changed.state, { type: 'close', id: 'oak' })
    expect(closed.state.open).toEqual(['elm'])
    expect(closed.state.saved).toEqual(['oak'])
    expect(closed.state.activeTab).not.toBe('oak')
  })

  it('waits for a comparison choice, then compares only the requested homes in order', () => {
    const choice = run(
      { type: 'open', id: 'elm' },
      { type: 'open', id: 'oak' },
      { type: 'save', id: 'pine' },
      { type: 'save', id: 'bay' },
      { type: 'compare' },
    )
    expect(choice.compared).toEqual([])
    expect(choice.comparison).toEqual([])
    for (const [action, expected] of [
      [{ type: 'compare', scope: 'open' }, ['elm', 'oak']],
      [{ type: 'compare', scope: 'saved' }, ['pine', 'bay']],
      [{ type: 'compare', scope: 'choose', ids: ['bay', 'elm', 'ash'] }, ['bay', 'elm', 'ash']],
    ] as [Action, string[]][]) {
      const result = search(homes, choice.state, action)
      expect(result.compared.map((m) => m.home.id)).toEqual(expected)
      expect(result.comparison.length).toBeGreaterThan(0)
      expect(result.comparison.every((row) => row.values.length === expected.length)).toBe(true)
      expect(result.state.saved).toEqual(['pine', 'bay'])
    }
  })
})

describe('Comparable sales require a current subject and a distinct address', () => {
  it('keeps the active home and its comps after changing areas, even when unsaved', () => {
    const selected = run({ type: 'select', id: 'oak' })
    const refine: Action = { type: 'refine', criteria: { cities: ['Mountain View'] } }
    const updated = search(homes, selected.state, refine)
    expect(ids(updated)).not.toContain('oak')
    expect(updated.selected?.home.id).toBe('oak')
    expect(updated.selected?.conflicts).toContain('Palo Alto')
    expect(updated.comps?.length).toBe(2)
    const saved = search(homes, selected.state, { type: 'save', id: 'oak' })
    expect(search(homes, saved.state, refine).comps?.length).toBe(2)
  })
  it('normalizes duplicate addresses while retaining sales for different units', () => {
    const subjects = [
      { ...base, address: '755 Homer Ave' },
      { ...base, id: 'duplicate', address: ' 755 HOMER   Ave. ', city: 'Palo    Alto' },
      { ...homes[1], address: '755 Homer Ave Unit 2' },
      { ...homes[1], id: 'copy', address: '755 Homer Ave #2' },
      { ...homes[2], address: '755 Homer Ave Unit 3' },
    ]
    const result = search(subjects, undefined, { type: 'select', id: 'oak' })
    expect(result.comps?.map((c) => c.home.id)).toEqual(['elm', 'ash'])
  })
})

it('never excludes a reference home when similarity is a soft preference', () => {
  const result = run({ type: 'refine', preferences: { similarTo: 'oak' } })
  expect(ids(result).sort()).toEqual(homes.map((h) => h.id).sort())
  expect(result.matches.every((m) => m.unknown.length === 0)).toBe(true)
})

it('shows both required and preferred places in side-by-side comparisons', () => {
  const result = run(
    { type: 'save', id: 'oak' },
    { type: 'save', id: 'elm' },
    {
      type: 'refine',
      criteria: { proximity: [{ near: 'tennis' }] },
      preferences: { proximity: [{ near: 'supermarket' }] },
    },
    { type: 'compare', scope: 'saved' },
  )
  const rows = result.comparison.map((row) => row.label)
  expect(rows).toContain('tennis (straight line)')
  expect(rows).toContain('supermarket (straight line)')
})
