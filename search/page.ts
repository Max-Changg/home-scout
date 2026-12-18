import type { Bounds, Match, Pin, Result } from '../contract'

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

// Repartition when the buyer narrows the map. Identical coordinates remain a
// single selectable building with a paged list of its individual sales.
function groupPins(matches: Match[], bounds: Bounds): Pin[] {
  // Split the widest region at its geographic midpoint. Child boxes are
  // disjoint even on the split line, so opening a box reproduces its count.
  const region = (items: Match[], box = extent(items)) => {
    const width = (box.east - box.west) * Math.cos(((box.north + box.south) * Math.PI) / 360)
    const height = box.north - box.south
    return { items, box, span: Math.max(width, height), horizontal: width > height }
  }
  const regions = [region(matches, bounds)]
  const limit = matches.length <= 12 ? matches.length : 6
  while (regions.length < limit) {
    regions.sort((a, b) => b.span - a.span)
    const { items, box, span, horizontal } = regions[0]
    if (!span) break
    const axis = horizontal ? 'lng' : 'lat'
    const lo = horizontal ? box.west : box.south
    const hi = horizontal ? box.east : box.north
    const mid = (lo + hi) / 2
    const left: Match[] = [],
      right: Match[] = []
    for (const item of items) (item.home[axis] <= mid ? left : right).push(item)
    if (!right.length) break
    regions.splice(0, 1, region(left), region(right))
  }
  return regions.map(({ items: group, box }) => {
    const { home, unknown } = group[0]
    const { id, price, address, lat, lng } = home
    if (group.length === 1)
      return { lat, lng, id, price, address, preview: group, count: 1, unknown: !!unknown.length }

    return {
      lat: (box.south + box.north) / 2,
      lng: (box.east + box.west) / 2,
      count: group.length,
      bounds: box,
      // Only send a few nearby rows per group, even on a region-wide search.
      preview: group.slice(0, 4),
    }
  })
}

export function pageResult(result: Result, requested: number): Result {
  const all = result.matches
  const size = 12
  const offset = Math.min(
    Math.floor(requested / size) * size,
    Math.floor(Math.max(0, all.length - 1) / size) * size,
  )
  const matches = all.slice(offset, offset + size)
  const selected = all.find((m) => m.home.id === result.state.selected)
  if (selected && !matches.includes(selected)) matches.push(selected)
  const box = all.length ? extent(all) : undefined
  return {
    ...result,
    offset,
    matches,
    total: all.length,
    confirmed: all.filter((m) => !m.unknown.length).length,
    extent: box,
    pins: box ? groupPins(all, box) : [],
  }
}
