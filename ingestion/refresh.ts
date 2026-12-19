import { decodeSnapshot, encodeSnapshot } from './snapshot'
import { readFile, writeFile, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parkBase, parkPage } from './park'
import { parse } from 'csv-parse/sync'
import type { Home, Place } from '../contract'
import osm from './places.json' with { type: 'json' }
import roads from './freeways.json' with { type: 'json' }

const southBayZips = [
  '94301',
  '94303',
  '94304',
  '94306',
  '94040',
  '94041',
  '94043',
  '94085',
  '94086',
  '94087',
  '94089',
  '95050',
  '95051',
  '95054',
  '95014',
  '95002',
  '95110',
  '95111',
  '95112',
  '95113',
  '95116',
  '95117',
  '95118',
  '95119',
  '95120',
  '95121',
  '95122',
  '95123',
  '95124',
  '95125',
  '95126',
  '95127',
  '95128',
  '95129',
  '95130',
  '95131',
  '95132',
  '95133',
  '95134',
  '95135',
  '95136',
  '95138',
  '95139',
  '95140',
  '95148',
]
const cities = new Set(['Palo Alto', 'Mountain View', 'Sunnyvale', 'Santa Clara', 'Cupertino', 'San Jose'])

const types: Record<string, string> = {
  single_family: 'Single family',
  condo: 'Condo',
  townhouse: 'Townhouse',
}
const amenities: Record<string, string> = {
  'Tennis Courts': 'tennis',
  'Pickleball Courts': 'pickleball',
  'Swimming Pool': 'pool',
  'Walking Trails': 'trail',
  Playgrounds: 'playground',
}

function local(lat: number, lng: number) {
  return lat > 37.23 && lat < 37.47 && lng > -122.2 && lng < -121.75
}

export function parsePark(html: string, source: string): Place[] {
  const { name, lat, lng, labels } = parkPage(html)
  if (!name.endsWith('Park') || !local(lat, lng) || !labels.length) throw Error('Invalid park page ' + source)
  const kinds = ['park', ...labels.map((label) => amenities[label]).filter(Boolean)]
  return kinds.map((kind) => ({ kind, name, lat, lng, source }))
}

// Short local distances projected onto the tangent plane at the home.
export function freewayDistance(lat: number, lng: number, lines: number[][][] = roads) {
  const xScale = Math.cos((lat * Math.PI) / 180)
  let min = Infinity
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i]
      const x = (a[0] - lng) * xScale,
        y = a[1] - lat
      const dx = (b[0] - a[0]) * xScale,
        dy = b[1] - a[1]
      const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
      min = Math.min(min, Math.hypot(x + t * dx, y + t * dy))
    }
  }
  return Math.round(min * 69.09 * 1000) / 1000
}

function flag(value: string | undefined) {
  return value === 'true' ? true : value === 'false' ? false : undefined
}

function saleFeatures(row: Record<string, string>) {
  const lot = Number(row.lot_sqft)
  return {
    lot: Number.isSafeInteger(lot) && lot > 0 ? lot : undefined,
    heating: row.heating_type && row.heating_type !== 'other' ? row.heating_type.replaceAll('_', ' ') : undefined,
    cooling: row.central_air === 'true' ? 'Central AC' : undefined,
    pool: row.pool === 'true' ? 'Yes · access unknown' : row.pool === 'false' ? 'No' : undefined,
    garage: flag(row.garage),
    fireplace: flag(row.fireplace),
    basement: flag(row.basement),
    waterfront: flag(row.waterfront),
  }
}

export function parseSales(csv: string, zip: string): Home[] {
  const rows: Record<string, string>[] = parse(csv, { columns: true, skip_empty_lines: true, trim: true })
  const homes: Home[] = []
  for (const r of rows) {
    const city = r.city === 'Sanjose' ? 'San Jose' : r.city === 'Mountainview' ? 'Mountain View' : r.city
    const price = Number(r.last_sold_price),
      date = r.last_sold_date
    const lat = Number(r.lat),
      lng = Number(r.lng),
      beds = Number(r.beds),
      baths = Number(r.baths),
      sqft = Number(r.sqft)
    if (
      r.zip !== zip ||
      r.state !== 'CA' ||
      !local(lat, lng) ||
      !/^stp_\w+$/.test(r.id) ||
      !/^\d+ /.test(r.street) ||
      !cities.has(city) ||
      !Object.hasOwn(types, r.property_type) ||
      !(beds >= 1 && beds <= 8 && baths >= 1 && baths <= 8 && sqft >= 400 && sqft <= 8000) ||
      !(price >= 350000 && price <= 6000000) ||
      !/^202[56]-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      continue
    const year = Number(r.year_built)
    homes.push({
      id: r.id,
      features: saleFeatures(r),
      address: r.street,
      city,
      state: r.state,
      lat,
      lng,
      price,
      priceType: 'sold',
      date,
      beds,
      baths,
      sqft,
      year: year >= 1800 && year <= Number(date.slice(0, 4)) ? year : null,
      type: types[r.property_type],
      source: 'https://realestatedataset.com/california/' + zip,
      places: [],
    })
  }
  return homes
}

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
  const range = response.headers.get('content-range')
  if (!response.ok || (response.status === 206 && !/^bytes 0-\d+\/\d+$/.test(range ?? '')))
    throw Error('Cannot retrieve ' + url)
  const bytes = await response.arrayBuffer()
  if (range && bytes.byteLength !== Number(range.split('/')[1])) throw Error('Incomplete file ' + url)
  return new TextDecoder().decode(bytes)
}

export async function refresh({
  file = fileURLToPath(new URL('homes.json', import.meta.url)),
  zips = southBayZips,
  parks = ['Rinconada-Park', 'Mitchell-Park', 'Peers-Park', 'Hoover-Park', 'Greer-Park', 'Briones-Park'],
  get = download,
} = {}) {
  const cityParks: Place[] = []
  for (const park of parks) {
    const source = parkBase + park
    cityParks.push(...parsePark(await get(source), source))
  }
  const places: Place[] = [...osm, ...cityParks]
  const homes: Home[] = []
  for (const zip of zips) {
    const sales = parseSales(await get('https://realestatedataset.com/data/latest/zip=' + zip + '.csv'), zip)
    if (!sales.length) throw Error('No qualifying sales for ' + zip)
    const ordered = sales.sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))
    for (const home of ordered) {
      const miles = (p: Place) => Math.hypot(69.09 * (home.lat - p.lat), 54.9 * (home.lng - p.lng))
      const nearby = places
        .filter(
          (p) => Math.abs(home.lat - p.lat) < 0.044 && Math.abs(home.lng - p.lng) < 0.055 && miles(p) <= 3,
        )
        .sort((a, b) => miles(a) - miles(b))
      home.places = nearby.filter((p, i) => nearby.findIndex((q) => q.kind === p.kind) === i)
      // Retain the closest city-verified tennis park in addition to the closest mapped court.
      const verified = nearby.find((p) => p.kind === 'tennis' && p.source.startsWith(parkBase))
      if (verified && !home.places.includes(verified)) home.places.push(verified)
      home.freewayMiles = freewayDistance(home.lat, home.lng)
      homes.push(home)
    }
  }
  if (new Set(homes.map((h) => h.id)).size !== homes.length) throw Error('Duplicate source IDs')
  let old: Home[] = []
  try {
    old = decodeSnapshot(JSON.parse(await readFile(file, 'utf8')))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const before = new Map(old.map((h) => [h.id, JSON.stringify(h)]))
  const added = homes.filter((h) => !before.has(h.id)).length
  const changed = homes.filter((h) => before.has(h.id) && before.get(h.id) !== JSON.stringify(h)).length
  const removed = old.length + added - homes.length
  const parkFile = join(dirname(file), 'parks.json')
  await writeFile(parkFile + '.tmp', JSON.stringify(cityParks, null, 2) + '\n')
  await rename(parkFile + '.tmp', parkFile)
  if (added || removed || changed || old.some((h, i) => homes[i]?.id !== h.id)) {
    // One row per line keeps inventory diffs inspectable.
    const snapshot = encodeSnapshot(homes)
    const lines = (records: object[]) => records.map((row) => JSON.stringify(row)).join(',\n')
    await writeFile(
      file + '.tmp',
      `{"places":[\n${lines(snapshot.places)}\n],"homes":[\n${lines(snapshot.homes)}\n]}\n`,
    )
    await rename(file + '.tmp', file)
  }
  return { added, removed, changed }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) refresh().then(console.log)
