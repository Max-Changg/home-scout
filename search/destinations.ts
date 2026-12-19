import type { Place } from '../contract'

export const amenityLabels = {
  school: 'Schools',
  supermarket: 'Groceries',
  park: 'Parks',
  pool: 'Pools',
  trail: 'Trails',
  playground: 'Playgrounds',
  tennis: 'Tennis',
  pickleball: 'Pickleball',
}

export const coveragePrefix = 'Home Scout has no location data for '

export function amenity(value: string) {
  const name = value.trim().toLowerCase()
  if (/^(tennis|pickleball) courts?$/.test(name)) return name.split(' ')[0]
  if (/^(grocery stores?|groceries|supermarkets?)$/.test(name)) return 'supermarket'
  if (/^(swimming )?pools?$/.test(name)) return 'pool'
  if (/^(walking )?trails?$/.test(name)) return 'trail'
  if (/^(schools|playgrounds|parks)$/.test(name)) return name.slice(0, -1)
  return value
}

export function schoolKind(value: string) {
  const key = value
    .trim()
    .toLowerCase()
    .replace(/^public /, '')
    .replace(/ schools$/, ' school')
  if (key === 'school' || key === 'schools') return 'school'
  if (/^(elementary|middle|high)( school)?$/.test(key)) return key.split(' ')[0] + ' school'
}
export function matchesDestination(place: Place, value: string) {
  const level = schoolKind(value)
  if (level) return level === 'school' ? !!schoolKind(place.kind) : place.kind === level
  const key = value.trim().toLowerCase()
  return place.kind.toLowerCase() === key || place.name.toLowerCase().includes(key)
}
