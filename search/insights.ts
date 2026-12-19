import type { Criteria, Home, Match, Result } from '../contract'
import { miles } from './distance'

function median(values: number[]) {
  if (!values.length) return null
  values.sort((a, b) => a - b)
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2
}

function unitPrices(homes: Home[]) {
  const prices = homes.flatMap((h) =>
    h.priceType === 'sold' && h.price != null && h.sqft != null && h.sqft > 0 ? h.price / h.sqft : [],
  )
  return {
    medianPricePerSqft: median(prices),
    averagePricePerSqft: prices.length ? prices.reduce((sum, price) => sum + price, 0) / prices.length : null,
  }
}

function salePrices(homes: Home[]) {
  const prices = homes.flatMap((h) => (h.priceType === 'sold' && h.price != null ? h.price : []))
  const medianPrice = median(prices)
  // The median helper sorts in place. Avoid presenting a range for tiny groups.
  const middleHalf: [number, number] | undefined =
    prices.length >= 8
      ? [prices[Math.floor(prices.length / 4)], prices[Math.ceil((prices.length * 3) / 4) - 1]]
      : undefined
  return { medianPrice, middleHalf }
}

function destinations(criteria: Criteria, preferences: Criteria) {
  const names = [criteria, preferences].flatMap((c) => [
    c.near,
    ...(c.proximity ?? []).map((p) => p.near),
    ...(c.anyProximity ?? []).map((p) => p.near),
  ])
  return [...new Set(names.filter((value): value is string => !!value))]
}

export function checklistFor(selected: Match | undefined, criteria: Criteria, preferences: Criteria) {
  if (!selected) return []
  const home = selected.home
  const items = ['Check current availability and price with the listing agent.']
  if ((criteria.downstairs ?? preferences.downstairs) !== undefined && home.downstairs == null)
    items.push('Request a floor plan and check bedroom, bathroom and step-free access on the entry level.')
  for (const fact of selected.unknown) {
    if (fact !== 'Downstairs bedroom') items.push('Verify the missing detail with the agent — ' + fact + '.')
  }
  if (destinations(criteria, preferences).length || criteria.anchor || preferences.anchor)
    items.push('Check public access, opening hours and the actual route to your destinations.')
  if (
    home.freewayMiles != null &&
    (home.freewayMiles <= 0.5 ||
      criteria.roadRange ||
      preferences.roadRange ||
      criteria.minFreewayMiles != null ||
      preferences.minFreewayMiles != null)
  )
    items.push('Listen for traffic during rush hour. Highway distance alone cannot establish noise.')
  if (home.features?.monthly || home.features?.hoaQuote)
    items.push('Confirm current HOA dues, what they cover, reserves and pending special assessments.')
  else if (home.type === 'Condo' || home.type === 'Townhouse')
    items.push('Ask for any HOA fees, reserve report and pending special assessments.')
  return items
}

export function areasFor(
  matches: Match[],
  criteria: Criteria,
  preferences: Criteria,
  nearest: (home: Home, near: string) => { distance: number } | undefined,
) {
  const names = destinations(criteria, preferences)
  const groups = new Map<string, Home[]>()
  for (const { home, unknown } of matches) {
    if (unknown.length) continue
    const list = groups.get(home.city)
    if (list) list.push(home)
    else groups.set(home.city, [home])
  }
  return [...groups]
    .map(([city, homes]) => ({
      city,
      count: homes.length,
      ...salePrices(homes),
      medianSqft: median(homes.flatMap((h) => h.sqft ?? [])),
      ...unitPrices(homes),
      medianFreewayMiles: median(homes.flatMap((h) => h.freewayMiles ?? [])),
      amenities: names.flatMap((name) => {
        const distances = homes.flatMap((h) => nearest(h, name)?.distance ?? [])
        const medianMiles = median(distances)
        return medianMiles === null ? [] : [{ name, medianMiles, count: distances.length }]
      }),
    }))
    .sort((a, b) => b.count - a.count || a.city.localeCompare(b.city))
}

function addressKey(home: Home) {
  return [home.state, home.city, home.address]
    .map((value) =>
      value
        .toLowerCase()
        .replace(/[.,]/g, '')
        .replace(/\b(?:unit|apt|apartment)\s*#?\s*|#\s*/g, ' unit ')
        .trim()
        .replace(/\s+/g, ' '),
    )
    .join('|')
}

// Compare only documented sales available at the time of the reference transaction.
export function comparableSales(homes: Home[], subject?: Home): Result['comps'] {
  if (
    !subject?.type ||
    !subject.sqft ||
    subject.price == null ||
    subject.priceType !== 'sold' ||
    subject.beds == null ||
    subject.baths == null
  )
    return []
  const sold = Date.parse(subject.date)
  const comps: NonNullable<Result['comps']> = []
  for (const home of homes) {
    if (
      home.id === subject.id ||
      home.priceType !== 'sold' ||
      home.price == null ||
      home.type !== subject.type ||
      !home.sqft ||
      home.beds == null ||
      home.baths == null ||
      Math.abs(home.sqft / subject.sqft - 1) > 0.25 ||
      Math.abs(home.beds - subject.beds) > 1 ||
      Math.abs(home.baths - subject.baths) > 1
    )
      continue
    const days = (sold - Date.parse(home.date)) / 86400000
    if (!(days >= 0 && days <= 365)) continue
    const distance = miles(home, subject)
    if (distance <= 3) comps.push({ home, miles: distance, difference: home.price - subject.price })
  }
  const seen = new Set([addressKey(subject)])
  const distinct: NonNullable<Result['comps']> = []
  for (const comp of comps.sort((a, b) => a.miles - b.miles || b.home.date.localeCompare(a.home.date))) {
    const key = addressKey(comp.home)
    if (seen.has(key)) continue
    seen.add(key)
    distinct.push(comp)
    if (distinct.length === 3) break
  }
  return distinct
}

type Ranked = { match: Match; score: number }
const dollars = (value: number) => '$' + Math.abs(value).toLocaleString('en-US')

function tradeoff(home: Home, first: Home) {
  const facts: string[] = []
  if (
    home.priceType === first.priceType &&
    home.priceType !== 'unknown' &&
    home.price != null &&
    first.price != null &&
    home.price !== first.price
  ) {
    facts.push(dollars(home.price - first.price) + (home.price > first.price ? ' more' : ' less'))
  }
  if (home.sqft && first.sqft && home.sqft !== first.sqft) {
    facts.push(
      Math.abs(home.sqft - first.sqft).toLocaleString('en-US') +
        ' sq ft ' +
        (home.sqft > first.sqft ? 'larger' : 'smaller'),
    )
  }
  return facts.length ? facts.join(', ') + ' than ' + first.address : ''
}

// Preserve ranking when a preference separates homes. For broad ties, show representative
// prices and floor areas so a single outlier cannot define a buyer's starting point.
export function shortlist(ordered: Ranked[]) {
  const picks: NonNullable<Result['recommendations']> = []
  const top: Ranked[] = []
  for (const row of ordered) {
    if (row.match.unknown.length || row.score !== ordered[0].score) break
    if (row.match.home.priceType === 'sold' && row.match.home.price) top.push(row)
  }
  const labels: string[] = []
  function lead(row: Ranked | undefined, label: string) {
    if (!row) return
    ordered.splice(labels.length, 0, ordered.splice(ordered.indexOf(row), 1)[0])
    labels.push(label)
  }
  if (top.length >= 6) {
    const byPrice = top.sort((a, b) => a.match.home.price! - b.match.home.price!)
    const center = byPrice[Math.floor(top.length / 2)]
    const price = center.match.home.price!
    const band = byPrice.filter((row) => Math.abs(row.match.home.price! / price - 1) <= 0.25)
    const cheaper = band.filter((row) => row.match.home.price! < price)
    function middle(rows: Ranked[], avoid: string[]) {
      const others = rows.filter((row) => !avoid.includes(row.match.home.city))
      const candidates = others.length ? others : rows
      return candidates[Math.floor(candidates.length / 2)]
    }
    const lower = middle(cheaper, [center.match.home.city])
    const bigger = band
      .filter((row) => row !== lower && row.match.home.sqft! > center.match.home.sqft!)
      .sort((a, b) => a.match.home.sqft! - b.match.home.sqft!)
    const spacious = middle(bigger, [center.match.home.city, lower?.match.home.city])
    lead(center, 'Midrange sale')
    lead(lower, 'Lower price')
    lead(spacious, 'More space')
  } else if (ordered.length >= 6 && top.length) {
    // Keep the leading fit and choose the highest-ranked verified alternative for each tradeoff.
    ordered = ordered.slice(0, 12)
    const first = top[0]
    const home = first.match.home
    const options = ordered
      .slice(1, 12)
      .filter(
        (row) =>
          !row.match.unknown.length && row.match.home.priceType === 'sold' && row.match.home.price != null,
      )
    const cheaper = options.find((row) => row.match.home.price! < home.price!)
    const larger = options.find((row) => row !== cheaper && home.sqft && row.match.home.sqft! > home.sqft)
    lead(first, 'Top match')
    lead(cheaper, 'Lower price')
    lead(larger, 'More space')
  }
  for (const { match } of ordered.slice(0, 3)) {
    if (match.unknown.length) break
    const { home, reasons } = match
    const first = ordered[0].match.home
    const evidence =
      reasons.find((r) => r.includes('mi ')) ?? reasons.find((r) => !r.includes('$')) ?? home.city
    const context =
      picks.length === 0
        ? home.price != null && home.priceType !== 'unknown'
          ? home.priceType + ' ' + dollars(home.price)
          : home.type
        : tradeoff(home, first)
    const label = labels[picks.length] ?? (picks.length === 0 ? 'Top match' : 'Alternative ' + picks.length)
    picks.push({ id: home.id, label, reason: [evidence, context].filter(Boolean).join(' · ') })
  }
  return picks
}
