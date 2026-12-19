import { parse } from 'csv-parse/sync'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseSales } from './refresh'
import { decodeSnapshot } from './snapshot'
import type { Home } from '../contract'

// Reviewed listing details keyed by the exact MLS record in the local HOA export.
const listings: Record<string, Home['features']> = {
  ML81998739: {
    updates: 'Remodeled kitchen, updated bathroom and new vinyl flooring.',
    outdoor: 'Private patio',
    pool: 'Community',
    cooling: 'None at listing',
    garageDetail: '1 car · attached',
  },
  ML82019499: {
    layout: 'Ground-floor condo',
    outdoor: 'Private patio',
    pool: 'Community with spa',
    garageDetail: '1 car · detached',
  },
  ML81992564: {
    updates: 'Remodeled kitchen and primary bath. Updated hall bath.',
    outdoor: 'Private balcony',
    pool: 'Community',
    cooling: 'None at listing',
    garageDetail: '1 car · detached',
  },
  ML82031852: {
    updates: 'Kitchen with quartz counters and stainless steel appliances.',
    outdoor: 'Backyard',
    cooling: 'Wall or window unit',
    garageDetail: '2 cars',
  },
  ML82008975: {
    updates: 'Remodel reported. Date and scope unspecified.',
    outdoor: 'Private backyard',
    cooling: 'None at listing',
    garageDetail: '2 cars · attached',
  },
  ML82036022: {
    stories: 2,
    bedroom: 'Ground floor',
    outdoor: 'Fenced rear patio',
    updates: 'Fresh interior paint and new upstairs carpet.',
    parking: '2 underground spaces',
  },
  ML82020672: {
    stories: 2,
    outdoor: 'Private backyard',
    pool: 'Community',
    garageDetail: '1 car · detached',
    bedroom: 'Primary upstairs',
  },
  ML82046521: { stories: 3, outdoor: 'Walled entry patio', updates: 'New refrigerator.', garageDetail: '2 cars' },
  ML82021165: {
    updates: 'Remodeled bathrooms and radiant floor heating.',
    outdoor: 'Roof deck and balcony',
    heating: 'Radiant floors',
    garageDetail: '2 cars',
  },
  ML82036170: {
    updates: 'New construction at listing.',
    outdoor: 'Private side yard',
    garageDetail: '2 cars · attached',
    cooling: 'Multi-zone',
  },
  ML82041155: { pool: 'Community', parking: '1 covered space' },
  ML82030571: { updates: 'New paint, lighting and floors. Cabinets refreshed.', garageDetail: '2 cars' },
  ML82041452: { layout: 'Ground-floor den', garageDetail: '2 cars · attached' },
  ML82012020: { layout: 'Ground-floor den and half bath', garageDetail: '2 cars · attached' },
  ML82017290: {
    updates: 'New construction at listing.',
    bedroom: 'Bedroom on level 2',
    garageDetail: '2 cars · tandem',
  },
  ML82008330: { updates: 'New construction at listing.', garageDetail: '2 cars · attached' },
  ML82034023: { updates: 'New construction at listing.', garageDetail: '2 cars · attached' },
}

function addListingDetails(homes: Home[], fees?: string) {
  const byId = new Map(homes.map((h) => [h.id, h]))
  if (fees) {
    const rows: Record<string, string>[] = parse(readFileSync(fees), {
      columns: true,
      skip_empty_lines: true,
    })
    for (const r of rows) {
      const home = byId.get(r.home_scout_id)
      if (
        !home ||
        home.date !== r.home_scout_sale_date ||
        home.price !== Number(r.sale_usd) ||
        home.sqft !== Number(r.sqft) ||
        home.address !== r.address ||
        home.city !== r.city ||
        !/^https:\/\/(?:www|about)\.mlslistings\.com\/property\//i.test(r.listing_source) ||
        r.listing_source.split('/')[4]?.toUpperCase() !== r.listing_id
      )
        continue
      const amount = Number(r.listed_hoa_usd)
      if (!Number.isFinite(amount) || amount <= 0) continue
      const monthly = r.frequency === 'Monthly' && Number(r.monthly_hoa_usd) === amount
      const link = (url: string) => (URL.canParse(url) && new URL(url).protocol === 'https:' ? url : undefined)
      const garageDetail = /^[1-9]\d* cars?( · (attached|detached))?( · tandem)?$/.test(r.garage_detail)
        ? r.garage_detail
        : listings[r.listing_id]?.garageDetail
      home.features = {
        ...home.features,
        ...listings[r.listing_id],
        garage: home.features?.garage ?? (garageDetail ? true : undefined),
        garageDetail,
        monthly: monthly ? amount : undefined,
        hoaQuote: monthly ? undefined : { amount, period: r.frequency === 'Quarterly' ? 'quarterly' : 'unknown' },
        hoaPeriodSource: monthly ? link(r.additional_frequency_source) : undefined,
        hoaIncludes: r.reported_inclusions_partial || undefined,
        hoaIncludesSource: link(r.inclusions_source),
        listing: r.listing_source,
      }
      if (r.listing_id === 'ML82036022') home.downstairs = true
    }
  }
  const south = byId.get('stp_KkyPvREgj0')
  if (south?.address === '3477 South Ct' && south.date === '2025-09-25') {
    south.features = {
      ...south.features,
      listing: 'https://www.redfin.com/CA/Palo-Alto/3477-South-Ct-94306/home/1315395',
      updates: 'Kitchen and bathroom remodel permit finalized in 2014.',
      outdoor: 'Fenced backyard',
      garageDetail: '1 car · attached',
      heating: 'Forced air',
      cooling: 'Central AC',
      listingYear: 2015,
      interiors: [
        { room: 'Kitchen', url: 'https://ssl.cdn-redfin.com/photo/8/bigphoto/515/ML81447515_2_4.jpg' },
        { room: 'Bathroom', url: 'https://ssl.cdn-redfin.com/photo/8/bigphoto/515/ML81447515_9_4.jpg' },
      ],
    }
  }
  const university = byId.get('stp_GkoDA78P1y')
  if (university?.address === '1875 University Ave' && university.date === '2026-06-03') {
    university.features = {
      ...university.features,
      listing: 'https://www.redfin.com/CA/Palo-Alto/1875-University-Ave-94301/home/1556157',
      stories: 1,
      updates: 'Records report a 2011 renovation. The listing describes a remodeled kitchen and studio ADU.',
      outdoor: 'Two covered decks',
      listingYear: 2026,
    }
  }
}

// Build a local supplement without changing the shared historical snapshot.
const [directory, fees] = process.argv.slice(2)
if (!directory) throw Error('Pass the folder containing the ZIP sales CSV files and optionally fees.csv')
const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
const sales = new Map<string, Home>()
for (const zip of new Set(homes.map((h) => h.source.slice(-5)))) {
  for (const h of parseSales(readFileSync(join(directory, zip + '.csv'), 'utf8'), zip)) sales.set(h.id, h)
}
for (const h of homes) {
  const sale = sales.get(h.id)
  if (!sale || sale.date !== h.date || sale.price !== h.price || sale.address !== h.address)
    throw Error('Sale mismatch: ' + h.id)
  h.features = sale.features
}
addListingDetails(homes, fees)
writeFileSync(
  'ingestion/sale-features.local.json',
  JSON.stringify(
    homes.map(({ id, date, price, features, downstairs }) => ({ id, date, price, features, downstairs })),
  ),
)
for (const field of [
  'lot',
  'heating',
  'cooling',
  'garage',
  'garageDetail',
  'parking',
  'fireplace',
  'waterfront',
  'basement',
  'pool',
  'monthly',
  'hoaQuote',
  'hoaIncludes',
  'listing',
  'updates',
  'stories',
  'outdoor',
  'bedroom',
  'interiors',
] as const)
  console.log(field, homes.filter((h) => h.features?.[field] != null).length)
