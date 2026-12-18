import { propertyType } from './propertyType'
import { matchesDestination } from './destinations'
import type { Action, Criteria, Home, Match, Result, SearchState } from '../contract'

import { suggest } from './suggestions'
import { miles, roadRangeFor } from './distance'
import { areasFor, checklistFor, comparableSales, shortlist } from './insights'
export { miles } from './distance'

const numbers = new Intl.NumberFormat('en-US')
const norm = (value: string) => value.trim().toLowerCase()

function amenity(value: string) {
  const name = norm(value)
  if (/^(tennis|pickleball) courts?$/.test(name)) return name.split(' ')[0]
  if (/^(grocery stores?|groceries|supermarkets?)$/.test(name)) return 'supermarket'
  if (/^(swimming )?pools?$/.test(name)) return 'pool'
  if (/^(walking )?trails?$/.test(name)) return 'trail'
  if (/^(playgrounds|parks)$/.test(name)) return name.slice(0, -1)
  return value
}

function change(criteria: Criteria, patch: Criteria | undefined, remove: Action['remove']) {
  const next = { ...criteria }
  for (const key of remove ?? []) delete next[key]
  if (remove && next.weights) {
    next.weights = { ...next.weights }
    for (const key of remove)
      if (key in criteria && !(patch && key in patch)) delete next.weights[key as keyof typeof next.weights]
    if (!Object.keys(next.weights).length) delete next.weights
  }
  Object.assign(next, patch)
  if (patch?.roadRange) delete next.minFreewayMiles
  if (patch?.minFreewayMiles != null) delete next.roadRange
  if (patch?.budget) delete next.maxPrice
  if (patch?.maxPrice != null) delete next.budget
  if (patch?.anyProximity) {
    const options = patch.anyProximity.map((place) => ({ ...place, near: amenity(place.near) }))
    next.anyProximity = options.filter(
      (place, i) =>
        options.findIndex((p) => norm(p.near) === norm(place.near) && p.maxMiles === place.maxMiles) === i,
    )
  }
  if (patch?.excludeTypes)
    next.excludeTypes = [...new Set(patch.excludeTypes.map((value) => propertyType(value) ?? value))]
  if (patch?.keywords) {
    const excluded: string[] = []
    next.keywords = patch.keywords.filter((keyword) => {
      const negative = keyword.trim().match(/^(?:no|exclude|without)\s+(.+)$/i)
      const type = negative && propertyType(negative[1])
      if (type) excluded.push(type)
      return !type
    })
    if (excluded.length) next.excludeTypes = [...new Set([...(next.excludeTypes ?? []), ...excluded])]
    if (!next.keywords.length) delete next.keywords
  }
  if (next.excludeTypes && next.keywords) {
    const selectedTypes: (string | undefined)[] = next.keywords.map(propertyType)
    if (
      patch?.keywords &&
      !patch.excludeTypes &&
      !patch.keywords.some((k) => /^(no|exclude|without) /i.test(k))
    ) {
      next.excludeTypes = next.excludeTypes.filter((t) => !selectedTypes.includes(t))
      if (!next.excludeTypes.length) delete next.excludeTypes
    } else if (!patch?.keywords || !patch.excludeTypes) {
      next.keywords = next.keywords.filter((k) => !next.excludeTypes?.includes(propertyType(k) ?? ''))
      if (!next.keywords.length) delete next.keywords
    }
  }
  if (patch?.states) next.states = patch.states.map((name) => (norm(name) === 'california' ? 'CA' : name))
  if (patch?.near) next.near = amenity(patch.near)
  if (patch?.proximity)
    next.proximity = patch.proximity.map((place) => ({ ...place, near: amenity(place.near) }))
  if (!next.anchor && !next.near && (remove?.includes('near') || remove?.includes('anchor')))
    delete next.maxMiles
  return next
}

export function update(previous: SearchState | undefined, action: Action): SearchState {
  const revision = (previous?.revision ?? 0) + (previous && action.type === 'sync' ? 0 : 1)
  const state: SearchState =
    previous && action.type !== 'reset'
      ? { ...previous, revision }
      : {
          base: {},
          preferences: {},
          inferred: [],
          viewed: [],
          open: [],
          saved: previous || action.type === 'reset' ? [] : (action.resumeSaved ?? []),
          dismissed: [],
          mode: 'results',
          revision,
        }
  const { type } = action
  const id = type === 'comps' ? (action.id ?? state.selected) : action.id
  const include = (ids: string[]) => (id && !ids.includes(id) ? [...ids, id] : ids)
  const exclude = (ids: string[]) => ids.filter((item) => item !== id)
  function focus(homeId?: string, tab = false) {
    delete state.focusComps
    delete state.activeTab
    if (!homeId) {
      delete state.selected
      return
    }
    if (state.dismissed.includes(homeId)) throw Error('Restore this hidden home before opening it.')
    state.selected = homeId
    state.viewed = [...state.viewed.filter((item) => item !== homeId), homeId]
    if (tab) state.activeTab = homeId
  }
  switch (type) {
    case 'recall':
      state.base = action.criteria ?? {}
      state.preferences = action.preferences ?? {}
      delete state.temporary
      break
    case 'refine':
      if (action.skip) {
        state.skipped = [...new Set([...(state.skipped ?? []), action.skip])]
        if (!action.criteria && !action.preferences && !action.remove && !action.inferred) break
      }
      state.base = change(state.base, action.criteria, action.remove)
      state.preferences = change(state.preferences, action.preferences, action.remove)
      state.inferred = action.inferred ?? state.inferred
      delete state.temporary
      if (action.criteria?.similarTo) {
        focus()
        state.mode = 'results'
      }
      break
    case 'explore':
      state.temporary = change(state.temporary ?? state.base, action.criteria, action.remove)
      state.mode = 'results'
      break
    case 'back':
      if (state.temporary) delete state.temporary
      else if (state.history?.length) {
        const [prior, ...history] = state.history
        state.base = prior.base
        state.preferences = prior.preferences
        if (prior.inferred) state.inferred = prior.inferred
        state.history = history
      }
      break
    case 'select':
      focus(id)
      if (state.mode === 'compare') state.mode = 'results'
      break
    case 'open':
    case 'comps':
      if (!id) throw Error('Choose a home to open.')
      state.mode = 'results'
      state.open = include(state.open)
      focus(id, true)
      if (type === 'comps') state.focusComps = true
      break
    case 'close':
      if (!id || !state.open.includes(id)) throw Error('Choose an open home to close.')
      state.open = exclude(state.open)
      if (state.activeTab === id) focus(state.open.at(-1), true)
      break
    case 'save':
    case 'restore':
      if (id && state.dismissalReasons?.[id]) {
        state.dismissalReasons = { ...state.dismissalReasons }
        delete state.dismissalReasons[id]
      }
      if (type === 'save' || (id && state.dismissedSaved?.includes(id))) state.saved = include(state.saved)
      state.dismissed = exclude(state.dismissed)
      state.dismissedSaved = exclude(state.dismissedSaved ?? [])
      break
    case 'unsave':
      state.saved = exclude(state.saved)
      state.dismissedSaved = exclude(state.dismissedSaved ?? [])
      break
    case 'dismiss':
      if (id && action.reason?.trim())
        state.dismissalReasons = { ...state.dismissalReasons, [id]: action.reason.trim() }
      if (id && state.saved.includes(id)) state.dismissedSaved = include(state.dismissedSaved ?? [])
      state.dismissed = include(state.dismissed)
      state.saved = exclude(state.saved)
      state.open = exclude(state.open)
      if (state.ids) state.ids = exclude(state.ids)
      if (state.selected === id) focus()
      break
    case 'compare':
      if (action.ids && action.scope && action.scope !== 'choose')
        throw Error('Use Choose homes to compare specific IDs.')
      state.scope = action.scope ?? (action.ids ? 'choose' : undefined)
      state.ids = action.ids && [...new Set(action.ids)]
      focus()
      state.mode = type
      break
    case 'saved':
    case 'results':
      focus()
      state.mode = type
  }
  if (state.mode !== 'compare') {
    delete state.scope
    delete state.ids
  }
  if (
    previous &&
    (type === 'refine' || type === 'recall') &&
    (JSON.stringify(previous.base) !== JSON.stringify(state.base) ||
      JSON.stringify(previous.preferences) !== JSON.stringify(state.preferences))
  ) {
    const { revision, base, preferences } = previous
    const inferred = action.inferred ? previous.inferred : undefined
    state.history = [{ revision, base, preferences, inferred }, ...(previous.history ?? [])].slice(0, 8)
  }
  return state
}

export function nearest(home: Home, near: string) {
  const key = norm(near)
  let closest: { name: string; distance: number } | undefined
  for (const place of home.places) {
    if (!matchesDestination(place, key)) continue
    const distance = miles(home, place)
    if (!closest || distance < closest.distance) closest = { name: place.name, distance }
  }
  return closest
}

// A number refers to a specific proximity constraint in criteria.proximity.
type Constraint = keyof Criteria | number

function evaluate(
  home: Home,
  criteria: Criteria,
  preferences: Criteria,
  byId: Map<string, Home>,
  reference?: Home,
) {
  const match: Match = { home, reasons: [], unknown: [], conflicts: [] }
  let score = 0
  // One failed condition can be relaxed. Two distinct failures cannot be fixed by one edit.
  let blocker: Constraint | null | undefined
  function failed(key: Constraint) {
    if (blocker === undefined) blocker = key
    else if (blocker !== key) blocker = null
  }
  function assess(c: Criteria, required: boolean) {
    function weight(key: Constraint) {
      const weights: Record<string, number | undefined> | undefined = c.weights
      return required ? 1 : (weights?.[typeof key === 'number' ? 'proximity' : key] ?? 1)
    }
    function check(key: Constraint, passes: boolean | null, label: string) {
      if (passes) {
        if (!match.reasons.includes(label)) match.reasons.push(label)
        if (!required) score += weight(key)
      } else if (required) {
        failed(key)
        if (passes === null) {
          if (!match.unknown.includes(label)) match.unknown.push(label)
        } else match.conflicts.push(label)
      }
    }
    if (c.bounds) {
      const { north, south, east, west } = c.bounds
      const inside = home.lat >= south && home.lat <= north && home.lng >= west && home.lng <= east
      check('bounds', inside, inside ? 'In the selected area' : 'Outside the selected area')
    }
    if (c.cities?.length)
      check(
        'cities',
        c.cities.some((city) => norm(city) === norm(home.city)),
        home.city,
      )
    if (c.states?.length)
      check(
        'states',
        c.states.some((code) => norm(code) === norm(home.state)),
        home.state,
      )
    function minimum(
      key: 'minBeds' | 'minBaths' | 'minSqft' | 'minFreewayMiles',
      actual: number | null | undefined,
      label: string,
    ) {
      const limit = c[key]
      if (limit !== undefined)
        check(
          key,
          actual == null ? null : actual >= limit,
          actual == null ? label : actual + ' ' + label + (actual < limit ? ' · minimum ' + limit : ''),
        )
    }
    minimum('minBeds', home.beds, 'beds')
    minimum('minBaths', home.baths, 'baths')
    minimum('minSqft', home.sqft, 'sq ft')
    minimum('minFreewayMiles', home.freewayMiles, 'mi from a highway')
    if (c.roadRange)
      check(
        'roadRange',
        home.freewayMiles == null ? null : roadRangeFor(home.freewayMiles) === c.roadRange,
        home.freewayMiles == null ? 'Distance to a highway' : home.freewayMiles + ' mi from a highway',
      )
    if (c.minYear !== undefined || c.maxYear !== undefined) {
      const label = home.year == null ? 'Year built' : 'Built in ' + home.year
      if (c.minYear !== undefined)
        check(
          'minYear',
          home.year == null ? null : home.year >= c.minYear,
          home.year != null && home.year < c.minYear ? label + ' · earliest ' + c.minYear : label,
        )
      if (c.maxYear !== undefined)
        check(
          'maxYear',
          home.year == null ? null : home.year <= c.maxYear,
          home.year != null && home.year > c.maxYear ? label + ' · latest ' + c.maxYear : label,
        )
    }
    if (c.keywords?.length || c.excludeTypes?.length) {
      const actual = home.type && propertyType(home.type)
      const types: string[] = []
      for (const keyword of c.keywords ?? []) {
        if (propertyType(keyword)) types.push(keyword)
        else {
          // Unrelated attributes such as a balcony still need independent evidence.
          const exact = home.type?.split(/[,/]+/).some((type) => norm(type) === norm(keyword))
          check('keywords', exact ? true : null, keyword)
        }
      }
      if (types.length)
        check(
          'keywords',
          actual ? types.some((t) => propertyType(t) === actual) : null,
          actual || types.join(' or '),
        )
      for (const excluded of c.excludeTypes ?? []) {
        const type = propertyType(excluded)
        check(
          'excludeTypes',
          actual && type ? type !== actual : null,
          type && actual ? actual : 'Exclude ' + excluded,
        )
      }
    }
    if (c.budget) {
      const { target, ceiling, minBeds } = c.budget
      const price = home.priceType === 'unknown' ? null : home.price
      if (price == null) check('budget', null, 'Price')
      else if (price <= target) {
        check('budget', true, 'Within target of $' + numbers.format(target))
        score += weight('budget')
      } else if (price > ceiling) check('budget', false, 'Over $' + numbers.format(ceiling) + ' ceiling')
      else if (minBeds != null && home.beds == null) check('budget', null, 'Bedrooms above target')
      else {
        const allowed = minBeds == null || home.beds! >= minBeds
        check(
          'budget',
          allowed,
          allowed
            ? '$' +
                numbers.format(price - target) +
                ' above target' +
                (minBeds ? ' · ' + home.beds + ' beds' : '')
            : 'Need ' + minBeds + '+ beds above target',
        )
      }
    }
    if (c.relativeTo) {
      const { id, minSavings, minExtraSqft } = c.relativeTo
      const ref = byId.get(id)!
      if (home.id === id) check('relativeTo', false, 'Reference home')
      else {
        if (minSavings != null) {
          const delta =
            ref.price != null &&
            home.price != null &&
            home.priceType !== 'unknown' &&
            home.priceType === ref.priceType
              ? ref.price - home.price
              : null
          check(
            'relativeTo',
            delta === null ? null : delta >= minSavings,
            delta === null
              ? 'Comparable price'
              : '$' + numbers.format(Math.abs(delta)) + (delta < 0 ? ' above ' : ' below ') + ref.address,
          )
        }
        if (minExtraSqft != null) {
          const delta = ref.sqft != null && home.sqft != null ? home.sqft - ref.sqft : null
          check(
            'relativeTo',
            delta === null ? null : delta >= minExtraSqft,
            delta === null
              ? 'Comparable size'
              : Math.abs(delta) + ' sq ft ' + (delta < 0 ? 'smaller' : 'larger') + ' than ' + ref.address,
          )
        }
      }
    }
    if (c.priceType)
      check(
        'priceType',
        home.priceType === 'unknown' ? null : home.priceType === c.priceType,
        home.priceType === 'unknown' ? 'Price type' : home.priceType + ' price',
      )
    if (c.maxPrice !== undefined) {
      const price = home.priceType === 'unknown' ? null : home.price
      check(
        'maxPrice',
        price === null ? null : price <= c.maxPrice,
        price === null
          ? 'Price'
          : home.priceType +
              ' $' +
              numbers.format(price) +
              (price > c.maxPrice ? ' · over the $' + numbers.format(c.maxPrice) + ' limit' : ''),
      )
    }
    if (c.downstairs !== undefined)
      check(
        'downstairs',
        home.downstairs == null ? null : home.downstairs === c.downstairs,
        home.downstairs === false ? 'No downstairs bedroom' : 'Downstairs bedroom',
      )
    function proximity(
      key: Constraint,
      name: string,
      distance: number,
      limit?: number,
      priority: Constraint = key,
    ) {
      const passes = limit === undefined || distance <= limit
      const label = distance.toFixed(2) + ' mi to ' + name + ' (straight line)'
      if (passes) {
        score += weight(priority) / (1 + distance)
        if (!match.reasons.includes(label)) match.reasons.unshift(label)
      } else if (required) {
        failed(key)
        match.conflicts.push(label + ' · limit ' + limit + ' mi')
      }
    }
    function nearby(near: string, limit?: number, index?: number) {
      const place = nearest(home, near)
      if (place) proximity(index ?? 'maxMiles', place.name, place.distance, limit, index ?? 'near')
      else check(index ?? 'near', null, 'Distance to ' + near)
    }
    if (c.anyProximity?.length) {
      let best: ReturnType<typeof nearest>
      let missing = false
      for (const option of c.anyProximity) {
        const place = nearest(home, option.near)
        if (!place) missing = true
        else if (
          (option.maxMiles == null || place.distance <= option.maxMiles) &&
          (!best || place.distance < best.distance)
        )
          best = place
      }
      if (best) proximity('anyProximity', best.name, best.distance)
      else
        check(
          'anyProximity',
          missing ? null : false,
          'Distance to ' + c.anyProximity.map((p) => p.near).join(' or '),
        )
    }
    if (c.near) nearby(c.near, c.maxMiles)
    c.proximity?.forEach((p, index) => nearby(p.near, p.maxMiles, index))
    if (c.maxMiles !== undefined && !c.near && !c.anchor)
      check('maxMiles', null, 'Distance requires a destination')
    if (c.anchor) proximity('maxMiles', c.anchor.name, miles(home, c.anchor), c.maxMiles, 'anchor')
  }
  assess(criteria, true)
  assess(preferences, false)
  // Bounded scores let directional priorities work without turning them into cutoffs.
  const w = preferences.weights
  if (w) {
    if (w.maxPrice && preferences.maxPrice == null && home.price != null && home.priceType !== 'unknown')
      score += w.maxPrice / (1 + home.price / 1500000)
    if (w.minSqft && preferences.minSqft == null && home.sqft)
      score += (w.minSqft * home.sqft) / (home.sqft + 1500)
    if (w.minYear && preferences.minYear == null && home.year)
      score += w.minYear * Math.max(0, (home.year - 1800) / 250)
    if (w.minFreewayMiles && preferences.minFreewayMiles == null && home.freewayMiles != null)
      score += (w.minFreewayMiles * home.freewayMiles) / (1 + home.freewayMiles)
  }
  if (reference && (criteria.similarTo || home.id !== reference.id)) {
    if (home.id === reference.id) {
      match.conflicts.push('Reference home')
      failed('similarTo')
    } else {
      const shared: string[] = []
      if (home.type && home.type === reference.type) shared.push(home.type)
      if (home.beds != null && home.beds === reference.beds) shared.push(home.beds + ' beds')
      if (home.baths != null && home.baths === reference.baths) shared.push(home.baths + ' baths')
      if (home.sqft && reference.sqft && Math.abs(home.sqft / reference.sqft - 1) <= 0.15)
        shared.push('similar size')
      score += shared.length + 1 / (1 + miles(reference, home))
      if (shared.length) match.reasons.unshift('Like ' + reference.address + ' · ' + shared.join(', '))
      else if (criteria.similarTo) {
        match.unknown.push('No verified features in common with ' + reference.address)
        failed('similarTo')
      }
    }
  }
  return { match, score, blocker }
}

export function compare(saved: Match[], criteria: Criteria, preferences: Criteria): Result['comparison'] {
  if (saved.length < 2) return []
  const c = { ...preferences, ...criteria }
  const rows: Result['comparison'] = []
  function row(label: string, read: (home: Home) => string | number | null | undefined) {
    rows.push({ label, values: saved.map(({ home }) => String(read(home) ?? 'Unknown')) })
  }
  row('Price', (h) =>
    h.price == null || h.priceType === 'unknown' ? null : '$' + numbers.format(h.price) + ' ' + h.priceType,
  )
  row('Date', (h) => h.date || null)
  if (c.downstairs !== undefined)
    row('Downstairs bedroom', (h) => (h.downstairs == null ? null : h.downstairs ? 'Yes' : 'No'))
  const destinations = new Set<string>()
  for (const filters of [criteria, preferences]) {
    if (filters.near) destinations.add(filters.near)
    for (const { near } of filters.proximity ?? []) destinations.add(near)
    for (const { near } of filters.anyProximity ?? []) destinations.add(near)
  }
  for (const near of destinations) {
    row(near + ' (straight line)', (h) => {
      const place = nearest(h, near)
      return place && place.distance.toFixed(2) + ' mi · ' + place.name
    })
  }
  if (c.anchor) {
    const anchor = c.anchor
    row(anchor.name + ' (straight line)', (h) => miles(h, anchor).toFixed(2) + ' mi')
  }
  if (c.minFreewayMiles !== undefined || c.roadRange)
    row('Nearest highway', (h) => (h.freewayMiles == null ? null : h.freewayMiles + ' mi'))
  row('Beds', (h) => h.beds)
  row('Baths', (h) => h.baths)
  row('Square feet', (h) => h.sqft?.toLocaleString('en-US'))
  row('Year built', (h) => h.year)
  const issues = saved.map(
    (m) =>
      [...m.conflicts, ...m.unknown.map((field) => 'Verify ' + field)].join(' · ') || 'Meets requirements',
  )
  if (saved.some((m) => m.conflicts.length || m.unknown.length)) rows.push({ label: 'Check', values: issues })
  return rows
}

// Reuse the failures from the main pass rather than re-scanning the inventory for every possible edit.
function relax(
  ranked: ReturnType<typeof evaluate>[],
  criteria: Criteria,
  dismissed: Set<string>,
): Result['alternatives'] {
  const labels: Record<keyof Criteria, string> = {
    budget: 'Any budget',
    anyProximity: 'Drop nearby alternatives',
    excludeTypes: 'Include excluded home types',
    relativeTo: 'Remove reference comparison',
    weights: 'Remove ranking weights',
    proximity: 'Drop distance limits',
    similarTo: 'Remove reference home',
    bounds: 'Search beyond this map',
    cities: 'Search all six covered cities',
    states: 'Search covered California cities',
    priceType: 'Any price type',
    maxPrice: 'Any price',
    minBeds: 'Any bedroom count',
    minBaths: 'Any bathroom count',
    minSqft: 'Any size',
    minYear: 'Include older homes',
    maxYear: 'Include newer homes',
    downstairs: 'Any bedroom layout',
    near: 'Any nearby amenities',
    minFreewayMiles: 'Any highway distance',
    roadRange: 'Any highway distance',
    anchor: 'Remove location anchor',
    maxMiles: 'Any distance',
    keywords: 'Drop keywords',
  }
  let confirmed = 0
  const gains = new Map<Constraint, number>()
  const prices: number[] = []
  const cityCounts = new Map<string, number>()
  const selected = new Set(criteria.cities?.map(norm))
  const center = { lat: 0, lng: 0 }
  let samples = 0
  // Only homes failing this one condition can become new confirmed matches.
  const steps = {
    minBeds: { value: (criteria.minBeds ?? 0) - 1, column: 'beds', unit: 'beds' },
    minBaths: { value: (criteria.minBaths ?? 0) - 0.5, column: 'baths', unit: 'baths' },
    minSqft: { value: (criteria.minSqft ?? 0) - 100, column: 'sqft', unit: 'ft²' },
    minFreewayMiles: {
      value: (criteria.minFreewayMiles ?? 0) - 0.25,
      column: 'freewayMiles',
      unit: 'mi from a highway',
    },
  } as const
  const stepGains = new Map<Constraint, number>()
  for (const { match, blocker } of ranked) {
    if (selected.size && selected.has(norm(match.home.city))) {
      center.lat += match.home.lat
      center.lng += match.home.lng
      samples++
    }
    if (dismissed.has(match.home.id) || blocker === null) continue
    if (blocker === undefined) {
      confirmed++
      continue
    }
    if (blocker === 'maxPrice' && match.home.price !== null && match.home.priceType !== 'unknown')
      prices.push(match.home.price)
    if (blocker === 'cities') cityCounts.set(match.home.city, (cityCounts.get(match.home.city) ?? 0) + 1)
    if (Object.hasOwn(steps, blocker)) {
      const { value, column } = steps[blocker as keyof typeof steps]
      const measured = match.home[column]
      if (value > 0 && measured != null && measured >= value)
        stepGains.set(blocker, (stepGains.get(blocker) ?? 0) + 1)
    }
    gains.set(blocker, (gains.get(blocker) ?? 0) + 1)
  }
  const alternatives: Result['alternatives'] = []
  for (const [key, gain] of gains) {
    const count = confirmed + gain
    if (typeof key === 'number') {
      const proximity = criteria.proximity!.filter((_, i) => i !== key)
      const label = 'Remove ' + criteria.proximity![key].near + ' requirement'
      alternatives.push({ label, count, action: { type: 'refine', criteria: { proximity } } })
    } else if (stepGains.has(key)) {
      const { value, unit } = steps[key as keyof typeof steps]
      alternatives.push({
        label: numbers.format(value) + '+ ' + unit,
        count: confirmed + stepGains.get(key)!,
        action: { type: 'refine', criteria: { [key]: value } },
      })
    } else if (key === 'cities' && criteria.cities && criteria.cities.length < 20 && samples) {
      // Approximate the search center from recorded sales. Offer the city containing
      // the nearest otherwise-qualifying sale, keeping every originally selected city.
      center.lat /= samples
      center.lng /= samples
      let city = ''
      let closest = Infinity
      for (const { match, blocker } of ranked) {
        if (blocker !== 'cities' || dismissed.has(match.home.id)) continue
        const distance = miles(center, match.home)
        if (distance < closest) {
          city = match.home.city
          closest = distance
        }
      }
      const extra = cityCounts.get(city)!
      alternatives.push({
        label: 'Also include ' + city,
        count: confirmed + extra,
        action: { type: 'refine', criteria: { cities: [...criteria.cities, city] } },
      })
    } else if (key === 'maxPrice' && prices.length) {
      const maxPrice = Math.ceil(prices.reduce((low, p) => Math.min(low, p)) / 50000) * 50000
      alternatives.push({
        label: 'Up to $' + maxPrice.toLocaleString('en-US'),
        count: confirmed + prices.filter((p) => p <= maxPrice).length,
        action: { type: 'refine', criteria: { maxPrice } },
      })
    } else if (key !== 'similarTo' && key !== 'priceType') {
      alternatives.push({ label: labels[key], count, action: { type: 'refine', remove: [key] } })
    }
  }
  return alternatives.sort((a, b) => b.count - a.count)
}

export function search(homes: Home[], previous: SearchState | undefined, action: Action): Result {
  if (action.id && !homes.some((home) => home.id === action.id)) throw new Error('Unknown home ID')
  const state = update(previous, action)
  const criteria = state.temporary ?? state.base
  const byId = new Map(homes.map((home) => [home.id, home]))
  const referenceId = criteria.similarTo ?? state.preferences.similarTo
  const reference = referenceId ? byId.get(referenceId) : undefined
  if (referenceId && !reference) throw new Error('Unknown reference home ID')
  for (const c of [criteria, state.preferences]) {
    if (c.relativeTo && !byId.has(c.relativeTo.id)) throw Error('Unknown reference home ID')
  }
  const ranked = homes.map((home) => evaluate(home, criteria, state.preferences, byId, reference))
  const dismissed = new Set(state.dismissed)
  const ordered = ranked
    .filter(({ match }) => !match.conflicts.length && !dismissed.has(match.home.id))
    .sort((a, b) => a.match.unknown.length - b.match.unknown.length || b.score - a.score)
  const recommendations = shortlist(ordered)
  const matches = ordered.map(({ match }) => match)
  // Tab and shortlist membership survive filters, but fit always reflects the latest requirements.
  const tracked = new Set([...state.saved, ...state.open, ...(state.ids ?? []), state.selected])
  const trackedById = new Map(
    ranked.filter(({ match }) => tracked.has(match.home.id)).map(({ match }) => [match.home.id, match]),
  )
  const resolve = (ids: string[]) => ids.flatMap((id) => trackedById.get(id) ?? [])
  const saved = resolve(state.saved)
  const open = resolve(state.open)
  const selected = state.selected ? trackedById.get(state.selected) : undefined
  const comps = comparableSales(homes, selected?.home)
  const suggestions = suggest(state, saved, byId)
  const areas = areasFor(matches, criteria, state.preferences, nearest)
  const checklist = checklistFor(selected, criteria, state.preferences)

  if (state.ids?.some((id) => !byId.has(id) || dismissed.has(id)))
    throw Error('Choose valid, visible home IDs to compare.')
  const compared = state.scope === 'open' ? open : state.scope === 'saved' ? saved : resolve(state.ids ?? [])
  const comparison = compare(compared, criteria, state.preferences)
  const confirmed = areas.reduce((sum, area) => sum + area.count, 0)
  const alternatives = relax(ranked, criteria, dismissed).map((option) => ({
    ...option,
    gain: option.count - confirmed,
  }))
  if (criteria.maxMiles != null && (criteria.near || criteria.anchor)) {
    const radius = Math.floor(criteria.maxMiles * 4 + 1) / 4
    const gain = ranked.filter(
      ({ blocker, match }) =>
        blocker === 'maxMiles' &&
        !dismissed.has(match.home.id) &&
        (!criteria.near || (nearest(match.home, criteria.near)?.distance ?? Infinity) <= radius) &&
        (!criteria.anchor || miles(match.home, criteria.anchor) <= radius),
    ).length
    if (gain)
      alternatives.unshift({
        label:
          'Within ' +
          radius +
          ' mi of ' +
          [criteria.near, criteria.anchor?.name].filter(Boolean).join(' and '),
        gain,
        count: confirmed + gain,
        action: { type: 'refine', criteria: { maxMiles: radius } },
      })
  }
  return {
    state,
    criteria,
    matches,
    saved,
    selected,
    open,
    compared,
    comparison,
    checklist,
    alternatives,
    recommendations,
    comps,
    areas,
    suggestions,
  }
}
