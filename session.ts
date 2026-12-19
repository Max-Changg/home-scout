import { gallery, photoInput } from './photos'
import { amenity, amenityLabels, coveragePrefix, schoolKind } from './search/destinations'
import { schoolNames, withSchools } from './search/schools'
import parks from './ingestion/parks.json' with { type: 'json' }
import amenities from './ingestion/places.json' with { type: 'json' }
import { z } from 'zod'
import { galleriesFor, roadRanges, weightedFields, type Home, type SearchState, type Action } from './contract'
import { pageResult } from './search/page'
import { clarifyLifestyle, lifestyleQuestion } from './search/lifestyle'
import { introSteps, starterQuestion, type Intro } from './search/intro'
import { areaSearch, memoryQuestion, type Buyer } from './search/memory'
import { nextQuestion } from './search/questions'
import { search } from './search/index'

const text = z.string().trim().min(1).max(150)
const range = z.number().nonnegative().finite()
const latitude = z.number().min(-90).max(90)
const longitude = z.number().min(-180).max(180)
const places = z.array(z.object({ near: text, maxMiles: range.optional() }).strict()).max(8)
const criteria = z
  .object({
    cities: z.array(text).max(20),
    states: z.array(text).max(20),
    bounds: z
      .object({ west: longitude, east: longitude, north: latitude, south: latitude })
      .refine((b) => b.west <= b.east && b.north >= b.south),
    similarTo: text,
    proximity: places,
    anyProximity: places
      .min(1)
      .describe('Any one of these places qualifies. Each radius is in straight-line miles.'),
    excludeTypes: z.array(text).min(1).max(8),
    budget: z
      .object({ target: range, ceiling: range, minBeds: z.number().int().positive().optional() })
      .strict()
      .refine((b) => b.ceiling >= b.target, 'Budget ceiling must be at least the target')
      .describe('Allow more than target only up to ceiling. Optional minBeds applies only above target.'),
    relativeTo: z
      .object({ id: text, minExtraSqft: range.optional(), minSavings: range.optional() })
      .strict()
      .refine((r) => r.minExtraSqft != null || r.minSavings != null, 'Specify savings or extra floor area'),
    weights: z
      .partialRecord(z.enum(weightedFields), z.number().int().min(1).max(5))
      .describe(
        'Use only for an explicit sorting request, with equal weight for all selected directions. Use maxPrice, minSqft, minYear or minFreewayMiles alone for directional ranking.',
      ),
    priceType: z.enum(['asking', 'sold', 'assessed']),
    maxPrice: range,
    maxMonthlyHoa: range.describe('Maximum historical HOA dues in USD per month. Quarterly dues count as one third. Unknown amounts or periods cannot confirm a match.'),
    minBeds: range,
    minBaths: range,
    minSqft: range,
    minYear: range,
    maxYear: range,
    downstairs: z.boolean(),
    near: text,
    maxMiles: range,
    minFreewayMiles: range.describe('Explicit minimum distance to a mapped highway in miles.'),
    roadRange: z
      .enum(roadRanges)
      .describe(
        'Straight-line miles to the nearest mapped highway. Exactly 1 and 2 go in the farther range. Replaces minFreewayMiles.',
      ),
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
      'open',
      'close',
      'comps',
      'save',
      'unsave',
      'compare',
      'saved',
      'results',
      'sync',
      'recall',
      'reset',
    ]),
    offset: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Zero-based page offset. Use multiples of 12 with results.'),
    historyRevision: z.number().int().positive().optional(),
    resumeSaved: z
      .array(text)
      .max(500)
      .optional()
      .describe('Only when restarting an expired search, carry over the explicitly saved home IDs.'),
    skip: text.optional().describe('Dismiss a guided question by its key'),
    id: text.optional().describe('Exact home ID. Use the latest selected ID for "this one".'),
    scope: z.enum(['saved', 'open', 'choose']).optional().describe('For compare only. Omit if ambiguous.'),
    ids: z.array(text).min(2).optional().describe('Specific distinct home IDs for compare, in order.'),
    criteria: criteria
      .optional()
      .describe(
        'Default for any stated search criteria unless the buyer explicitly makes them flexible. Distances are straight-line miles. Send changed fields only.',
      ),
    preferences: criteria
      .optional()
      .describe(
        'Only explicitly flexible preferences for ranking. Never weaken criteria because results are scarce.',
      ),
    inferred: z
      .array(text)
      .max(10)
      .optional()
      .describe('Tentative property preferences only. Do not include personal details.'),
    remove: z.array(criteria.keyof()).max(30).optional(),
  })
  .strict()

const sessions = new Map<
  string,
  { owner?: string; state: SearchState; expires: number; offset: number; intro?: Intro }
>()
// A visible dashboard can check for changes without renewing a session or rescanning the inventory.
export function currentRevision(searchId: string, owner?: string) {
  const session = sessions.get(searchId)
  return session && session.owner === owner && session.expires > Date.now()
    ? session.state.revision
    : undefined
}

// A photo search can finish after the buyer has selected or saved a different home.
export function attachPhotos(homes: Home[], request: z.infer<typeof photoInput>, owner?: string) {
  const { searchId, id } = request
  const session = sessions.get(searchId)
  if (!session || session.owner !== owner || session.expires <= Date.now())
    throw Error('This search expired.')
  const { state } = session
  const home = homes.find((h) => h.id === id)
  if (!home || !(state.viewed.includes(id) || state.saved.includes(id))) throw Error('Open this home first.')
  const entry = gallery(home, request)
  const prior = galleriesFor(home, state) ?? []
  const existing = prior.find(
    (item) => item.source === entry.source && (!entry.year || !item.year || item.year === entry.year),
  )
  entry.year ??= existing?.year
  const byUrl = new Map([...(existing?.photos ?? []), ...entry.photos].map((photo) => [photo.url, photo]))
  entry.photos = [...byUrl.values()].slice(0, 6)
  const entries = [entry, ...prior.filter((item) => item !== existing)].slice(0, 3)
  session.state = { ...state, galleries: { ...state.galleries, [id]: entries }, revision: state.revision + 1 }
  return { searchId, revision: session.state.revision, address: home.address, gallery: entry }
}

type Command = Action & { searchId?: string; revision?: number }

function evaluate(homes: Home[], command: Command, buyer?: Buyer) {
  const { searchId, revision, ...action } = input.parse(command)
  const now = Date.now()
  for (const [key, value] of sessions) if (value.expires <= now) sessions.delete(key)
  const last = searchId ? sessions.get(searchId) : undefined
  if (searchId && (!last || last.owner !== buyer?.owner))
    throw Error('This search expired. Start a new search with the last confirmed criteria.')
  const stale = last && revision !== last.state.revision
  if (stale && action.type === 'results') action.type = 'sync'
  // Reapply additive intent by immutable ID. Never replay stale destructive changes.
  if (
    stale &&
    action.type !== 'sync' &&
    !(
      revision &&
      revision < last.state.revision &&
      action.id &&
      (action.type === 'save' ||
        (action.type === 'select' && last.state.mode !== 'compare' && !last.state.activeTab))
    )
  )
    throw Error('Search changed. Refresh to see the latest homes.')
  if (
    action.type === 'recall' ||
    (action.type === 'back' && !last?.state.temporary && last?.state.history?.length)
  ) {
    const prior =
      action.type === 'back'
        ? last?.state.history?.[0]
        : last?.state.history?.find((h) => h.revision === action.historyRevision)
    if (!prior) throw Error('That search is no longer in your history.')
    action.criteria = prior.base
    action.preferences = prior.preferences
    action.offset = prior.offset
  }
  if (action.type !== 'compare' && (action.scope || action.ids)) throw Error('Use compare to choose homes.')
  if (action.ids && new Set(action.ids).size !== action.ids.length) throw Error('Choose distinct homes.')
  if (
    (action.type !== 'select' || action.id) &&
    ['select', 'open', 'close', 'save', 'unsave'].includes(action.type) &&
    !homes.some((h) => h.id === action.id)
  )
    throw Error('Choose a valid home ID from the current inventory.')
  if (action.resumeSaved) {
    if (searchId || action.type !== 'refine') throw Error('Only resume saved homes on a fresh search.')
    const ids = new Set(homes.map((h) => h.id))
    action.resumeSaved = [...new Set(action.resumeSaved)].filter((id) => ids.has(id))
  }
  clarifyLifestyle(action, last?.state.inferred)
  const key = searchId ?? crypto.randomUUID()
  // Place exports only include each home's closest amenity of a kind.
  // An explicit name can point to a different park or supermarket.
  function destinations(filter?: Action['criteria']) {
    return [
      ...(filter?.near ? [filter.near] : []),
      ...(filter?.proximity ?? []).map((p) => p.near),
      ...(filter?.anyProximity ?? []).map((p) => p.near),
    ].map((name) => name.toLowerCase())
  }
  const requestedPlaces = [action.criteria, action.preferences].flatMap(destinations)
  const names = new Set([
    ...requestedPlaces,
    ...[last?.state.base, last?.state.temporary, last?.state.preferences].flatMap(destinations),
  ])
  const named = names.size
    ? [...parks, ...amenities].filter(
        (p) => !p.name.includes('access unverified') && names.has(p.name.toLowerCase()),
      )
    : []
  // Reject the whole edit before ranking or saving it. Missing coverage is different from zero sales.
  for (const name of requestedPlaces) {
    if (schoolKind(name) || Object.hasOwn(amenityLabels, amenity(name))) continue
    if (schoolNames.has(name) || named.some((place) => place.name.toLowerCase() === name)) continue
    if (homes.some((home) => home.places.some((place) => place.name.toLowerCase() === name))) continue
    const choices = Object.values(amenityLabels).join(', ').toLowerCase()
    throw Error(
      coveragePrefix +
        '“' +
        name +
        '”. No filters changed. You can search for ' +
        choices +
        ', or give the exact name of a mapped place.',
    )
  }
  const available = withSchools(homes, names)
  const inventory = named.length
    ? available.map((h) => ({ ...h, places: [...h.places, ...named] }))
    : available
  for (const filter of [action.criteria, action.preferences]) {
    if (filter?.priceType === 'asking' && !homes.some((home) => home.priceType === 'asking'))
      throw Error(
        'Home Scout has historical sales only. Active listings and asking prices are unavailable. No filters were changed. Offer to search recorded sales instead.',
      )
    if (filter?.roadRange && filter.minFreewayMiles != null)
      throw Error('Choose a highway distance range or a minimum, not both.')
    if (filter?.budget && filter.maxPrice != null) throw Error('Use budget or maxPrice, not both.')
    if (filter?.similarTo && !homes.some((h) => h.id === filter.similarTo))
      throw Error('Select a home from this inventory to find similar sales.')
  }
  if (action.criteria?.weights) throw Error('Set weights under preferences.')
  const requested =
    action.type === 'sync'
      ? (last?.offset ?? 0)
      : (action.offset ?? (action.type === 'reset' || action.criteria?.similarTo ? 0 : (last?.offset ?? 0)))
  const previous = buyer && last ? { ...last.state, saved: buyer.saved } : last?.state
  if (buyer && (!previous || action.type === 'reset')) action.resumeSaved = buyer.saved
  return { key, last, requested, stale, action, now, result: search(inventory, previous, action) }
}

// Analytics must see all results before pagination and must never save edits or renew a search.
export function analysisScope(
  homes: Home[],
  scope: Pick<Command, 'searchId' | 'revision' | 'criteria'>,
  buyer?: Buyer,
) {
  if (scope.searchId && scope.criteria) throw Error('Refine the search before analyzing it.')
  if (!scope.searchId && scope.revision != null) throw Error('A revision requires a search ID.')
  const { result, stale } = evaluate(homes, { ...scope, type: scope.searchId ? 'sync' : 'refine' }, buyer)
  if (stale) throw Error('Search changed. Sync before analyzing the latest results.')
  if (!scope.searchId && lifestyleQuestion(result))
    throw Error('Clarify the lifestyle request with home_dashboard before analyzing sales.')
  return result
}

// After explicit account linking, start a separate owned search. Never transfer
// history, saved IDs, or access to an existing session across identities.
export function pendingGuestSearch(id: string) {
  const prior = sessions.get(id)
  if (!prior || prior.owner || prior.expires <= Date.now() || !prior.intro?.offerLink) return
  return { criteria: prior.state.base, preferences: prior.state.preferences }
}

export function act(
  homes: Home[],
  command: Command,
  view?: 'start' | 'dashboard' | 'question',
  buyer?: Buyer,
  returningGuest?: () => boolean,
) {
  const { key, last, requested, stale, action, now, result: full } = evaluate(homes, command, buyer)
  const result = pageResult(full, requested)
  // A chat comparison must not navigate an open dashboard or invalidate its revision.
  if (action.type === 'compare' && last) {
    return { searchId: key, result: { ...result, state: last.state } }
  }
  const previous = last?.intro
  const steps = introSteps(previous, action, view)
  function recall() {
    if (!buyer || action.type === 'back') return
    return memoryQuestion(full, buyer.areas, (candidate) => {
      const { result } = evaluate(homes, { type: 'refine', criteria: candidate })
      return result.matches.filter((m) => !m.unknown.length).length
    })
  }
  const starter = steps && starterQuestion(full, steps, recall)
  const returning = !buyer && !last && action.type === 'refine' && returningGuest?.()
  const offerLink = !steps?.length && (previous?.offerLink || returning)
  const intro =
    starter && steps ? { answered: steps, current: starter.kind as Intro['current'], offerLink } : undefined
  result.question = starter ?? lifestyleQuestion(full) ?? nextQuestion(full)
  const prior = result.state.history?.[0]
  if (last && prior?.revision === last.state.revision) prior.offset = last.offset
  if (stale && action.type === 'select') {
    const visible = result.state.mode === 'saved' ? result.saved : result.matches
    if (result.state.mode === 'compare' || !visible.some((m) => m.home.id === action.id))
      throw Error('Search changed. Refresh to see the latest homes.')
  }
  if (!last && sessions.size >= 500) sessions.delete(sessions.keys().next().value!)
  if (buyer) {
    if (
      (action.type === 'save' || action.type === 'unsave') &&
      result.state.saved.length !== buyer.saved.length
    ) {
      buyer.commit({ saved: result.state.saved })
      // Other dashboards poll the revision. Keep their filters and expiration unchanged.
      for (const [id, session] of sessions) {
        if (id === key || session.owner !== buyer.owner) continue
        session.state = { ...session.state, saved: buyer.saved, revision: session.state.revision + 1 }
      }
    }
    const changed =
      (action.type === 'refine' && (action.criteria || action.remove)) ||
      action.type === 'back' ||
      action.type === 'recall'
    const finishedIntro = previous && !intro && (action.type === 'refine' || view === 'dashboard')
    if ((changed || finishedIntro) && !intro && result.confirmed && !result.state.temporary) {
      const area = areaSearch(result.state.base)
      if (area) buyer.commit({ areas: [area, ...buyer.areas.filter((a) => a.city !== area.city)] })
    }
  }
  sessions.set(key, {
    owner: buyer?.owner,
    intro,
    state: result.state,
    offset: result.offset ?? 0,
    expires: now + 2 * 60 * 60 * 1000,
  })
  return {
    searchId: key,
    result,
    ...(intro?.offerLink && { offerLink: true }),
    ...(previous && !intro && view !== 'dashboard' ? { openDashboard: true } : {}),
    ...(stale && command.type === 'results' ? { resynced: true } : {}),
  }
}
