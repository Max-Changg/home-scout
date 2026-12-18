import type { Place } from '../contract'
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
