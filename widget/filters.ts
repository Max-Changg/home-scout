import type { Action, Criteria, Result } from '../contract'
import { labels } from './guided/BuyerProfile'
import { conditionFields } from './guided/Conditions'
import { questions } from './guided/questions'

export type FilterRow = {
  id: string
  field: keyof Criteria
  title: string
  value: string
  preferred: boolean
  editable: boolean
  changed: boolean
  index?: number
  distance?: number
  detail?: string
}

const rooms = ['minBeds', 'minBaths'] as const

export function filterRows(result: Result): FilterRow[] {
  const { state, criteria } = result
  const previous = state.history?.[0]
  const titles: Partial<Record<keyof Criteria, string>> = {
    ...conditionFields,
    ...Object.fromEntries(questions(result).map((q) => [q.key, q.field])),
    cities: 'Location',
    minBeds: 'Beds & baths',
  }
  const rows: FilterRow[] = []
  function collect(source: Criteria, preferred: boolean) {
    const prior = preferred ? previous?.preferences : previous?.base
    const values = labels(source)
    const changed = (key: keyof Criteria) =>
      !!prior &&
      previous?.revision === state.revision - 1 &&
      JSON.stringify(prior[key]) !== JSON.stringify(source[key])
    function add(field: keyof Criteria, value: string, extra?: Partial<FilterRow>) {
      rows.push({
        id: [preferred ? 'preference' : 'filter', field, extra?.index].join('-'),
        field,
        title: titles[field] ?? value,
        value: preferred ? 'Prefer · ' + value : value,
        preferred,
        editable: !!titles[field],
        changed: changed(field),
        ...extra,
      })
    }
    function place(field: 'near' | 'anchor' | 'proximity', name: string, distance?: number, index?: number) {
      const title = name.charAt(0).toUpperCase() + name.slice(1)
      const value = distance == null ? 'Near ' + title : title + ' within ' + distance + ' mi'
      add(field, value, {
        title,
        distance,
        index,
        // Splitting a shared radius needs one slot without changing ranking weights.
        editable:
          field === 'proximity' ||
          !source.near ||
          !source.anchor ||
          ((source.proximity?.length ?? 0) < 8 && !source.weights?.near && !source.weights?.proximity),
        detail: distance == null ? 'Any distance' : 'Within ' + distance + ' mi',
        changed:
          field === 'proximity'
            ? changed(field) && !prior?.proximity?.some((p) => p.near === name && p.maxMiles === distance)
            : changed(field) || changed('maxMiles'),
      })
    }
    for (const field of Object.keys(values) as (keyof typeof values)[]) {
      const value = values[field]
      if (field === 'minBeds') {
        const counts = rooms
          .map((key) => values[key])
          .filter(Boolean)
          .join(' · ')
        if (counts) add(field, counts, { changed: rooms.some(changed) })
      } else if (field === 'proximity') {
        source.proximity?.forEach((p, index) => place(field, p.near, p.maxMiles, index))
      } else if (field === 'near' && source.near) place(field, source.near, source.maxMiles)
      else if (field === 'anchor' && source.anchor) place(field, source.anchor.name, source.maxMiles)
      else if (field === 'maxMiles') {
        if (!source.near && !source.anchor && source.maxMiles != null)
          add(field, 'Within ' + source.maxMiles + ' mi', { editable: false })
      } else if (field === 'minBaths' || !value || (field === 'priceType' && value === 'sold')) continue
      else add(field, value)
    }
  }
  collect(criteria, false)
  if (!state.temporary) collect(state.preferences, true)
  return rows
}

// The search action removes keys from both groups before applying each patch.
function refineFilter(
  result: Result,
  row: FilterRow,
  patch: Criteria,
  remove: (keyof Criteria)[] = [],
): Action {
  const other = row.preferred ? result.criteria : result.state.preferences
  const keep = Object.fromEntries(remove.filter((key) => key in other).map((key) => [key, other[key]]))
  return {
    type: 'refine',
    skip: row.field,
    ...(remove.length ? { remove } : {}),
    ...(Object.keys(keep).length ? { [row.preferred ? 'criteria' : 'preferences']: keep } : {}),
    ...(Object.keys(patch).length ? { [row.preferred ? 'preferences' : 'criteria']: patch } : {}),
  }
}

export function updateRooms(result: Result, row: FilterRow, beds?: number, baths?: number) {
  const source = row.preferred ? result.state.preferences : result.criteria
  const patch: Criteria = {}
  if (beds != null) patch.minBeds = beds
  if (baths != null) patch.minBaths = baths
  return refineFilter(
    result,
    row,
    patch,
    rooms.filter((key) => key in source && !(key in patch)),
  )
}

export function setDistance(result: Result, row: FilterRow, miles: number) {
  const source = row.preferred ? result.state.preferences : result.criteria
  // A named place and a pinned address share maxMiles. Move the place to its
  // own radius when the buyer changes either one.
  if (row.field !== 'proximity' && source.near && source.anchor && source.maxMiles !== miles) {
    const place = { near: source.near, maxMiles: row.field === 'near' ? miles : source.maxMiles }
    const proximity = [...(source.proximity ?? []), place]
    return refineFilter(result, row, row.field === 'near' ? { proximity } : { proximity, maxMiles: miles }, [
      'near',
    ])
  }
  if (row.field !== 'proximity') return refineFilter(result, row, { maxMiles: miles })
  const proximity = source.proximity!.map((p, i) => (i === row.index ? { ...p, maxMiles: miles } : p))
  return refineFilter(result, row, { proximity })
}

export function removeFilter(result: Result, row: FilterRow) {
  if (row.field === 'minBeds') return updateRooms(result, row)
  if (row.field === 'proximity') {
    const source = row.preferred ? result.state.preferences : result.criteria
    const proximity = source.proximity!.filter((_, i) => i !== row.index)
    if (proximity.length) return refineFilter(result, row, { proximity })
  }
  return refineFilter(result, row, {}, [row.field])
}
