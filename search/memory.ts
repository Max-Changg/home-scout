import type { Criteria, Result } from '../contract'
import { coverageCities, outsideCoverage } from '../coverage'
import { amenity, amenityLabels, normalizeProximity, schoolKind } from './destinations'
import { propertyType } from './propertyType'
import type { ChatQuestion } from './questions'

export type AreaSearch = { city: string; filters: Criteria }
export type Buyer = {
  owner: string
  saved: string[]
  areas: AreaSearch[]
  commit: (changes: { saved?: string[]; areas?: AreaSearch[] }) => void
}

function cityFor(c: Criteria) {
  if (c.cities?.length !== 1 || outsideCoverage(c).length) return
  return coverageCities.find((city) => city.toLowerCase() === c.cities![0].toLowerCase())
}

// Never persist arbitrary names, coordinates, free text, or inferred preferences.
function generic(name: string) {
  return !!schoolKind(name) || Object.hasOwn(amenityLabels, amenity(name.toLowerCase()))
}
export function areaSearch(c: Criteria): AreaSearch | undefined {
  const city = cityFor(c)
  if (!city) return
  const filters: Criteria = {}
  for (const key of [
    'maxPrice',
    'minBeds',
    'minBaths',
    'minSqft',
    'minYear',
    'maxYear',
    'minFreewayMiles',
  ] as const)
    if (c[key]) filters[key] = c[key]
  if (c.maxMonthlyHoa != null) filters.maxMonthlyHoa = c.maxMonthlyHoa
  if (c.budget) filters.budget = c.budget
  if (c.roadRange) filters.roadRange = c.roadRange
  if (c.downstairs != null) filters.downstairs = c.downstairs
  for (const key of ['keywords', 'excludeTypes'] as const)
    if (c[key]?.length && c[key].every(propertyType)) filters[key] = c[key].map((v) => propertyType(v)!)
  if (c.near && generic(c.near) && !c.anchor) {
    filters.near = c.near
    if (c.maxMiles != null) filters.maxMiles = c.maxMiles
  }
  for (const key of ['proximity', 'anyProximity'] as const)
    if (c[key]?.length && c[key].every((p) => generic(p.near))) filters[key] = c[key]
  return Object.keys(filters).length ? { city, filters: normalizeProximity(filters) } : undefined
}

export function memoryQuestion(
  result: Result,
  areas: AreaSearch[],
  count: (criteria: Criteria) => number,
): ChatQuestion | undefined {
  const city = cityFor(result.criteria)
  if (!city) return
  const same = areas.find((item) => item.city === city)
  const current = { ...result.state.preferences, ...result.criteria }
  // Related fields must travel together. A new budget always supersedes a past stretch limit.
  for (const item of same ? [same] : areas) {
    const filters = normalizeProximity({ ...item.filters })
    for (const key of Object.keys(current) as (keyof Criteria)[]) delete filters[key]
    for (const group of [
      ['budget', 'maxPrice'],
      ['roadRange', 'minFreewayMiles'],
      ['keywords', 'excludeTypes'],
      ['near', 'maxMiles', 'proximity', 'anyProximity', 'anchor'],
    ] as const)
      if (group.some((key) => current[key] != null)) for (const key of group) delete filters[key]
    if (!Object.keys(filters).length) continue
    const matches = count({ ...result.criteria, ...filters })
    if (!matches) continue
    return {
      kind: 'memory',
      key: 'intro:memory',
      title: same
        ? 'Pick up your ' + city + ' search?'
        : 'Use your ' + item.city + ' filters in ' + city + '?',
      detail:
        matches.toLocaleString('en-US') +
        (matches === 1 ? ' matching sale' : ' matching sales') +
        ' in ' +
        city +
        '.',
      memory: { city: item.city, filters, sameArea: !!same },
      multiple: false,
      options: [],
    }
  }
}
