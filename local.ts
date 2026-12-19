import { attachArchive, attachCovers } from './ingestion/listingPhotos'
import type { Home } from './contract'
import { decodeSnapshot } from './ingestion/snapshot'
import { serve } from '@hono/node-server'
import { existsSync, readFileSync } from 'node:fs'
import { configuredMemory } from './memoryAuth'
import { handler } from './server'
const homes = decodeSnapshot(
  JSON.parse(readFileSync(process.env.SCOUT_SNAPSHOT || 'ingestion/homes.json', 'utf8')),
)
const details = 'ingestion/sale-features.local.json'
if (!process.env.SCOUT_SNAPSHOT && existsSync(details)) {
  const rows: Pick<Home, 'id' | 'price' | 'date' | 'features' | 'downstairs'>[] = JSON.parse(
    readFileSync(details, 'utf8'),
  )
  const byId = new Map(rows.map((row) => [row.id, row]))
  for (const home of homes) {
    const row = byId.get(home.id)
    if (row && row.date === home.date && row.price === home.price) {
      home.features = { ...home.features, ...row.features }
      // Older supplements stored positive garage flags and parking descriptions in one field.
      const garage = home.features.garage
      if (typeof garage === 'string') {
        home.features.garage = garage === 'Reported' ? true : undefined
        if (garage !== 'Reported') home.features.parking = garage
      }
      if (home.features.parking?.match(/^\d+ cars?\b/) && home.features.garage !== false) {
        home.features.garageDetail ??= home.features.parking
        delete home.features.parking
      }
      if (row.downstairs !== undefined) home.downstairs = row.downstairs
    }
  }
}
if (!process.env.SCOUT_SNAPSHOT) {
  attachCovers(homes)
  attachArchive(homes)
}
const html = readFileSync('dist/index.html', 'utf8')
const ids = 'ingestion/street-view-ids.json'
const panoramaIds =
  existsSync(ids) && !process.env.SCOUT_SNAPSHOT ? JSON.parse(readFileSync(ids, 'utf8')) : {}
serve(
  {
    fetch: handler(homes, html, panoramaIds, configuredMemory()),
    hostname: '127.0.0.1',
    port: Number(process.env.PORT || 8787),
  },
  (info) => {
    console.log('Home Scout at http://127.0.0.1:' + info.port + ' • ChatGPT endpoint /mcp')
  },
)
