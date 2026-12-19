import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from 'vitest'
import { decodeSnapshot } from '../ingestion/snapshot'
import { act, analysisScope, currentRevision } from '../session'
import { buyerStore } from '../buyerStore'
import type { Buyer } from '../search/memory'
import type { Criteria } from '../contract'

const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
const pa = { cities: ['Palo Alto'] }
const mv = { cities: ['Mountain View'] }
const filters = { maxPrice: 2e6, minBeds: 2, minBaths: 2 }
const start = (buyer: Buyer, criteria: Criteria) => act(homes, { type: 'refine', criteria }, 'start', buyer)

test('cross-chat shortlist and city filters survive restart without merging accounts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scout-test-'))
  const path = join(dir, 'test.sqlite')
  let store = buyerStore(path)
  try {
    const buyer = store.forBuyer('buyer1')
    const { searchId, result } = start(buyer, { ...pa, ...filters })
    const id = result.matches[0].home.id
    act(homes, { searchId, type: 'save', revision: 1, id }, undefined, buyer)
    store.close()
    store = buyerStore(path)
    const returning = store.forBuyer('buyer1')
    const first = start(returning, pa)
    expect(first.result.criteria).toEqual(pa)
    expect(first.result.question?.memory).toEqual({ city: 'Palo Alto', filters, sameArea: true })
    expect(first.result.saved[0].home.id).toBe(id)
    const foreign = store.forBuyer('buyer2')
    expect(start(foreign, pa).result.question?.kind).toBe('budget')
    for (const other of [foreign, undefined]) {
      expect(currentRevision(searchId, other?.owner)).toBeUndefined()
      expect(() => act(homes, { type: 'sync', searchId }, undefined, other)).toThrow('expired')
      expect(() => analysisScope(homes, { searchId, revision: 2 }, other)).toThrow('expired')
    }
    const second = start(returning, { ...mv, maxPrice: 2.5e6 })
    expect(second.result.question?.memory).toEqual({
      city: 'Palo Alto',
      filters: { minBeds: 2, minBaths: 2 },
      sameArea: false,
    })
    const restored = act(
      homes,
      {
        type: 'refine',
        searchId: second.searchId,
        revision: 1,
        criteria: second.result.question?.memory?.filters,
        skip: 'intro:show',
      },
      undefined,
      returning,
    )
    expect(restored.openDashboard).toBe(true)
    expect(restored.result.criteria).toEqual({ ...mv, ...filters, maxPrice: 2.5e6 })
    expect(returning.areas).toHaveLength(2)
    expect(start(returning, pa).result.question?.memory?.filters).toEqual(filters)
    act(homes, { type: 'unsave', id, searchId: second.searchId, revision: 2 }, undefined, returning)
    expect(store.forBuyer('buyer1').saved).toEqual([])
  } finally {
    store.close()
    rmSync(dir, { recursive: true })
  }
})
test('no silent reuse, zero-match, inferred, private or out-of-coverage memories', () => {
  const store = buyerStore(':memory:')
  try {
    const buyer = store.forBuyer('buyer')
    start(buyer, { ...mv, maxPrice: 2e6, minBeds: 2 })
    const first = start(buyer, pa)
    const fresh = act(
      homes,
      { type: 'refine', searchId: first.searchId, revision: 1, skip: 'intro:memory' },
      undefined,
      buyer,
    )
    expect(fresh.result.criteria).toEqual(pa)
    expect(fresh.result.question?.kind).toBe('budget')
    expect(buyer.areas).toHaveLength(1)
    expect(start(buyer, { cities: ['Truckee'] }).result.question?.memory).toBeUndefined()
    expect(start(buyer, { ...pa, ...filters }).result.question?.memory).toBeUndefined()
    start(buyer, { ...pa, maxPrice: 1, minBeds: 8 })
    expect(start(buyer, pa).result.question?.memory?.filters).toEqual(filters)
    buyer.commit({ areas: [{ city: 'Sunnyvale', filters: { maxPrice: 1000 } }] })
    expect(start(buyer, pa).result.question?.kind).toBe('budget')
    act(
      homes,
      {
        type: 'refine',
        criteria: { ...pa, ...filters, anchor: { name: 'Private', lat: 37.44, lng: -122.14 }, maxMiles: 50 },
        inferred: ['Private'],
      },
      'dashboard',
      buyer,
    )
    expect(JSON.stringify(buyer.areas)).not.toMatch(/Private|anchor|maxMiles/)
  } finally {
    store.close()
  }
})

test('keeps a confirmed budget even when the buyer skips bedrooms', () => {
  const store = buyerStore(':memory:')
  try {
    const buyer = store.forBuyer('buyer')
    const first = start(buyer, pa)
    act(
      homes,
      { searchId: first.searchId, revision: 1, type: 'refine', criteria: { maxPrice: 2e6 } },
      undefined,
      buyer,
    )
    act(
      homes,
      { searchId: first.searchId, revision: 2, type: 'refine', skip: 'intro:beds' },
      undefined,
      buyer,
    )
    expect(start(buyer, pa).result.question?.memory?.filters).toEqual({ maxPrice: 2e6 })
  } finally {
    store.close()
  }
})

test('changes to the shortlist notify other dashboards for this buyer only', () => {
  const store = buyerStore(':memory:')
  try {
    const me = () => store.forBuyer('shared')
    const one = start(me(), { ...pa, ...filters })
    const two = start(me(), { ...mv, minBeds: 2, minBaths: 2 })
    const other = start(store.forBuyer('different'), pa)
    const id = one.result.matches[0].home.id
    act(homes, { searchId: one.searchId, revision: 1, type: 'save', id }, undefined, me())
    expect(currentRevision(two.searchId, 'shared')).toBe(2)
    expect(currentRevision(other.searchId, 'different')).toBe(1)
    const updated = act(homes, { searchId: two.searchId, type: 'sync' }, undefined, me())
    expect(updated.result.saved.map((m) => m.home.id)).toEqual([id])
    expect(updated.result.criteria).toEqual(two.result.criteria)
    act(homes, { searchId: two.searchId, revision: 2, type: 'unsave', id }, undefined, me())
    expect(currentRevision(one.searchId, 'shared')).toBe(3)
    expect(act(homes, { searchId: one.searchId, type: 'sync' }, undefined, me()).result.saved).toEqual([])
  } finally {
    store.close()
  }
})

test('a confirmed zero HOA cap survives a fresh search and yields to a new cap', () => {
  const store = buyerStore(':memory:')
  try {
    const buyer = store.forBuyer('hoa')
    const sample = homes
      .filter((home) => home.city === 'Palo Alto')
      .slice(0, 50)
      .map((home, i) => ({ ...home, features: { monthly: i === 0 ? 0 : 400 } }))
    const ask = (criteria: Criteria) => act(sample, { type: 'refine', criteria }, 'start', buyer)
    ask({ ...pa, maxMonthlyHoa: 0 })
    expect(ask(pa).result.question?.memory?.filters).toEqual({ maxMonthlyHoa: 0 })
    expect(ask({ ...pa, maxMonthlyHoa: 500 }).result.question?.memory).toBeUndefined()
  } finally {
    store.close()
  }
})
