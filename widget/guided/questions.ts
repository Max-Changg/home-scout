import { amenityChoices, amenityFor } from '../amenities'
import { numericAnswer } from '../../search/questions'
import { roadRanges, type Action, type Criteria, type Result } from '../../contract'
import { roadLabel } from '../../search/distance'

export type Question = {
  key: keyof Criteria
  field: string
  title: string
  choices: (string | number)[]
  kind: 'number' | 'multi' | 'single' | 'fixed'
  editOnly?: boolean
}

const priorityLabels: Record<string, string> = {
  maxPrice: 'Lower price',
  minSqft: 'More space',
  minYear: 'Newer homes',
  minFreewayMiles: 'Farther from highways',
  minBeds: 'Bedrooms',
  minBaths: 'Bathrooms',
  cities: 'Preferred cities',
  near: 'Destination',
  anchor: 'Distance',
  proximity: 'Nearby places',
  anyProximity: 'Either destination',
  keywords: 'Preferred features',
  downstairs: 'Downstairs bedroom',
  maxYear: 'Build year',
  excludeTypes: 'Home type',
  budget: 'Flexible budget',
  relativeTo: 'Relative size or price',
}

export function questions({ areas, criteria, state }: Result): Question[] {
  const destination =
    criteria.near ?? criteria.anchor?.name ?? state.preferences.near ?? state.preferences.anchor?.name
  return [
    ...(destination
      ? [
          {
            key: 'maxMiles',
            field: 'Distance',
            title: 'How close to ' + destination + '?',
            choices: [0.25, 0.5, 1, 2],
            kind: 'number',
          } as const satisfies Question,
        ]
      : []),
    {
      key: 'maxPrice',
      field: 'Budget',
      title: 'What’s the most you’d spend?',
      choices: [1000000, 1500000, 2000000, 2500000],
      kind: 'number',
    },
    {
      key: 'maxMonthlyHoa',
      field: 'Monthly HOA',
      title: 'What’s your monthly HOA limit?',
      choices: [300, 500, 750, 1000],
      kind: 'number',
      editOnly: true,
    },
    {
      key: 'minBeds',
      field: 'Bedrooms',
      title: 'How many bedrooms do you need?',
      choices: [1, 2, 3, 4, 5],
      kind: 'number',
    },
    {
      key: 'cities',
      field: 'Cities',
      title: 'Which cities are you open to?',
      choices: (areas ?? []).map((a) => a.city).slice(0, 6),
      kind: 'multi',
    },
    {
      key: 'proximity',
      field: 'Nearby places',
      title: 'What would you like to live near?',
      choices: amenityChoices,
      kind: 'multi',
    },
    {
      key:
        criteria.minFreewayMiles != null || state.preferences.minFreewayMiles != null
          ? 'minFreewayMiles'
          : 'roadRange',
      field: 'Highway distance',
      title: 'How far do you want to live from the nearest highway?',
      choices: [...roadRanges],
      kind: 'single',
    },
    {
      key: 'weights',
      field: 'Sort preferences',
      title: 'What should appear first?',
      choices: Object.keys(priorityLabels).filter(
        (key) =>
          ['maxPrice', 'minSqft', 'minYear', 'minFreewayMiles'].includes(key) || key in state.preferences,
      ),
      kind: 'multi',
      editOnly:
        !!state.skipped?.some((key) => key === 'minFreewayMiles' || key === 'roadRange') &&
        !criteria.roadRange &&
        !state.preferences.roadRange &&
        !('minFreewayMiles' in state.preferences || 'minFreewayMiles' in criteria),
    },
    {
      key: 'minBaths',
      field: 'Bathrooms',
      title: 'How many bathrooms do you need?',
      choices: [1, 1.5, 2, 2.5, 3],
      kind: 'number',
      editOnly: true,
    },
    {
      key: 'minSqft',
      field: 'Floor area',
      title: 'How much space do you need?',
      choices: [1000, 1500, 2000, 2500],
      kind: 'number',
      editOnly: true,
    },
    {
      key: 'keywords',
      field: 'Home features',
      title: 'What features do you want?',
      choices: ['Single family', 'Townhouse', 'Condo'],
      kind: 'multi',
      editOnly: true,
    },
    {
      key: 'minYear',
      field: 'Oldest build year',
      title: 'Built in or after which year?',
      choices: [1950, 1970, 1990, 2010],
      kind: 'number',
      editOnly: true,
    },
    {
      key: 'maxYear',
      field: 'Newest build year',
      title: 'Built in or before which year?',
      choices: [1960, 1980, 2000, 2020],
      kind: 'number',
      editOnly: true,
    },
    {
      key: 'downstairs',
      field: 'Downstairs bedroom',
      title: 'Do you want a downstairs bedroom?',
      choices: ['Yes', 'No'],
      kind: 'fixed',
      editOnly: true,
    },
    {
      key: 'near',
      field: 'Destination',
      title: 'What should be close by?',
      choices: amenityChoices,
      kind: 'single',
      editOnly: true,
    },
  ]
}

export function nextPrompt(result: Result) {
  const { criteria, state } = result
  return questions(result).find(
    (q) =>
      !q.editOnly &&
      !state.skipped?.includes(q.key) &&
      !(q.key in criteria || q.key in state.preferences) &&
      !(q.key === 'maxPrice' && (criteria.budget || state.preferences.budget)) &&
      !(
        q.key === 'proximity' &&
        (criteria.near || state.preferences.near || criteria.anyProximity || state.preferences.anyProximity)
      ) &&
      !(q.key === 'cities' && criteria.bounds),
  )
}

export function label(key: keyof Criteria, value: string | number) {
  if (key === 'near' || key === 'proximity') return amenityFor(String(value))?.label ?? String(value)
  if (key === 'weights') return priorityLabels[value] ?? String(value)
  if (key === 'maxMonthlyHoa') return '$' + Number(value).toLocaleString('en-US') + '/mo'
  if (key === 'maxPrice')
    return (
      '$' +
      Number(value).toLocaleString(
        'en-US',
        Number(value) % 10000 === 0 ? { notation: 'compact', maximumFractionDigits: 2 } : {},
      )
    )
  if (key === 'minSqft') return Number(value).toLocaleString('en-US') + '+ ft²'
  if (key === 'minBeds' || key === 'minBaths') return value + '+'
  if (key === 'roadRange' || key === 'minFreewayMiles') {
    const range = roadRanges.find((r) => r === value)
    return range ? roadLabel(range) : value + '+ mi'
  }
  if (key === 'maxMiles') return value + ' mi'
  return String(value)
}

export function promptAction(
  q: Question,
  values: string[],
  prefer: boolean,
  result: Result,
): Action | undefined {
  const choices: string[] = []
  for (const value of values.map((v) => v.trim())) {
    if (value && !choices.some((n) => n.toLowerCase() === value.toLowerCase())) choices.push(value)
  }
  const [first] = choices
  if (!first || choices.length > (q.key === 'proximity' ? 8 : 20) || choices.some((v) => v.length > 150))
    return
  const { key } = q
  let patch: Criteria
  if (key === 'roadRange' || key === 'minFreewayMiles') {
    const roadRange = roadRanges.find((r) => r === first)
    const minimum = numericAnswer('minFreewayMiles', first)
    if (!roadRange && !minimum) return
    patch = roadRange ? { roadRange } : { minFreewayMiles: minimum }
  } else if (key === 'weights') {
    const previous = result.state.preferences
    const custom = choices.filter((choice) => !Object.hasOwn(priorityLabels, choice))
    const keywords = [...new Set([...(previous.keywords ?? []), ...custom])]
    if (keywords.length > 20) return
    const names = choices.map((choice) => (custom.includes(choice) ? 'keywords' : choice))
    const weights = Object.fromEntries(names.map((name) => [name, 1]))
    patch = { weights, ...(custom.length ? { keywords } : {}) }
  } else if (q.kind === 'number') {
    const n = numericAnswer(key, first)
    if (n == null) return
    patch = { [key]: n }
  } else if (key === 'proximity') {
    const previous = result.criteria.proximity ?? result.state.preferences.proximity
    patch = {
      proximity: choices.map(
        (near) => previous?.find((p) => p.near.toLowerCase() === near.toLowerCase()) ?? { near },
      ),
    }
  } else if (key === 'cities' || key === 'keywords') patch = { [key]: choices }
  else if (key === 'downstairs') patch = { downstairs: first === 'Yes' }
  else {
    const prior = result.criteria.near ? result.criteria : result.state.preferences
    patch = { near: first, ...(prior.near && prior.maxMiles != null ? { maxMiles: prior.maxMiles } : {}) }
  }
  return {
    type: 'refine',
    skip: key,
    remove:
      key === 'maxPrice' && (result.criteria.budget || result.state.preferences.budget)
        ? ['budget', 'maxPrice']
        : [key],
    ...(prefer ? { preferences: patch } : { criteria: patch }),
  }
}
