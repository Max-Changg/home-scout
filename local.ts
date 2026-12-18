import { decodeSnapshot } from './ingestion/snapshot'
import { serve } from '@hono/node-server'
import { existsSync, readFileSync } from 'node:fs'
import { handler } from './server'
const homes = decodeSnapshot(
  JSON.parse(readFileSync(process.env.SCOUT_SNAPSHOT || 'ingestion/homes.json', 'utf8')),
)
const html = readFileSync('dist/index.html', 'utf8')
const ids = 'ingestion/street-view-ids.json'
const panoramaIds = existsSync(ids) && !process.env.SCOUT_SNAPSHOT ? JSON.parse(readFileSync(ids, 'utf8')) : {}
serve(
  { fetch: handler(homes, html, panoramaIds), hostname: '127.0.0.1', port: Number(process.env.PORT || 8787) },
  (info) => {
    console.log('Home Scout at http://127.0.0.1:' + info.port + ' • ChatGPT endpoint /mcp')
  },
)
