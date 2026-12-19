import { amenityLabels } from './destinations'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { z } from 'zod'
import { roadRanges, type Action, type Result } from '../contract'
import { roadLabel, roadRangeFor } from './distance'
import { nearest } from './index'
import type { ChatQuestion } from './questions'

const topic = z.object({
  keywords: z.array(z.string().min(1)).min(1),
  title: z.string(),
  detail: z.string(),
})
const guide = z
  .object({ quiet: topic, walkable: topic, combined: topic.omit({ keywords: true }) })
  .parse(parse(readFileSync(new URL('./lifestyle.yaml', import.meta.url), 'utf8')))

function intent(phrase: string) {
  // Match complete positive phrases, so "not quiet" and "unwalkable" never trigger a card.
  const key = phrase
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
  if (guide.quiet.keywords.includes(key)) return 'quiet'
  if (guide.walkable.keywords.includes(key)) return 'walkable'
}

// Keep subjective keywords out of the property facts until the buyer picks a distance or place.
export function clarifyLifestyle(action: Action, previous: string[] = []) {
  if (action.type !== 'refine') return
  const pending = new Set(action.inferred ?? previous)
  for (const filter of [action.criteria, action.preferences]) {
    if (!filter?.keywords?.some(intent)) continue
    filter.keywords = filter.keywords.filter((term) => {
      if (!intent(term)) return true
      pending.add(term)
      return false
    })
    if (!filter.keywords.length) delete filter.keywords
  }
  for (const term of pending) {
    const kind = intent(term)
    if (
      kind &&
      (action.skip === 'lifestyle:combined' ||
        action.skip === 'lifestyle:' + kind ||
        (kind === 'quiet' && (action.criteria?.roadRange || action.criteria?.minFreewayMiles != null)))
    )
      pending.delete(term)
  }
  if (pending.size > 10) throw Error('Choose up to ten unconfirmed preferences.')
  if (action.inferred || pending.size !== previous.length || previous.some((term) => !pending.has(term)))
    action.inferred = [...pending]
}

// Count intersections over all confirmed homes before pagination. Only send aggregate counts.
function combinedQuestion({ matches, criteria }: Result): ChatQuestion {
  const required = criteria.proximity ?? []
  const destinations = ['supermarket', 'park'].filter(
    (near) =>
      !(criteria.near === near && (criteria.maxMiles ?? Infinity) <= 0.5) &&
      !required.some((p) => p.near === near && (p.maxMiles ?? Infinity) <= 0.5),
  )
  const groups: string[][] = [[], ...destinations.map((p) => [p])]
  if (destinations.length === 2 && required.length <= 6) groups.push(destinations)
  const homes = matches.filter((m) => !m.unknown.length).map((m) => m.home)
  const previews = groups.flatMap((places) => {
    const nearby = homes.filter((home) =>
      places.every((place) => (nearest(home, place)?.distance ?? Infinity) <= 0.5),
    )
    return [
      ...(places.length ? [{ places, count: nearby.length }] : []),
      ...roadRanges.map((roadRange) => ({
        places,
        roadRange,
        count: nearby.filter((home) => roadRangeFor(home.freewayMiles) === roadRange).length,
      })),
    ]
  })
  return {
    kind: 'lifestyle',
    key: 'lifestyle:combined',
    ...guide.combined,
    distanceTitle: guide.quiet.title,
    distanceDetail: guide.quiet.detail,
    multiple: true,
    options: [
      { label: 'Away from highways' },
      ...destinations.map((near) => ({
        label: near === 'supermarket' ? 'Groceries nearby' : 'A park nearby',
        near,
      })),
    ],
    previews,
  }
}

export function lifestyleQuestion(result: Result): ChatQuestion | undefined {
  const { state, criteria } = result
  if (state.temporary) return
  const topics = state.inferred.map(intent)
  const quiet =
    topics.includes('quiet') &&
    !criteria.roadRange &&
    !state.preferences.roadRange &&
    (criteria.minFreewayMiles ?? state.preferences.minFreewayMiles) == null
  const walkable = topics.includes('walkable') && (criteria.proximity?.length ?? 0) < 8
  if (quiet && walkable) return combinedQuestion(result)
  if (quiet || walkable) {
    const kind = quiet ? 'quiet' : 'walkable'
    const { title, detail } = guide[kind]
    return {
      kind,
      key: 'lifestyle:' + kind,
      title,
      detail,
      multiple: kind === 'walkable',
      options: kind === 'quiet'
        ? roadRanges.map((range) => ({ label: roadLabel(range) }))
        : Object.entries(amenityLabels).map(([near, label]) => ({ near, label })),
    }
  }
}
