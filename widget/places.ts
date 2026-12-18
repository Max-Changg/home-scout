import { matchesDestination } from '../search/destinations'
import { miles } from '../search/distance'
import type { Criteria, Home, Place } from '../contract'

// One park page can document several activities, and distinct courts can share a label.
export function placesFor(home: Home, near?: string) {
  const key = near?.trim().toLowerCase()
  const unique = new Map<string, Place & { miles: number }>()
  for (const place of home.places) {
    if (key && !matchesDestination(place, key)) continue
    const distance = miles(home, place)
    if (!key && distance > 3) continue
    if (!unique.has(place.source)) unique.set(place.source, { ...place, miles: distance })
  }
  return Array.from(unique.values()).sort((a, b) => a.miles - b.miles)
}

// Keep numbered pins and their supporting links in the same order.
export function destinationsFor(criteria: Criteria, preferences: Criteria) {
  const names = [criteria, preferences].flatMap((c) => [
    c.near,
    ...[...(c.proximity ?? []), ...(c.anyProximity ?? [])].map((p) => p.near),
  ])
  return [...new Set(names.filter((name): name is string => !!name))]
}

export function matchingPlaces(home: Home, destinations: string[]) {
  if (!destinations.length) return placesFor(home)
  const places = destinations.flatMap((name) => placesFor(home, name))
  return [...new Map(places.map((place) => [place.source, place])).values()]
}
