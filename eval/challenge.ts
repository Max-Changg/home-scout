import type { Case } from './cases'

// Separate from the paraphrase benchmark. These probe the guide's definitions,
// including nearby calculations the planner must decline instead of substituting.
export const challenge: Case[] = [
  {
    questions: ['Typical sale price in each city?'],
    plan: { operation: 'median', metric: 'price', groupBy: 'city' },
    expected: [
      { group: 'Palo Alto', value: 1800000 },
      { group: 'San Jose', value: 900000 },
    ],
  },
  { questions: ['Which property has the largest lot in square feet?'], expected: 'unsupported' },
  {
    questions: ['For each year homes changed hands, pick the two most recently built homes.'],
    plan: { operation: 'rank', metric: 'year', groupBy: 'saleYear', direction: 'desc', limit: 2 },
    expected: [
      { group: '2025', id: 'f', value: 2001 },
      { group: '2025', id: 'a', value: 1980 },
      { group: '2026', id: 'e', value: 2010 },
      { group: '2026', id: 'b', value: 1991 },
    ],
  },
  { questions: ['What was the average asking price for each type of home?'], expected: 'unsupported' },
  { questions: ['Which one is the best deal for me?'], expected: 'needs_clarification' },
  {
    questions: ['What was the nearest-rank 50th percentile price in each sale year?'],
    plan: { operation: 'percentile', metric: 'price', groupBy: 'saleYear', percentile: 50 },
    expected: [
      { group: '2025', value: 900000 },
      { group: '2026', value: 1200000 },
    ],
  },
  {
    questions: ['Divide total sale dollars by total floor area, weighting each square foot equally.'],
    expected: 'unsupported',
  },
  {
    questions: ['Give me the median of the individual dollars-per-square-foot figures in each city.'],
    plan: { operation: 'median', metric: 'pricePerSqft', groupBy: 'city' },
    expected: [
      { group: 'Palo Alto', value: 900 },
      { group: 'San Jose', value: 600 },
    ],
  },
  { questions: ['Which house gets the least freeway noise?'], expected: 'unsupported' },
  {
    questions: ['For every sale year, give me the actual home that sold for the least.'],
    plan: { operation: 'rank', metric: 'price', groupBy: 'saleYear', direction: 'asc', limit: 1 },
    expected: [
      { group: '2025', id: 'd', value: 600000 },
      { group: '2026', id: 'e', value: 1200000 },
    ],
  },
  {
    questions: ['Count distinct street addresses, even if multiple sales share one.'],
    expected: 'unsupported',
  },
  { questions: ['How many sold in each year of construction?'], expected: 'unsupported' },
  {
    questions: ['Which sale in each property category fetched the most per square foot?'],
    plan: { operation: 'rank', metric: 'pricePerSqft', groupBy: 'type', direction: 'desc', limit: 1 },
    expected: [
      { group: 'Condo', id: 'a', value: 1200 },
      { group: 'Single family', id: 'c', value: 700 },
    ],
  },
  { questions: ['Give me the middle closing price for each ZIP code.'], expected: 'unsupported' },
  {
    questions: ['Show me the top two sales in each city by my preferred metric.'],
    expected: 'needs_clarification',
  },
  {
    questions: ['What is the highest bathroom count in each year of sale? Just numbers and years.'],
    plan: { operation: 'max', metric: 'baths', groupBy: 'saleYear' },
    expected: [
      { group: '2025', value: 2.5 },
      { group: '2026', value: 2 },
    ],
  },
  {
    questions: ['Average interior square footage, treating every missing value as zero?'],
    expected: 'unsupported',
  },
  {
    questions: ['For each city give just the minimum closing price, no addresses.'],
    plan: { operation: 'min', metric: 'price', groupBy: 'city' },
    expected: [
      { group: 'Palo Alto', value: 1200000 },
      { group: 'San Jose', value: 600000 },
    ],
  },
  { questions: ['Which property has the shortest drive to a freeway entrance?'], expected: 'unsupported' },
  {
    questions: ['Which condo or house has the oldest recorded construction year across all matches?'],
    plan: { operation: 'rank', metric: 'year', direction: 'asc', limit: 1 },
    expected: [{ group: null, id: 'c', value: 1970 }],
  },
]
