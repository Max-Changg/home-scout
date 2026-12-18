import type { Criteria } from './contract'
export const coverageCities = [
  'Cupertino',
  'Mountain View',
  'Palo Alto',
  'San Jose',
  'Santa Clara',
  'Sunnyvale',
]
export const coverageNote = 'Recorded sales only in ' + coverageCities.join(', ') + ' (California).'
export function outsideCoverage({ cities, states }: Pick<Criteria, 'cities' | 'states'>) {
  return [
    ...(cities ?? []).filter(
      (city) => !coverageCities.some((supported) => supported.toLowerCase() === city.trim().toLowerCase()),
    ),
    ...(states ?? []).filter((state) => !['ca', 'california'].includes(state.trim().toLowerCase())),
  ]
}
