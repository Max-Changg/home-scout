import parks from './ingestion/parks.json' with { type: 'json' }
import amenities from './ingestion/places.json' with { type: 'json' }
import { z } from 'zod'
import type { Home, SearchState, Action } from './contract'
import { search } from './search/index'

const text = z.string().trim().min(1).max(150)
const range = z.number().nonnegative().finite()
const criteria = z
  .object({
    cities: z.array(text).max(20),
    states: z.array(text).max(20),
    priceType: z.enum(['asking', 'sold', 'assessed']),
    maxPrice: range,
    minBeds: range,
    minBaths: range,
    minSqft: range,
    minYear: range,
    maxYear: range,
    downstairs: z.boolean(),
    near: text,
    maxMiles: range,
    minFreewayMiles: range,
    keywords: z.array(text).max(20),
    anchor: z.object({ name: text, lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }),
  })
  .partial()
  .strict()
export const input = z
  .object({
    searchId: z
      .string()
      .uuid()
      .optional()
      .describe('Return the latest searchId unchanged on every follow-up. Omit only for a fresh search.'),
    revision: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('The latest revision for that search, including changes from the map.'),
    type: z.enum([
      'refine',
      'explore',
      'back',
      'select',
      'save',
      'unsave',
      'dismiss',
      'restore',
      'compare',
      'saved',
      'results',
      'reset',
    ]),
    id: text.optional().describe('Exact home ID. Use the latest selected ID for "this one".'),
    criteria: criteria
      .optional()
      .describe('Explicit requirements. Distances are straight-line miles. Send changed fields only.'),
    preferences: criteria
      .optional()
      .describe('Soft preferences for ranking. Never turn an inference into a requirement.'),
    inferred: z
      .array(text)
      .max(10)
      .optional()
      .describe('Tentative property preferences only. Do not include personal details.'),
    remove: z.array(criteria.keyof()).max(20).optional(),
  })
  .strict()

const sessions = new Map<string, { state: SearchState; expires: number }>()
export function act(homes: Home[], command: Action & { searchId?: string; revision?: number }) {
  const { searchId, revision, ...action } = input.parse(command)
  const now = Date.now()
  for (const [key, value] of sessions) if (value.expires <= now) sessions.delete(key)
  const last = searchId ? sessions.get(searchId) : undefined
  if (searchId && !last)
    throw Error('This search expired. Start a new search with the last confirmed criteria.')
  if (last && revision !== last.state.revision && action.type !== 'results')
    throw Error('Search changed. Call results for the latest revision before editing.')
  if (
    (action.type !== 'select' || action.id) &&
    ['select', 'save', 'unsave', 'dismiss', 'restore'].includes(action.type) &&
    !homes.some((h) => h.id === action.id)
  )
    throw Error('Choose a valid home ID from the current inventory.')
  const key = searchId ?? crypto.randomUUID()
  // Place exports only include each home's closest amenity of a kind.
  // An explicit name can point to a different park or supermarket.
  const names = new Set(
    [
      action.criteria?.near,
      action.preferences?.near,
      last?.state.base.near,
      last?.state.preferences.near,
      last?.state.temporary?.near,
    ]
      .map((n) => n?.toLowerCase())
      .filter(Boolean),
  )
  const named = names.size
    ? [...parks, ...amenities].filter(
        (p) => !p.name.includes('access unverified') && names.has(p.name.toLowerCase()),
      )
    : []
  const inventory = named.length ? homes.map((h) => ({ ...h, places: [...h.places, ...named] })) : homes
  const result = search(inventory, last?.state, action)
  if (!last && sessions.size >= 500) sessions.delete(sessions.keys().next().value!)
  sessions.set(key, { state: result.state, expires: now + 2 * 60 * 60 * 1000 })
  return { searchId: key, result }
}
