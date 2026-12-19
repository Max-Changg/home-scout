export type Place = { name: string; kind: string; lat: number; lng: number; source: string }
export type Home = {
  id: string
  address: string
  city: string
  state: string
  lat: number
  lng: number
  price: number | null
  priceType: 'asking' | 'sold' | 'assessed' | 'unknown'
  date: string
  beds: number | null
  baths: number | null
  sqft: number | null
  year?: number | null
  features?: {
    lot?: number
    heating?: string
    cooling?: string
    garage?: boolean
    garageDetail?: string
    fireplace?: boolean
    basement?: boolean
    waterfront?: boolean
    parking?: string
    pool?: string
    monthly?: number
    hoaQuote?: { amount: number; period: 'quarterly' | 'unknown' }
    hoaPeriodSource?: string
    hoaIncludes?: string
    hoaIncludesSource?: string
    stories?: number
    bedroom?: string
    layout?: string
    updates?: string
    outdoor?: string
    listing?: string
    listingYear?: number
    interiors?: { room: string; url: string }[]
  }
  downstairs?: boolean | null
  type?: string
  source: string
  image?: string
  imageSource?: string
  archivedGallery?: Gallery
  places: Place[]
  freewayMiles?: number | null
}
export type Bounds = { west: number; east: number; south: number; north: number }
export const weightedFields = [
  'maxPrice',
  'minSqft',
  'minYear',
  'minFreewayMiles',
  'minBeds',
  'minBaths',
  'maxYear',
  'cities',
  'keywords',
  'downstairs',
  'near',
  'anchor',
  'proximity',
  'anyProximity',
  'excludeTypes',
  'relativeTo',
  'budget',
] as const
export const roadRanges = ['0-1', '1-2', '2-5'] as const
export type RoadRange = (typeof roadRanges)[number]

export type Criteria = {
  budget?: { target: number; ceiling: number; minBeds?: number }
  excludeTypes?: string[]
  anyProximity?: { near: string; maxMiles?: number }[]
  relativeTo?: { id: string; minExtraSqft?: number; minSavings?: number }
  weights?: Partial<Record<(typeof weightedFields)[number], number>>
  proximity?: { near: string; maxMiles?: number }[]
  similarTo?: string
  bounds?: Bounds
  priceType?: 'asking' | 'sold' | 'assessed'
  states?: string[]
  cities?: string[]
  maxPrice?: number
  maxMonthlyHoa?: number
  minBeds?: number
  minBaths?: number
  minSqft?: number
  minYear?: number
  maxYear?: number
  downstairs?: boolean
  near?: string
  maxMiles?: number
  minFreewayMiles?: number
  roadRange?: RoadRange
  anchor?: { name: string; lat: number; lng: number }
  keywords?: string[]
}
export type ComparisonScope = 'open' | 'saved' | 'choose'
export const photoReplyGuidance =
  'Use record_home_photos with verified direct image URLs and room labels to embed the verified photos inline in chat through the Home Scout gallery card. ' +
  'Always include the original photo link for each image, even when embedded, plus the original gallery link and listing year if known. ' +
  'If embedding is unavailable, briefly explain and still provide the verified links. Never invent missing links.'

export type Gallery = ReturnType<typeof import('./photos').gallery>

export function listingPhoto(home: Home) {
  if (!home.image) return
  const year = home.archivedGallery?.source === home.imageSource ? home.archivedGallery?.year : undefined
  return { url: home.image, source: home.imageSource, year }
}

export function galleriesFor(home: Home, state: SearchState) {
  return state.galleries?.[home.id] ?? (home.archivedGallery && [home.archivedGallery])
}

export type SearchState = {
  galleries?: Record<string, Gallery[]>
  history?: {
    revision: number
    base: Criteria
    preferences: Criteria
    inferred?: string[]
    offset?: number
  }[]
  base: Criteria
  temporary?: Criteria
  preferences: Criteria
  inferred: string[]
  saved: string[]
  viewed: string[]
  skipped?: string[]
  selected?: string
  open: string[]
  activeTab?: string
  focusComps?: boolean
  scope?: ComparisonScope
  ids?: string[]
  mode: 'results' | 'saved' | 'compare'
  revision: number
}
export type Action = {
  type:
    | 'refine'
    | 'explore'
    | 'back'
    | 'select'
    | 'open'
    | 'close'
    | 'comps'
    | 'save'
    | 'unsave'
    | 'compare'
    | 'saved'
    | 'results'
    | 'sync'
    | 'recall'
    | 'reset'
  id?: string
  scope?: ComparisonScope
  ids?: string[]
  historyRevision?: number
  resumeSaved?: string[]
  skip?: string
  offset?: number
  criteria?: Criteria
  remove?: (keyof Criteria)[]
  preferences?: Criteria
  inferred?: string[]
}
export type Match = { number?: number; home: Home; reasons: string[]; unknown: string[]; conflicts: string[] }
export type Result = {
  question?: import('./search/questions').ChatQuestion
  selected?: Match
  open: Match[]
  compared: Match[]
  total?: number
  confirmed?: number
  offset?: number
  mapExtras?: Match[]
  mapPlaces?: Place[]
  extent?: Bounds
  recommendations?: { id: string; label: string; reason: string }[]
  comps?: { home: Home; miles: number; difference: number }[]
  checklist?: string[]
  areas?: {
    city: string
    count: number
    medianPrice: number | null
    middleHalf?: [number, number]
    medianSqft: number | null
    medianPricePerSqft: number | null
    averagePricePerSqft: number | null
    medianFreewayMiles: number | null
    amenities: { name: string; count: number; medianMiles: number }[]
  }[]
  suggestions?: { label: string; action: Action }[]
  state: SearchState
  criteria: Criteria
  matches: Match[]
  saved: Match[]
  alternatives: { label: string; count: number; gain?: number; action: Action }[]
  comparison: { label: string; values: string[] }[]
}
