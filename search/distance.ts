import type { Place } from '../contract'

type Point = Pick<Place, 'lat' | 'lng'>

export function miles(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lng - b.lng) * rad) / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)))
}
