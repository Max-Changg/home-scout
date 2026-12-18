import type { Place, RoadRange } from '../contract'

// Shared boundaries belong to the farther band. The last band includes 5 miles.
export function roadRangeFor(miles?: number | null): RoadRange | undefined {
  if (miles == null || miles < 0 || miles > 5) return
  return miles < 1 ? '0-1' : miles < 2 ? '1-2' : '2-5'
}

export function roadLabel(range: RoadRange) {
  return range.replace('-', '–') + ' mi'
}

type Point = Pick<Place, 'lat' | 'lng'>

export function miles(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lng - b.lng) * rad) / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)))
}
