import { z } from 'zod'
import type { Home } from './contract'

const panorama = z.object({
  status: z.literal('OK'),
  pano_id: z.string().min(1),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  date: z.string().optional(),
})
const closeRadius = 50
const nearbyRadius = 150
type Point = Pick<Home, 'lat' | 'lng'>

// Local east/north offsets are sufficient over a single street.
export function aim(home: Point, camera: Point, radius = closeRadius) {
  const north = home.lat - camera.lat
  const east = (home.lng - camera.lng) * Math.cos((camera.lat * Math.PI) / 180)
  const meters = Math.hypot(east, north) * 111320
  if (meters > radius || meters < 1) return null
  const heading = Math.round((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
  return { heading, distanceMeters: Math.round(meters) }
}

export async function lookup(home: Point, key: string, savedId?: string) {
  if (savedId) {
    const saved = await findView(home, key, closeRadius, savedId)
    if (saved) return saved
  }
  return (await findView(home, key, closeRadius)) ?? findView(home, key, nearbyRadius)
}

async function findView(home: Point, key: string, radius: number, savedId?: string) {
  const params = new URLSearchParams({ key })
  if (savedId) params.set('pano', savedId)
  else {
    params.set('location', home.lat + ',' + home.lng)
    params.set('radius', String(radius))
    params.set('source', 'outdoor')
  }
  const response = await fetch('https://maps.googleapis.com/maps/api/streetview/metadata?' + params, {
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw Error('Street View metadata HTTP ' + response.status)
  const data = await response.json()
  if (data.status === 'ZERO_RESULTS' || data.status === 'NOT_FOUND') return null
  if (data.status !== 'OK') throw Error('Street View metadata failed: ' + data.status)
  const { pano_id, location, date } = panorama.parse(data)
  const camera = aim(home, location, radius)
  return camera && { pano: pano_id, ...camera, date }
}

export async function streetView(home: Home, savedId?: string) {
  const { STREET_VIEW_METADATA_KEY: key, STREET_VIEW_EMBED_KEY: embed } = process.env
  if (!key || !embed) return { error: 'Street View is not configured for this demo.' }
  try {
    const view = await lookup(home, key, savedId)
    if (!view) return { unavailable: true, error: 'Street View unavailable within 150 m.' }
    const params = new URLSearchParams({ key: embed, pano: view.pano, heading: String(view.heading) })
    return {
      url: 'https://www.google.com/maps/embed/v1/streetview?' + params,
      date: view.date,
      distanceMeters: view.distanceMeters,
    }
  } catch {
    return { error: 'Street View is temporarily unavailable. Try again later.' }
  }
}
