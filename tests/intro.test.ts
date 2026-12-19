import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { decodeSnapshot } from '../ingestion/snapshot'
import { act } from '../session'
import { answerQuestion } from '../search/questions'
const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
const criteria = { cities: ['Palo Alto'] }
test('broad searches ask at most twice and get real counts from the entire area', () => {
  const { searchId, result } = act(homes, { type: 'refine', criteria }, 'start')
  const q = result.question!
  expect(q.key).toBe('intro:budget')
  const first = act(homes, { ...answerQuestion(result, q, [q.options[0].label])!, searchId, revision: 1 })
  expect(first.result.confirmed).toBe(q.options[0].count)
  expect(first.result.question?.key).toBe('intro:beds')
  expect(act(homes, { type: 'sync', searchId }, 'question').result.question?.key).toBe('intro:beds')
  expect(act(homes, { type: 'refine', searchId, revision: 2, skip: 'intro:beds' }).openDashboard).toBe(true)
})
test('specific requests, small result sets, direct browsing and unsupported markets bypass the intro', () => {
  for (const c of [
    { ...criteria, minBeds: 2, maxPrice: 2e6 },
    { ...criteria, maxPrice: 100000 },
    { cities: ['Truckee'] },
  ]) {
    expect(act(homes, { type: 'refine', criteria: c }, 'start').result.question?.key ?? '').not.toMatch(
      /^intro:/,
    )
  }
  expect(act(homes, { type: 'refine', criteria }, 'dashboard').result.question?.key ?? '').not.toMatch(
    /^intro:/,
  )
})

test('undo stays in chat and a skipped topic stays dismissed after the handoff', () => {
  const { searchId } = act(homes, { type: 'refine', criteria }, 'start')
  act(homes, { searchId, revision: 1, type: 'refine', criteria: { maxPrice: 2e6 } })
  const undo = act(homes, { searchId, revision: 2, type: 'back' })
  expect(undo.openDashboard).toBeUndefined()
  expect(undo.result.question?.kind).toBe('budget')
  act(homes, { searchId, revision: 3, type: 'refine', skip: 'intro:budget' })
  const shown = act(homes, { searchId, revision: 4, type: 'refine', skip: 'intro:beds' })
  expect(shown.openDashboard).toBe(true)
  expect(shown.result.question?.kind).not.toMatch(/budget|beds/)
})
