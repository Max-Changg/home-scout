import schools from '../ingestion/schools.json' with { type: 'json' }
import { miles } from './distance'
import { schoolKind } from './destinations'
import type { Home, Place } from '../contract'

export const schoolNames = new Set(schools.map((school) => school.name.toLowerCase()))

// Keep just the closest campus of each level. Explicitly named schools are
// resolved separately so a closer campus cannot mask a requested destination.
const cache = new WeakMap<Home, Place[]>()
function nearestSchools(home: Home) {
  const cached = cache.get(home)
  if (cached) return cached
  const nearest = new Map<string, { place: Place; distance: number }>()
  for (const place of schools) {
    if (Math.abs(home.lat - place.lat) > 0.05 || Math.abs(home.lng - place.lng) > 0.06) continue
    const distance = miles(home, place)
    if (distance <= 3 && distance < (nearest.get(place.kind)?.distance ?? Infinity))
      nearest.set(place.kind, { place, distance })
  }
  const result = Array.from(nearest.values(), (item) => item.place)
  cache.set(home, result)
  return result
}
export function withSchools(homes: Home[], names: Set<string | undefined>) {
  const levels = [...names].some((n) => n && schoolKind(n))
  const named = schools.filter((p) => names.has(p.name.toLowerCase()))
  if (!levels && !named.length) return homes
  return homes.map((home) => ({
    ...home,
    places: [...home.places, ...(levels ? nearestSchools(home) : []), ...named],
  }))
}
