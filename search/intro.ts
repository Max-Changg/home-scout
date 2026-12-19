import type { Action, Result } from '../contract'
import { outsideCoverage } from '../coverage'
import type { ChatQuestion } from './questions'

// Intros happen once, before the map. An answer or a skip uses one of two turns.
export type IntroStep = 'budget' | 'beds' | 'memory'
export type Intro = { answered: IntroStep[]; current: IntroStep; offerLink?: boolean }
export function introSteps(
  previous: Intro | undefined,
  action: Action,
  view?: 'start' | 'dashboard' | 'question',
) {
  if (!previous) return view === 'start' ? [] : undefined
  if (view === 'dashboard' || action.skip === 'intro:show') return
  const { answered, current } = previous
  if (action.type === 'back') return answered.slice(0, -1)
  if (action.type === 'sync') return answered
  if (action.type !== 'refine') return
  if (action.skip === 'intro:' + current || action.criteria || action.preferences)
    return [...answered, current]
  return answered
}

function broadSearch({ criteria, matches, state }: Result) {
  const profile = { ...state.preferences, ...criteria }
  if (!criteria.cities?.length || outsideCoverage(criteria).length || state.inferred.length) return false
  const constraints = Object.keys(profile).filter(
    (key) => !['cities', 'states', 'priceType', 'maxMiles', 'weights'].includes(key),
  )
  return constraints.length < 2 && matches.filter((m) => !m.unknown.length).length > 24
}

export function starterQuestion(
  result: Result,
  answered: IntroStep[],
  recall?: () => ChatQuestion | undefined,
): ChatQuestion | undefined {
  if (answered.length >= 2 || !broadSearch(result)) return
  if (!answered.length) {
    const memory = recall?.()
    if (memory) return memory
  }
  const { state, criteria, matches } = result
  const profile = { ...state.preferences, ...criteria }
  const homes = matches.filter((m) => !m.unknown.length).map((m) => m.home)
  const area = criteria.cities!.join(' and ')
  const detail = homes.length.toLocaleString('en-US') + ' matching sales in ' + area + '.'
  if (profile.maxPrice == null && !profile.budget && !answered.includes('budget')) {
    const prices = homes
      .flatMap((h) => (h.priceType === 'sold' && h.price != null ? [h.price] : []))
      .sort((a, b) => a - b)
    if (!prices.length) return
    // Round local quartiles up to a legible cap, then count against the actual prices.
    const caps = [
      ...new Set(
        [0.25, 0.5, 0.75].map((q) => Math.ceil(prices[Math.floor(q * prices.length)] / 50000) * 50000),
      ),
    ]
    const options = caps
      .map((n) => ({
        label: n >= 1e6 ? '$' + n / 1e6 + 'M' : '$' + n / 1000 + 'K',
        count: prices.filter((p) => p <= n).length,
      }))
      .filter((o) => o.count && o.count < homes.length)
    if (options.length)
      return {
        key: 'intro:budget',
        kind: 'budget',
        title: 'What’s your budget?',
        detail,
        multiple: false,
        options,
      }
  }
  if (profile.minBeds == null && !answered.includes('beds')) {
    const options = [1, 2, 3, 4, 5]
      .map((n) => ({
        label: n + '+',
        count: homes.filter((h) => h.beds != null && h.beds >= n).length,
      }))
      .filter((o, i, all) => o.count && o.count < homes.length && o.count !== all[i - 1]?.count)
    if (options.length)
      return {
        key: 'intro:beds',
        kind: 'beds',
        title: 'How many bedrooms do you need?',
        detail,
        multiple: false,
        options,
      }
  }
}
