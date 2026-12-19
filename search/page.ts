import type { Bounds, Match, Place, Result } from '../contract'
import { matchesDestination } from './destinations'
import { miles } from './distance'

// Deduplicate across the entire map window before stripping off-page place arrays.
function mapPlaces(window: Match[], result: Result) {
  const filters = [result.criteria, result.state.preferences].flatMap((c) => [
    ...(c.near ? [{ near: c.near, maxMiles: c.maxMiles }] : []),
    ...(c.proximity ?? []),
    ...(c.anyProximity ?? []),
  ])
  if (!filters.length) return
  const places = new Map<string, Place>()
  for (const { home } of window) {
    for (const place of home.places) {
      if (places.has(place.source)) continue
      if (filters.some(({ near, maxMiles }) =>
        matchesDestination(place, near) && (maxMiles == null || miles(home, place) <= maxMiles)
      )) places.set(place.source, place)
    }
  }
  return [...places.values()]
}

function extent(matches: Match[]): Bounds {
  const { lat, lng } = matches[0].home
  const bounds = { south: lat, north: lat, west: lng, east: lng }
  for (const { home } of matches) {
    bounds.west = Math.min(bounds.west, home.lng)
    bounds.east = Math.max(bounds.east, home.lng)
    bounds.south = Math.min(bounds.south, home.lat)
    bounds.north = Math.max(bounds.north, home.lat)
  }
  return bounds
}

export function pageResult(result: Result, requested: number): Result {
  const all = result.matches
  // Number the final order once, before paging. Tracked homes reference these same matches.
  all.forEach((match, i) => {
    match.number = i + 1
  })
  const size = 12
  const offset = Math.min(
    Math.floor(requested / size) * size,
    Math.floor(Math.max(0, all.length - 1) / size) * size,
  )
  const matches = all.slice(offset, offset + size)
  const selected = all.find((m) => m.home.id === result.state.selected)
  if (selected && !matches.includes(selected)) matches.push(selected)
  // Four list pages share a map. Send enough to open any pin immediately,
  // leaving the larger place arrays to the detailed response on selection.
  const windowSize = 4 * size
  const start = Math.floor(offset / windowSize) * windowSize
  const window = all.slice(start, start + windowSize)
  const mapExtras = window
    .filter((m) => !matches.includes(m))
    .map((m) => ({ ...m, home: { ...m.home, places: [] } }))
  return {
    ...result,
    offset,
    matches,
    total: all.length,
    confirmed: all.filter((m) => !m.unknown.length).length,
    extent: window.length ? extent(window) : undefined,
    mapExtras,
    mapPlaces: all.length > size ? mapPlaces(window, result) : undefined,
  }
}
