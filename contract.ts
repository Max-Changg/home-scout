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
export type Criteria = {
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
  base: Criteria
  temporary?: Criteria
  preferences: Criteria
  inferred: string[]
  saved: string[]
  viewed: string[]
  dismissed: string[]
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
    | 'reset'
  id?: string
  criteria?: Criteria
  remove?: (keyof Criteria)[]
  preferences?: Criteria
  inferred?: string[]
}
export type Match = { home: Home; reasons: string[]; unknown: string[]; conflicts: string[] }
export type Result = {
  state: SearchState
  criteria: Criteria
  matches: Match[]
  saved: Match[]
  alternatives: { label: string; count: number; action: Action }[]
  comparison: { label: string; values: string[] }[]
}
