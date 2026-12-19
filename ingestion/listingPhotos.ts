import { site, saleKey, soldPage } from './soldListings'
import { readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import type { Home } from '../contract'
import { gallery, photoInput } from '../photos'
import { decodeSnapshot } from './snapshot'

const file = 'ingestion/listing-photos.json'
type Cover = { sale: string; image: string; listing: string }
type Inventory = Record<string, Cover>

function sale(home: Home) {
  return saleKey(home.address, home.city, home.source.slice(-5), home.price) + '|' + home.date
}

function validCover({ listing, image }: Cover) {
  const id = listing.match(/^https:\/\/www\.mlslistings\.com\/property\/[a-z]+(\d+)\/[\w-]+(?:\/\d+)?$/i)?.[1]
  if (!id) return false
  if (/^https:\/\/sfarmedia\.rapmls\.com\/sfarmls\/listingpics\/bigphoto\/[\d/]+[a-f0-9-]+\.jpg$/i.test(image))
    return listing.toLowerCase().includes('/property/sf' + id + '/')
  return (
    /^https:\/\/(media\.mlslmedia\.com\/property|(?:zimg\.paragon\.ice\.com|cdnparap30\.paragonrels\.com)\/ParagonImages\/Property)\//i.test(image) &&
    image.split('/').includes(id)
  )
}

export function soldCovers(html: string) {
  const { cards, pages, next } = soldPage(html)
  const covers: Cover[] = []
  for (const { key, date, url, image } of cards) {
    if (!image) continue
    const cover = { sale: key + '|' + date, listing: url, image }
    if (validCover(cover)) covers.push(cover)
  }
  return { covers, pages, next }
}

function serialize(covers: Inventory) {
  const rows = Object.keys(covers).sort().map((id) => JSON.stringify(id) + ':' + JSON.stringify(covers[id]))
  return '{\n' + rows.join(',\n') + '\n}\n'
}

function inventory(): Inventory {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
}

export function attachCovers(homes: Home[], covers = inventory()) {
  for (const home of homes) {
    const cover = covers[home.id]
    if (cover && cover.sale === sale(home) && validCover(cover)) {
      home.image = cover.image
      home.imageSource = cover.listing
    }
  }
}

// Independently checked older listings may predate the transaction in our snapshot.
export function attachArchive(homes: Home[]) {
  const path = 'ingestion/archived-galleries.json'
  if (!existsSync(path)) return
  const byId = new Map(homes.map((home) => [home.id, home]))
  const entries = photoInput.omit({ searchId: true }).array().parse(JSON.parse(readFileSync(path, 'utf8')))
  for (const entry of entries) {
    const home = byId.get(entry.id)
    if (!home || !entry.year) continue
    const verified = gallery(home, entry)
    if (!verified.photos.length) continue
    const [first, ...rest] = verified.photos
    if (!home.image && first.room === 'Exterior') {
      home.image = first.url
      verified.photos = rest
      home.imageSource = verified.source
    }
    home.archivedGallery = verified
  }
}

async function collect(zips: string[]) {
  const homes = decodeSnapshot(JSON.parse(readFileSync('ingestion/homes.json', 'utf8')))
  const sales = new Map<string, string | null>()
  for (const home of homes) {
    const key = sale(home)
    sales.set(key, sales.has(key) ? null : home.id)
  }
  const covers = inventory()
  const all = new Set(homes.map((h) => h.source.slice(-5)))
  let last = 0
  for (const zip of zips.length ? zips : all) {
    if (!all.has(zip)) throw Error('Unknown ZIP ' + zip)
    const body = new URLSearchParams({ transactionType: 'recentlySold', searchText: zip, sold_in: 'Last2Years' })
    let next: string | undefined
    for (let page = 1; ; page++) {
      if (next && !next.startsWith('/Search/Result/' + zip + '/' + page + '?')) throw Error('Unexpected next page')
      await pause(Math.max(0, last + 1000 - Date.now()))
      last = Date.now()
      const response = await fetch(site + (next || '/Search/ResultPost'), {
        ...(next ? {} : { method: 'POST', body }),
        signal: AbortSignal.timeout(30000),
      })
      if (!response.ok) throw Error(zip + ' page ' + page + ': HTTP ' + response.status)
      const data = soldCovers(await response.text())
      for (const cover of data.covers) {
        const id = sales.get(cover.sale)
        if (id) covers[id] = cover
      }
      writeFileSync(file + '.tmp', serialize(covers))
      renameSync(file + '.tmp', file)
      console.log(zip, page, data.covers.length, 'cards,', Object.keys(covers).length, 'matched covers')
      if (page >= data.pages) break
      next = data.next
      if (!next) throw Error('Missing next page for ' + zip)
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await collect(process.argv.slice(2))
