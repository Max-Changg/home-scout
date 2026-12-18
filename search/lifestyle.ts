import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { z } from 'zod'
import type { Action, Result } from '../contract'
import type { ChatQuestion } from './questions'

const topic = z.object({
  keywords: z.array(z.string().min(1)).min(1),
  title: z.string(),
  detail: z.string(),
})
const guide = z
  .object({ quiet: topic, walkable: topic })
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
      (action.skip === 'lifestyle:' + kind ||
        (kind === 'quiet' && (action.skip === 'answered:quiet' || action.criteria?.minFreewayMiles != null)))
    )
      pending.delete(term)
  }
  if (pending.size > 10) throw Error('Choose up to ten unconfirmed preferences.')
  if (action.inferred || pending.size !== previous.length || previous.some((term) => !pending.has(term)))
    action.inferred = [...pending]
}

export function lifestyleQuestion({ state, criteria }: Result): ChatQuestion | undefined {
  if (state.temporary) return
  for (const term of state.inferred) {
    const kind = intent(term)
    if (!kind) continue
    if (kind === 'quiet' && (criteria.minFreewayMiles ?? state.preferences.minFreewayMiles) != null) continue
    if (kind === 'walkable' && (criteria.proximity?.length ?? 0) >= 8) continue
    const { title, detail } = guide[kind]
    const labels =
      kind === 'quiet' ? ['0.5+ mi', '1+ mi', '2+ mi', 'Don’t care'] : ['Grocery store', 'Park', 'School']
    return {
      kind,
      key: 'lifestyle:' + kind,
      title,
      detail,
      multiple: false,
      options: labels.map((label) => ({ label })),
    }
  }
}
