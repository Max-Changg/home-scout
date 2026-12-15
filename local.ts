import { decodeSnapshot } from './ingestion/snapshot'
import { serve } from '@hono/node-server'
import { readFileSync } from 'node:fs'
import { handler } from './server'
const homes = decodeSnapshot(
  JSON.parse(readFileSync(process.env.SCOUT_SNAPSHOT || 'ingestion/homes.json', 'utf8')),
)
const html = readFileSync('dist/index.html', 'utf8')
serve(
  { fetch: handler(homes, html), hostname: '127.0.0.1', port: Number(process.env.PORT || 8787) },
  (info) => {
    console.log('Home Scout at http://127.0.0.1:' + info.port + ' • ChatGPT endpoint /mcp')
  },
)
