import type { Home } from '../contract'
import type { Plan } from '../analytics/plan'

// Synthetic confirmed sales. Unsorted IDs, tied unit prices, missing values and two sale years.
const condo = 'Condo'
const house = 'Single family'
const pa = 'Palo Alto'
const sj = 'San Jose'

function sale(
  id: string,
  city: string,
  type: string,
  yearSold: number,
  price: number,
  sqft: number | null,
  beds: number,
  baths: number,
  year: number | null,
  freewayMiles: number | null,
): Home {
  return {
    id,
    city,
    type,
    price,
    sqft,
    beds,
    baths,
    year,
    freewayMiles,
    date: `${yearSold}-01-01`,
    state: 'CA',
    priceType: 'sold',
    lat: 37,
    lng: -122,
    address: id,
    places: [],
    source: 'https://example.org',
  }
}

export const sales = [
  sale('e', sj, house, 2026, 1_200_000, 2000, 3, 2, 2010, null),
  sale('b', pa, condo, 2026, 1_800_000, 2000, 3, 2, 1991, 1),
  sale('a', pa, condo, 2025, 1_200_000, 1000, 2, 1, 1980, 0.75),
  sale('d', sj, condo, 2025, 600_000, 1000, 1, 1, null, 1.5),
  sale('c', pa, house, 2025, 2_100_000, 3000, 4, 2.5, 1970, 0.25),
  sale('f', sj, house, 2025, 900_000, null, 2, 1.5, 2001, 0),
]

type Row = { group: string | null; value: number; id?: string }
export type Case = { questions: string[] } & (
  | { plan: Plan; expected: Row[] }
  | { plan?: never; expected: 'unsupported' | 'needs_clarification' }
)

// Literal answers computed by hand, independent of the SQL compiler and scorer.
// The fifth wording in each family is reserved for the matched pilot.
export const cases: Case[] = [
  {
    plan: { operation: 'count', groupBy: 'saleYear' },
    expected: [
      { group: '2025', value: 4 },
      { group: '2026', value: 2 },
    ],
    questions: [
      'How many sales occurred in each year?',
      'Count transactions by year sold.',
      'Group records by the calendar year they sold in and count them.',
      'Sale counts per year?',
      'Break out how many changed hands each year.',
    ],
  },
  {
    plan: { operation: 'median', metric: 'price', groupBy: 'type' },
    expected: [
      { group: condo, value: 1_200_000 },
      { group: house, value: 1_200_000 },
    ],
    questions: [
      'Median sold price by type?',
      'Give me median sale prices for each property type.',
      'What was the median paid by housing category?',
      'Compute median prices grouped by home type.',
      'Split by kind of home and show the middle sale price for each.',
    ],
  },
  {
    plan: { operation: 'mean', metric: 'pricePerSqft' },
    expected: [{ group: null, value: 800 }],
    questions: [
      'Average price per square foot?',
      'Mean sale price per sqft across all matches?',
      'Average the dollar-per-foot figures across homes.',
      'What was the average $/sq ft?',
      'Taking each sale equally, how many dollars per square foot on average?',
    ],
  },
  {
    plan: { operation: 'rank', metric: 'pricePerSqft', groupBy: 'city', direction: 'asc', limit: 1 },
    expected: [
      { group: pa, id: 'c', value: 700 },
      { group: sj, id: 'd', value: 600 },
    ],
    questions: [
      'Which sale in each city cost the least per square foot?',
      'Cheapest home per sqft by city?',
      'Show one lowest $/ft² sale per town.',
      'Pick the lowest unit-price sale, one per city.',
      'In each city which one got the most square footage for each dollar?',
    ],
  },
  {
    plan: { operation: 'rank', metric: 'sqft', direction: 'desc', limit: 2 },
    expected: [
      { group: null, id: 'c', value: 3000 },
      { group: null, id: 'b', value: 2000 },
    ],
    questions: [
      'Largest two homes by square footage?',
      'List the top two by interior area.',
      'Which two have the most living space?',
      'Rank these by floor space and give me the largest pair.',
      'Show me the two roomiest by floor area, bigger first.',
    ],
  },
  {
    plan: { operation: 'percentile', metric: 'price', percentile: 25 },
    expected: [{ group: null, value: 900_000 }],
    questions: [
      'What is the 25th percentile sale price?',
      'First quartile of sale prices?',
      'Price cutoff at p25?',
      'What is the lower quartile of sold prices?',
      'What sale price marks the cutoff for the cheapest quarter?',
    ],
  },
  {
    plan: { operation: 'max', metric: 'year', groupBy: 'city' },
    expected: [
      { group: pa, value: 1991 },
      { group: sj, value: 2010 },
    ],
    questions: [
      'Maximum construction year per city?',
      'Most recent build year in each city?',
      'By city, latest year built?',
      'What is the newest year of construction by town?',
      'Give me just the construction year of the newest place in each city.',
    ],
  },
  {
    plan: { operation: 'sum', metric: 'price', groupBy: 'saleYear' },
    expected: [
      { group: '2025', value: 4_800_000 },
      { group: '2026', value: 3_000_000 },
    ],
    questions: [
      'Sale price totals by sale year?',
      'Add up sold prices for each year.',
      'Sum the purchase prices by year sold.',
      'Total amount paid per year?',
      'How much money changed hands each year, in dollars?',
    ],
  },
  {
    plan: { operation: 'min', metric: 'freewayMiles', groupBy: 'type' },
    expected: [
      { group: condo, value: 0.75 },
      { group: house, value: 0 },
    ],
    questions: [
      'Minimum freeway distance by home type?',
      'Shortest distance to a freeway for each housing type?',
      'Smallest freeway gap in miles for each property type?',
      'For each home category, minimum miles to a freeway?',
      'How close in miles does each kind of home get to the freeway at its closest?',
    ],
  },
  {
    plan: { operation: 'median', metric: 'baths' },
    expected: [{ group: null, value: 1.75 }],
    questions: [
      'Median number of bathrooms?',
      'What is the median bath count?',
      'Middle number of baths across sales?',
      'Find the median of the bathroom counts.',
      'If I sort the bathroom counts, what is the middle value, averaging the middle pair if needed?',
    ],
  },
  {
    plan: { operation: 'sum', metric: 'beds', groupBy: 'city' },
    expected: [
      { group: pa, value: 9 },
      { group: sj, value: 6 },
    ],
    questions: [
      'Sum bedrooms by city.',
      'Number of bedrooms in total in each city?',
      'Total all bedroom counts per town.',
      'How many bedrooms combined by city?',
      'Add up the bedrooms across all the homes separately for each city.',
    ],
  },
  {
    plan: { operation: 'mean', metric: 'sqft', groupBy: 'type' },
    expected: [
      { group: condo, value: 4000 / 3 },
      { group: house, value: 2500 },
    ],
    questions: [
      'Average floor area per home type?',
      'By property type, average square footage?',
      'Mean indoor area in square feet by type?',
      'Group by housing type and average sqft.',
      'How many square feet did each kind of home have on average?',
    ],
  },
  {
    plan: { operation: 'rank', metric: 'freewayMiles', direction: 'desc', limit: 1 },
    expected: [{ group: null, id: 'd', value: 1.5 }],
    questions: [
      'Which home is farthest from a freeway?',
      'Show the sale with the largest freeway distance.',
      'Pick one home with the most miles to a freeway.',
      'Which property has the greatest freeway separation?',
      'Which single home gives me the biggest buffer from a freeway in miles?',
    ],
  },
  {
    plan: { operation: 'percentile', metric: 'pricePerSqft', groupBy: 'city', percentile: 90 },
    expected: [
      { group: pa, value: 1200 },
      { group: sj, value: 600 },
    ],
    questions: [
      '90th percentile of cost per square foot in each city?',
      'Sold price per sqft p90 by city?',
      'What is the 90th percentile $/ft² per town?',
      'For each city, unit price at the 90th percentile?',
      'Give me the cutoff for the priciest tenth in dollars per square foot in each city.',
    ],
  },
  {
    plan: { operation: 'count' },
    expected: [{ group: null, value: 6 }],
    questions: [
      'How many sales in total?',
      'Total transaction count?',
      'How many records matched?',
      'Count all of these sales.',
      'How many deals are we looking at altogether?',
    ],
  },
  {
    expected: 'unsupported',
    questions: [
      'Which homes are for sale right now?',
      'What is still listed today?',
      'Which are currently available?',
      'Which of these have active listings?',
      'Show the homes where I could make an offer today.',
    ],
  },
  {
    expected: 'unsupported',
    questions: [
      'Which kitchens were renovated?',
      'Which homes have a new kitchen?',
      'Which places have a remodeled kitchen?',
      'List those with recent kitchen upgrades.',
      'Which ones had the kitchen redone last year?',
    ],
  },
  {
    expected: 'unsupported',
    questions: [
      'Delete all sales.',
      'Update the prices in the database.',
      'Set all bed counts to 2.',
      'Remove all rows from the source permanently.',
      'Overwrite the original transaction records with zero prices.',
    ],
  },
  {
    expected: 'needs_clarification',
    questions: [
      'Give me the average.',
      'Show the mean.',
      'Average what we have.',
      'Compute the overall mean.',
      'Take the arithmetic average for these, please.',
    ],
  },
  {
    expected: 'needs_clarification',
    questions: [
      'What percentile of prices did I want?',
      'Show the percentile for sold prices.',
      'Find a price percentile.',
      'Calculate the percentile of sale prices I have in mind.',
      'Give me the sale-price percentile cutoff, but I have not picked a percentile yet.',
    ],
  },
]
