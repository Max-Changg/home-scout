import type { Home, Place } from '../contract'

type Snapshot = {
  places: Place[]
  homes: Array<Omit<Home, 'places'> & { places: number[] }>
}

// The importer joins each home to shared Place objects. Store each object once.
export function encodeSnapshot(homes: Home[]): Snapshot {
  const places = [...new Set(homes.flatMap((home) => home.places))]
  const index = new Map(places.map((place, i) => [place, i]))
  return { places, homes: homes.map((h) => ({ ...h, places: h.places.map((p) => index.get(p)!) })) }
}

export function decodeSnapshot(input: Snapshot | Home[]): Home[] {
  if (Array.isArray(input)) return input
  return input.homes.map((h) => ({
    ...h,
    places: h.places.map((i) => {
      if (!Number.isInteger(i) || !input.places[i]) throw Error('Invalid place reference for ' + h.id)
      return input.places[i]
    }),
  }))
}
