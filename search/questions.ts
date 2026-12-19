import { amenity, amenityLabels } from './destinations'
import { roadRanges, type Action, type Criteria, type Result, type RoadRange } from '../contract'
import { roadLabel } from './distance'
import { propertyType } from './propertyType'

export type ChatQuestion = {
  key: string
  memory?: { city: string; filters: Criteria; sameArea: boolean }
  kind:
    | 'memory'
    | 'lifestyle'
    | 'condo'
    | 'types'
    | 'year'
    | 'beds'
    | 'budget'
    | 'distance'
    | 'quiet'
    | 'walkable'
  title: string
  detail: string
  multiple: boolean
  options: { label: string; count?: number; near?: string }[]
  distanceTitle?: string
  distanceDetail?: string
  previews?: { places: string[]; roadRange?: RoadRange; count: number }[]
}

type Kind = ChatQuestion['kind']

// Use all confirmed matches before paging. Neither browsing nor a save changes a dismissal.
export function nextQuestion({
  criteria: c,
  state,
  matches,
  selected,
  areas,
}: Result): ChatQuestion | undefined {
  if (state.temporary) return
  const profile = { ...state.preferences, ...c }
  const homes = matches.filter((m) => !m.unknown.length).map((m) => m.home)
  const total = homes.length
  // Keep a dismissal until the area changes or the confirmed count moves by
  // at least a quarter. Editing a dollar amount alone shouldn't bring it back.
  const area =
    c.cities
      ?.map((city) => city.trim().toLowerCase())
      .sort()
      .join(',') ?? ''
  const prefix = (kind: Kind) => [kind, area, kind === 'distance' ? c.near : ''].join('|').slice(0, 130) + '|'
  const key = (kind: Kind) => prefix(kind) + total
  const available = (kind: Kind) =>
    !state.skipped?.some((skip) => {
      if (skip === 'intro:' + kind || skip === 'answered:' + kind) return true
      const topic = prefix(kind)
      if (!skip.startsWith(topic)) return false
      const prior = Number(skip.slice(topic.length))
      return prior === total || Math.abs(total - prior) < prior / 4
    })
  const typeOpen = ![...(c.keywords ?? []), ...(state.preferences.keywords ?? [])].some(propertyType)
  const excluded = c.excludeTypes?.map(propertyType) ?? []
  const types = homes.map((h) => h.type && propertyType(h.type))
  const count = (name: string) => types.filter((t) => t === name).length

  if (typeOpen && excluded.includes('Condo') && available('types')) {
    const options = ['Single family', 'Townhouse']
      .filter((label) => !c.excludeTypes?.includes(label))
      .map((label) => ({ label, count: count(label) }))
    if (options.length)
      return {
        key: key('types'),
        kind: 'types',
        title: 'Which homes should I include?',
        detail: 'Condos are excluded. Choose any that fit.',
        multiple: true,
        options,
      }
  }

  const home = selected?.home
  if (home?.year && home.year < 1960 && !profile.minYear && !profile.maxYear && available('year'))
    return {
      key: key('year'),
      kind: 'year',
      title: 'Are you open to homes built before 1960?',
      detail: home.address + ' was built in ' + home.year + '.',
      multiple: false,
      options: [{ label: 'Yes' }, { label: 'No' }],
    }

  // Prefer a question that separates the matches into meaningful groups.
  let best: ChatQuestion | undefined
  let score = 0
  function offer(
    kind: Kind,
    title: string,
    detail: string,
    options: ChatQuestion['options'],
    impact: number,
  ) {
    if (!available(kind) || impact <= score) return
    score = impact
    best = { key: key(kind), kind, title, detail, multiple: false, options }
  }
  const condos = count('Condo')
  if (typeOpen && !profile.excludeTypes?.length && condos && condos < total)
    offer(
      'condo',
      'Are you open to condos?',
      condos === 1
        ? '1 of ' + total + ' matches is a condo.'
        : condos + ' of ' + total + ' matches are condos.',
      [{ label: 'Yes' }, { label: 'No' }],
      Math.min(condos, total - condos),
    )

  function thresholds(
    kind: Kind,
    title: string,
    values: number[],
    limits: number[],
    label: (value: number) => string,
  ) {
    const options = limits
      .map((n) => ({
        label: label(n),
        count: values.filter((v) => (kind === 'beds' ? v >= n : v <= n)).length,
      }))
      .filter(({ count }) => count > 0)
    const impact = Math.max(...options.map(({ count }) => Math.min(count, values.length - count)))
    const closest = options.find(({ count }) => Math.min(count, values.length - count) === impact)
    if (closest)
      offer(
        kind,
        title,
        closest.count +
          ' of ' +
          total +
          ' matches ' +
          (kind === 'beds'
            ? 'have ' + closest.label + ' bedrooms.'
            : 'are at or below ' + closest.label + '.'),
        options,
        impact,
      )
  }
  if (profile.minBeds == null)
    thresholds(
      'beds',
      'How many bedrooms do you need?',
      homes.flatMap((h) => h.beds ?? []),
      [2, 3, 4, 5],
      (n) => n + '+',
    )
  if (profile.maxPrice == null && !profile.budget)
    thresholds(
      'budget',
      'What’s the most you’d spend?',
      homes.flatMap((h) => (h.priceType === 'unknown' ? [] : (h.price ?? []))),
      [1e6, 1.5e6, 2e6, 2.5e6],
      (n) => '$' + n / 1e6 + 'M',
    )
  if (c.near && profile.maxMiles == null && areas?.length === 1) {
    const median = areas[0].amenities.find((a) => a.name === c.near)
    if (median && median.count > 1)
      offer(
        'distance',
        'How close to ' + c.near + '?',
        'Median straight-line distance is ' + median.medianMiles.toFixed(2) + ' mi.',
        [0.25, 0.5, 1, 2].map((n) => ({ label: n + ' mi' })),
        median.count / 2,
      )
  }
  return best
}

export function numericAnswer(key: keyof Criteria, value: string) {
  const dollars = key === 'maxPrice' || key === 'maxMonthlyHoa'
  if (dollars && value.includes(',') && !/^\$?\d{1,3}(,\d{3})+$/.test(value)) return
  const numeric = dollars ? value.replace(/^\$/, '').replace(/,/g, '').toLowerCase() : value
  const match = numeric.match(/^(\d*\.?\d+)\s*([mk]?)$/)
  if (!match || (!dollars && match[2])) return
  const n = Number(match[1]) * (match[2] === 'm' ? 1e6 : match[2] === 'k' ? 1e3 : 1)
  if (
    !(n > 0) ||
    !Number.isFinite(n) ||
    (['minYear', 'maxYear', 'minBeds'].includes(key) && !Number.isInteger(n))
  )
    return
  return n
}

export function lifestylePreview(question: ChatQuestion, choices: string[]) {
  return question.previews?.find(
    ({ places, roadRange }) =>
      places.length + Number(!!roadRange) === choices.length &&
      places.every((place) => choices.includes(place)) &&
      (!roadRange || choices.includes(roadLabel(roadRange))),
  )
}

// Only the half-mile category filters are editable here. Preserve named places and tighter limits.
export function walkablePlaces(criteria: Criteria, choices: string[]) {
  const places = new Map<string, { near: string; maxMiles?: number }>()
  for (const place of criteria.proximity ?? []) {
    if (place.maxMiles === 0.5 && Object.hasOwn(amenityLabels, place.near)) continue
    const prior = places.get(place.near)
    if (!prior || (place.maxMiles ?? Infinity) < (prior.maxMiles ?? Infinity)) places.set(place.near, place)
  }
  for (const choice of choices) {
    const near = amenity(choice.toLowerCase())
    if (criteria.near === near && (criteria.maxMiles ?? Infinity) <= 0.5) continue
    if ((places.get(near)?.maxMiles ?? Infinity) > 0.5) places.set(near, { near, maxMiles: 0.5 })
  }
  return [...places.values()]
}

// The native picker and the inline card submit the same labels or a custom answer.
export function answerQuestion(result: Result, question: ChatQuestion, values: string[]): Action | undefined {
  const { kind } = question
  const choices = values.map((v) => v.trim()).filter(Boolean)
  const first = choices[0]
  if (!first || (!question.multiple && choices.length !== 1) || choices.some((v) => v.length > 150)) return
  if (kind === 'lifestyle') {
    const preview = lifestylePreview(question, choices)
    if (!preview) return
    const criteria: Criteria = {}
    if (preview.roadRange) criteria.roadRange = preview.roadRange
    if (preview.places.length)
      criteria.proximity = [
        ...(result.criteria.proximity ?? []),
        ...preview.places.map((near) => ({ near, maxMiles: 0.5 })),
      ]
    return { type: 'refine', criteria, skip: question.key }
  }
  if (kind === 'quiet') {
    const roadRange = roadRanges.find((range) => roadLabel(range) === first)
    if (roadRange) return { type: 'refine', criteria: { roadRange }, skip: question.key }
    const miles = first.replace(/\s*(mi|miles?)$/i, '').replace(/\s*\+$/, '')
    const minFreewayMiles = numericAnswer('minFreewayMiles', miles)
    if (!minFreewayMiles) return
    return { type: 'refine', criteria: { minFreewayMiles }, skip: question.key }
  }
  if (kind === 'walkable') {
    const proximity = walkablePlaces(result.criteria, choices)
    if (proximity.length > 8) return
    return {
      type: 'refine',
      criteria: { proximity },
      skip: question.key,
    }
  }
  if (kind === 'condo' || kind === 'year') {
    if (/^yes$/i.test(first)) return { type: 'refine', skip: 'answered:' + kind }
    if (/^no$/i.test(first))
      return {
        type: 'refine',
        criteria: kind === 'year' ? { minYear: 1960 } : { excludeTypes: ['Condo'] },
      }
  }
  if (kind === 'condo' || kind === 'types') {
    const keywords = [
      ...new Set([...(result.criteria.keywords ?? []), ...choices.map((v) => propertyType(v) ?? v)]),
    ]
    if (keywords.length > 20 || keywords.some((v) => result.criteria.excludeTypes?.includes(v))) return
    return {
      type: 'refine',
      criteria: { keywords },
      skip: keywords.some(propertyType) ? undefined : question.key,
    }
  }
  if (kind === 'memory') return
  const key = { beds: 'minBeds', budget: 'maxPrice', year: 'minYear', distance: 'maxMiles' } as const
  const raw =
    kind === 'beds' ? first.replace(/\+$/, '') : kind === 'distance' ? first.replace(/\s*mi$/i, '') : first
  const n = numericAnswer(key[kind], raw)
  if (n != null) return { type: 'refine', criteria: { [key[kind]]: n } }
}
