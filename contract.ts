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
  downstairs?: boolean | null
  type?: string
  source: string
  image?: string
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
export type PriorityField = (typeof weightedFields)[number]
export type Criteria = {
  budget?: { target: number; ceiling: number; minBeds?: number }
  excludeTypes?: string[]
  anyProximity?: { near: string; maxMiles?: number }[]
  relativeTo?: { id: string; minExtraSqft?: number; minSavings?: number }
  weights?: Partial<Record<PriorityField, number>>
  proximity?: { near: string; maxMiles?: number }[]
  similarTo?: string
  bounds?: Bounds
  priceType?: 'asking' | 'sold' | 'assessed'
  states?: string[]
  cities?: string[]
  maxPrice?: number
  minBeds?: number
  minBaths?: number
  minSqft?: number
  minYear?: number
  maxYear?: number
  downstairs?: boolean
  near?: string
  maxMiles?: number
  minFreewayMiles?: number
  anchor?: { name: string; lat: number; lng: number }
  keywords?: string[]
}
export type SearchState = {
  history?: { revision: number; base: Criteria; preferences: Criteria }[]
  base: Criteria
  temporary?: Criteria
  preferences: Criteria
  inferred: string[]
  saved: string[]
  viewed: string[]
  dismissed: string[]
  dismissalReasons?: Record<string, string>
  skipped?: string[]
  dismissedSaved?: string[]
  selected?: string
  mode: 'results' | 'saved' | 'compare'
  revision: number
}
export type Action = {
  type:
    | 'refine'
    | 'explore'
    | 'back'
    | 'select'
    | 'save'
    | 'unsave'
    | 'dismiss'
    | 'restore'
    | 'compare'
    | 'saved'
    | 'results'
    | 'sync'
    | 'recall'
    | 'reset'
  id?: string
  priority?: { field: PriorityField; level: 'required' | 'high' | 'low' }
  historyRevision?: number
  reason?: string
  resumeSaved?: string[]
  skip?: string
  offset?: number
  criteria?: Criteria
  remove?: (keyof Criteria)[]
  preferences?: Criteria
  inferred?: string[]
}
export type Match = { home: Home; reasons: string[]; unknown: string[]; conflicts: string[] }
export type Pin = {
  lat: number
  lng: number
  count: number
  bounds?: Bounds
  id?: string
  price?: number | null
  address?: string
  unknown?: boolean
}
export type Result = {
  priorityGains?: Partial<Record<PriorityField, number>>
  total?: number
  confirmed?: number
  offset?: number
  pins?: Pin[]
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
