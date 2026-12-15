import type { Criteria, Home, Match, Result, SearchState } from '../contract'

// Only use volunteered feedback about home attributes. Never infer requirements from views.
export function suggest(state: SearchState, saved: Match[], homes: Map<string, Home>) {
  const suggestions: NonNullable<Result['suggestions']> = []
  const occupied = new Set(Object.keys({ ...state.base, ...state.temporary, ...state.preferences }))
  function offer(label: string, preferences: Criteria) {
    const key = Object.keys(preferences)[0]
    if (occupied.has(key) || state.skipped?.includes(label)) return
    occupied.add(key)
    suggestions.push({ label, action: { type: 'refine', preferences, skip: label } })
  }

  for (const id of state.dismissed.toReversed()) {
    const reason = state.dismissalReasons?.[id]?.trim().toLowerCase()
    const home = homes.get(id)
    if (!reason || !home) continue
    if (/^too (expensive|pricey)\b/.test(reason) && home.price && home.priceType !== 'unknown') {
      const limit = (Math.ceil(home.price / 10_000) - 1) * 10_000
      if (limit > 0) offer('Prefer prices up to $' + limit.toLocaleString('en-US') + '?', { maxPrice: limit })
    }
    if (/^too small\b/.test(reason) && home.sqft) {
      const minSqft = (Math.floor(home.sqft / 100) + 1) * 100
      offer('Prefer at least ' + minSqft.toLocaleString('en-US') + ' sq ft?', { minSqft })
    }
    if (/^too close to (the )?(freeway|highway)\b/.test(reason) && home.freewayMiles != null) {
      const minFreewayMiles = (Math.floor(home.freewayMiles * 4) + 1) / 4
      offer('Prefer at least ' + minFreewayMiles + ' mi from freeways?', { minFreewayMiles })
    }
  }

  if (saved.length >= 2) {
    const { city, type } = saved[0].home
    if (saved.every((m) => m.home.city === city))
      offer('All your saves are in ' + city + '. Prioritize it?', { cities: [city] })
    if (type && saved.every((m) => m.home.type === type))
      offer('All your saves share a home type. Prioritize ' + type.toLowerCase() + ' homes?', {
        keywords: [type],
      })
  }
  return suggestions
}
