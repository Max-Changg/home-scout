import type { Action, Criteria, Home, Match, Place, Result, SearchState } from '../contract'

const norm = (value: string) => value.trim().toLowerCase()

function change(criteria: Criteria, patch: Criteria | undefined, remove: Action['remove']) {
  const next = { ...criteria }
  for (const key of remove ?? []) delete next[key]
  Object.assign(next, patch)
  if (patch?.states) next.states = patch.states.map((name) => (norm(name) === 'california' ? 'CA' : name))
  if (patch?.near) {
    const name = norm(patch.near)
    if (/^(tennis|pickleball) courts?$/.test(name)) next.near = name.split(' ')[0]
    else if (/^(grocery stores?|groceries|supermarkets?)$/.test(name)) next.near = 'supermarket'
    else if (/^(swimming )?pools?$/.test(name)) next.near = 'pool'
    else if (/^(walking )?trails?$/.test(name)) next.near = 'trail'
    else if (/^(playgrounds|parks)$/.test(name)) next.near = name.slice(0, -1)
  }
  if (!next.anchor && !next.near && (remove?.includes('near') || remove?.includes('anchor')))
    delete next.maxMiles
  return next
}

function update(previous: SearchState | undefined, action: Action): SearchState {
  const revision = (previous?.revision ?? 0) + 1
  const state: SearchState =
    previous && action.type !== 'reset'
      ? { ...previous, revision }
      : {
          base: {},
          preferences: {},
          inferred: [],
          viewed: [],
          saved: [],
          dismissed: [],
          mode: 'results',
          revision,
        }
  const { type, id } = action
  const include = (ids: string[]) => (id && !ids.includes(id) ? [...ids, id] : ids)
  const exclude = (ids: string[]) => ids.filter((item) => item !== id)
  switch (type) {
    case 'refine':
      state.base = change(state.base, action.criteria, action.remove)
      state.preferences = change(state.preferences, action.preferences, action.remove)
      state.inferred = action.inferred ?? state.inferred
      delete state.temporary
      state.mode = 'results'
      break
    case 'explore':
      state.temporary = change(state.temporary ?? state.base, action.criteria, action.remove)
      state.mode = 'results'
      break
    case 'back':
      delete state.temporary
      state.mode = 'results'
      break
    case 'select':
      if (id) state.selected = id
      else delete state.selected
      state.viewed = include(state.viewed)
      break
    case 'save':
    case 'restore':
      if (type === 'save' || (id && state.dismissedSaved?.includes(id))) state.saved = include(state.saved)
      state.dismissed = exclude(state.dismissed)
      state.dismissedSaved = exclude(state.dismissedSaved ?? [])
      break
    case 'unsave':
      state.saved = exclude(state.saved)
      state.dismissedSaved = exclude(state.dismissedSaved ?? [])
      break
    case 'dismiss':
      if (id && state.saved.includes(id)) state.dismissedSaved = include(state.dismissedSaved ?? [])
      state.dismissed = include(state.dismissed)
      state.saved = exclude(state.saved)
      if (state.selected === id) delete state.selected
      break
    case 'compare':
    case 'saved':
    case 'results':
      state.mode = type
  }
  return state
}

type Point = Pick<Place, 'lat' | 'lng'>

export function miles(a: Point, b: Point) {
  const rad = Math.PI / 180
  const h =
    Math.sin(((a.lat - b.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((a.lng - b.lng) * rad) / 2) ** 2
  return 3958.8 * 2 * Math.asin(Math.sqrt(Math.min(1, h)))
}

function nearest(home: Home, near: string) {
  const key = norm(near)
  let closest: { name: string; distance: number } | undefined
  for (const place of home.places) {
    if (norm(place.kind) !== key && !norm(place.name).includes(key)) continue
    const distance = miles(home, place)
    if (!closest || distance < closest.distance) closest = { name: place.name, distance }
  }
  return closest
}

function propertyType(value: string) {
  const name = norm(value).replace(/[-_]+/g, ' ')
  if (/^single family( homes?| houses?| residences?)?$/.test(name)) return 'Single family'
  if (/^condo(minium)?s?$/.test(name)) return 'Condo'
  if (/^town ?(home|house)s?$/.test(name)) return 'Townhouse'
}

function evaluate(home: Home, criteria: Criteria, preferences: Criteria) {
  const match: Match = { home, reasons: [], unknown: [], conflicts: [] }
  let score = 0
  function assess(c: Criteria, required: boolean) {
    function check(passes: boolean | null, label: string) {
      if (passes) {
        if (!match.reasons.includes(label)) match.reasons.push(label)
        if (!required) score++
      } else if (required) {
        if (passes === null) match.unknown.push(label)
        else match.conflicts.push(label)
      }
    }
    if (c.cities?.length)
      check(
        c.cities.some((city) => norm(city) === norm(home.city)),
        home.city,
      )
    if (c.states?.length)
      check(
        c.states.some((code) => norm(code) === norm(home.state)),
        home.state,
      )
    function minimum(actual: number | null | undefined, limit: number | undefined, label: string) {
      if (limit !== undefined)
        check(actual == null ? null : actual >= limit, actual == null ? label : actual + ' ' + label)
    }
    minimum(home.beds, c.minBeds, 'beds')
    minimum(home.baths, c.minBaths, 'baths')
    minimum(home.sqft, c.minSqft, 'sq ft')
    minimum(home.freewayMiles, c.minFreewayMiles, 'mi from freeway')
    if (c.minYear !== undefined || c.maxYear !== undefined) {
      check(
        home.year == null ? null : home.year >= (c.minYear ?? 0) && home.year <= (c.maxYear ?? Infinity),
        home.year == null ? 'Year built' : 'Built in ' + home.year,
      )
    }
    for (const keyword of c.keywords ?? []) {
      const wanted = propertyType(keyword)
      const actual = home.type && propertyType(home.type)
      if (wanted && actual) check(wanted === actual, actual)
      else {
        // Unrelated attributes such as a balcony aren't ruled out by property type.
        const exact = home.type?.split(/[,/]+/).some((type) => norm(type) === norm(keyword))
        check(exact ? true : null, keyword)
      }
    }
    if (c.priceType)
      check(
        home.priceType === 'unknown' ? null : home.priceType === c.priceType,
        home.priceType === 'unknown' ? 'Price type' : home.priceType + ' price',
      )
    if (c.maxPrice !== undefined) {
      const price = home.priceType === 'unknown' ? null : home.price
      check(
        price === null ? null : price <= c.maxPrice,
        price === null ? 'Price' : home.priceType + ' $' + price.toLocaleString('en-US'),
      )
    }
    if (c.downstairs !== undefined)
      check(
        home.downstairs == null ? null : home.downstairs === c.downstairs,
        home.downstairs === false ? 'No downstairs bedroom' : 'Downstairs bedroom',
      )
    function proximity(name: string, distance: number) {
      const passes = c.maxMiles === undefined || distance <= c.maxMiles
      const label = distance.toFixed(2) + ' mi to ' + name + ' (straight line)'
      if (passes) {
        score += 1 / (1 + distance)
        if (!match.reasons.includes(label)) match.reasons.unshift(label)
      } else if (required) match.conflicts.push(label)
    }
    if (c.near) {
      const place = nearest(home, c.near)
      if (place) proximity(place.name, place.distance)
      else check(null, 'Distance to ' + c.near)
    }
    if (c.maxMiles !== undefined && !c.near && !c.anchor) check(null, 'Distance requires a destination')
    if (c.anchor) proximity(c.anchor.name, miles(home, c.anchor))
  }
  assess(criteria, true)
  assess(preferences, false)
  return { match, score }
}

function compare(saved: Match[], c: Criteria): Result['comparison'] {
  if (saved.length < 2) return []
  const rows: Result['comparison'] = []
  function row(label: string, read: (home: Home) => string | number | null | undefined) {
    rows.push({ label, values: saved.map(({ home }) => String(read(home) ?? 'Unknown')) })
  }
  row('Price', (h) =>
    h.price == null || h.priceType === 'unknown'
      ? null
      : '$' + h.price.toLocaleString('en-US') + ' ' + h.priceType,
  )
  row('Date', (h) => h.date || null)
  if (c.downstairs !== undefined)
    row('Downstairs bedroom', (h) => (h.downstairs == null ? null : h.downstairs ? 'Yes' : 'No'))
  if (c.near) {
    const near = c.near
    row(near + ' (straight line)', (h) => {
      const place = nearest(h, near)
      return place && place.distance.toFixed(2) + ' mi · ' + place.name
    })
  }
  if (c.anchor) {
    const anchor = c.anchor
    row(anchor.name + ' (straight line)', (h) => miles(h, anchor).toFixed(2) + ' mi')
  }
  if (c.minFreewayMiles !== undefined)
    row('Freeway', (h) => (h.freewayMiles == null ? null : h.freewayMiles + ' mi'))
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

// Measure each suggestion against exactly the same inventory and filters as the eventual click.
function relax(homes: Home[], criteria: Criteria, state: SearchState): Result['alternatives'] {
  const labels: Record<keyof Criteria, string> = {
    cities: 'All cities',
    states: 'All states',
    priceType: 'Any price type',
    maxPrice: 'Any price',
    minBeds: 'Any bedroom count',
    minBaths: 'Any bathroom count',
    minSqft: 'Any size',
    minYear: 'Include older homes',
    maxYear: 'Include newer homes',
    downstairs: 'Any bedroom layout',
    near: 'Any nearby amenities',
    minFreewayMiles: 'Any freeway distance',
    anchor: 'Remove location anchor',
    maxMiles: 'Any distance',
    keywords: 'Drop keywords',
  }
  return (Object.keys(criteria) as (keyof Criteria)[]).flatMap((key) => {
    const remove = [key]
    const relaxed = change(criteria, undefined, remove)
    const count = homes.filter((home) => {
      if (state.dismissed.includes(home.id)) return false
      const { match } = evaluate(home, relaxed, {})
      return !match.conflicts.length && !match.unknown.length
    }).length
    return count ? [{ label: labels[key], count, action: { type: 'explore' as const, remove } }] : []
  })
}

export function search(homes: Home[], previous: SearchState | undefined, action: Action): Result {
  if (action.id && !homes.some((home) => home.id === action.id)) throw new Error('Unknown home ID')
  const state = update(previous, action)
  const criteria = state.temporary ?? state.base
  const ranked = homes.map((home) => evaluate(home, criteria, state.preferences))
  const matches = ranked
    .filter(({ match }) => !match.conflicts.length && !state.dismissed.includes(match.home.id))
    .sort((a, b) => a.match.unknown.length - b.match.unknown.length || b.score - a.score)
    .map(({ match }) => match)
  const saved = state.saved.flatMap((id) => ranked.find((row) => row.match.home.id === id)?.match ?? [])
  const comparison = compare(saved, { ...state.preferences, ...criteria })
  const alternatives = matches.some((m) => !m.unknown.length) ? [] : relax(homes, criteria, state)
  return { state, criteria, matches, saved, comparison, alternatives }
}
