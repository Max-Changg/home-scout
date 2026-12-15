import { miles } from '../search'
import type { Home, Place } from '../contract'

// One park page can document several activities, and distinct courts can share a label.
export function placesFor(home: Home, near?: string) {
  const key = near?.trim().toLowerCase()
  const unique = new Map<string, Place & { miles: number }>()
  for (const place of home.places) {
    if (key && place.kind.toLowerCase() !== key && !place.name.toLowerCase().includes(key)) continue
    const distance = miles(home, place)
    if (!key && distance > 3) continue
    if (!unique.has(place.source)) unique.set(place.source, { ...place, miles: distance })
  }
  return Array.from(unique.values()).sort((a, b) => a.miles - b.miles)
}
