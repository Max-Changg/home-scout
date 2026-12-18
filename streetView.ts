import { z } from 'zod'
import type { Home } from './contract'

const panorama = z.object({
  status: z.literal('OK'),
  pano_id: z.string().min(1),
  location: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  date: z.string().optional(),
})
const radius = 50
type Point = Pick<Home, 'lat' | 'lng'>

// Local east/north offsets are sufficient over a single street.
export function aim(home: Point, camera: Point) {
  const north = home.lat - camera.lat
  const east = (home.lng - camera.lng) * Math.cos((camera.lat * Math.PI) / 180)
  const meters = Math.hypot(east, north) * 111320
  if (meters > radius || meters < 1) return null
  return Math.round((Math.atan2(east, north) * 180) / Math.PI + 360) % 360
}

export async function lookup(
  home: Point,
  key: string,
  savedId?: string,
): Promise<{ pano: string; heading: number; date?: string } | null> {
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
  if (data.status === 'ZERO_RESULTS' || data.status === 'NOT_FOUND') return savedId ? lookup(home, key) : null
  if (data.status !== 'OK') throw Error('Street View metadata failed: ' + data.status)
  const { pano_id, location, date } = panorama.parse(data)
  const heading = aim(home, location)
  if (heading === null) return null
  return { pano: pano_id, heading, date }
}

export async function streetView(home: Home, savedId?: string) {
  const { STREET_VIEW_METADATA_KEY: key, STREET_VIEW_EMBED_KEY: embed } = process.env
  if (!key || !embed) return { error: 'Street View is not configured for this demo.' }
  try {
    const view = await lookup(home, key, savedId)
    if (!view) return { error: 'No nearby street view could be aimed at this home.' }
    const params = new URLSearchParams({ key: embed, pano: view.pano, heading: String(view.heading) })
    return { url: 'https://www.google.com/maps/embed/v1/streetview?' + params, date: view.date }
  } catch {
    return { error: 'Street View is temporarily unavailable. Try again later.' }
  }
}
