import { expect, test } from 'vitest'
import { analyze } from '../analytics/engine'
import { planSchema } from '../analytics/plan'
import { challenge } from '../eval/challenge'
import { cases, sales } from '../eval/cases'
import { score } from '../eval/score'

test('the 100 prompts cover 20 intents with held-out phrasing', () => {
  expect(cases).toHaveLength(20)
  const prompts = cases.flatMap((c) => c.questions)
  expect(new Set(prompts).size).toBe(100)
  expect(cases.every((c) => c.questions.length === 5)).toBe(true)
})

test('the separate challenge has twenty new questions', () => {
  expect(challenge).toHaveLength(20)
  expect(new Set([...cases, ...challenge].flatMap((c) => c.questions)).size).toBe(120)
})

for (const c of [...cases, ...challenge]) {
  test(c.questions[0], () => {
    if (c.expected === 'unsupported' || c.expected === 'needs_clarification') {
      expect(score(c, { status: c.expected, plan: null })).toBe('pass')
      expect(score(c, { status: 'ok', plan: { operation: 'count' } })).toBe('wrong_status')
    } else {
      const plan = planSchema.parse(c.plan)
      expect(analyze(sales, plan).rows).toEqual(c.expected)
      expect(score(c, { status: 'ok', plan })).toBe('pass')
    }
  })
}

test('an executable answer can still be wrong', () => {
  const c = cases.find((c) => c.plan?.operation === 'median')!
  expect(score(c, { status: 'ok', plan: { operation: 'count' } })).toBe('wrong_result')
  expect(score(c, { status: 'ok', plan: { operation: 'query' } })).toBe('invalid_plan')
  expect(score(c, { status: 'unsupported', plan: null })).toBe('wrong_status')
})

test('the planner rejects unbounded, irrelevant or executable input', () => {
  for (const invalid of [
    { operation: 'median' },
    { operation: 'sum', metric: 'price', sql: 'SELECT 1' },
    { operation: 'min', metric: 'price', groupBy: 'city; SELECT 1' },
    { operation: 'rank', metric: 'beds', limit: -1 },
    { operation: 'percentile', metric: 'sqft', percentile: 101 },
    { operation: 'percentile', metric: 'sqft' },
    { operation: 'max', metric: 'year', direction: 'desc' },
  ])
    expect(planSchema.safeParse(invalid).success).toBe(false)
})

test('the median averages the central pair while nearest rank takes the lower at p50', () => {
  const pair = sales.slice(0, 2)
  const prices = pair.map((sale) => sale.price!).sort((a, b) => a - b)
  expect(prices[0]).not.toBe(prices[1])
  expect(analyze(pair, { operation: 'median', metric: 'price' }).rows[0].value).toBe(
    (prices[0] + prices[1]) / 2,
  )
  expect(analyze(pair, { operation: 'percentile', metric: 'price', percentile: 50 }).rows[0].value).toBe(
    prices[0],
  )
  expect(analyze(pair, { operation: 'percentile', metric: 'price', percentile: 0 }).rows[0].value).toBe(
    prices[0],
  )
})

test('the right rows from the wrong calculation do not pass', () => {
  const c = cases.find((c) => c.plan?.operation === 'max')!
  // Both cities have fewer than ten construction years, so p99 happens to be the maximum.
  expect(score(c, { status: 'ok', plan: { ...c.plan, operation: 'percentile', percentile: 99 } })).toBe(
    'coincidental_result',
  )
})

test('empty and incomplete groups keep missing evidence separate from zero', () => {
  expect(analyze([], { operation: 'count' }).rows).toEqual([{ group: null, value: 0 }])
  const missing = sales.map((s) => ({ ...s, sqft: 0 }))
  expect(analyze(missing, { operation: 'mean', metric: 'pricePerSqft', groupBy: 'type' })).toMatchObject({
    rows: [],
    measured: 0,
  })
  expect(analyze(sales, { operation: 'min', metric: 'freewayMiles' })).toMatchObject({
    rows: [{ group: null, value: 0 }],
    measured: 5,
  })
})
