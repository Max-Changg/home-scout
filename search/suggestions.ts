import type { Criteria, Match, Result, SearchState } from '../contract'

// Use shared attributes of saved homes. Never infer requirements from views.
export function suggest(state: SearchState, saved: Match[]) {
  const suggestions: NonNullable<Result['suggestions']> = []
  const occupied = new Set(Object.keys({ ...state.base, ...state.temporary, ...state.preferences }))
  for (const key of state.skipped ?? []) occupied.add(key)
  const excluded = [state.base, state.preferences, state.temporary].flatMap((c) => c?.excludeTypes ?? [])
  function offer(label: string, preferences: Criteria) {
    const keys = Object.keys(preferences)
    if (keys.some((key) => occupied.has(key)) || state.skipped?.includes(label)) return
    keys.forEach((key) => occupied.add(key))
    suggestions.push({ label, action: { type: 'refine', preferences, skip: label } })
  }

  if (saved.length >= 2) {
    const { city, type, year } = saved[0].home
    if (year && !state.skipped?.includes('minYear') && !state.skipped?.includes('maxYear')) {
      const decade = Math.floor(year / 10) * 10
      if (saved.every(({ home }) => home.year && home.year >= decade && home.year <= decade + 9))
        offer('All your saves were built in the ' + decade + 's. Prefer that decade?', {
          minYear: decade,
          maxYear: decade + 9,
        })
    }
    if (saved.every((m) => m.home.city === city))
      offer('All your saves are in ' + city + '. Prioritize it?', { cities: [city] })
    if (type && !excluded.includes(type) && saved.every((m) => m.home.type === type))
      offer('All your saves share a home type. Prioritize ' + type.toLowerCase() + ' homes?', {
        keywords: [type],
      })
  }
  return suggestions
}
