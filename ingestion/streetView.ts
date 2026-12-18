import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import { decodeSnapshot } from './snapshot'
import { lookup } from '../streetView'

const key = process.env.STREET_VIEW_METADATA_KEY
if (!key) throw Error('Set STREET_VIEW_METADATA_KEY before checking coverage')
const homes = decodeSnapshot(
  JSON.parse(readFileSync(process.env.SCOUT_SNAPSHOT || 'ingestion/homes.json', 'utf8')),
)
const groups = new Map<string, typeof homes>()
for (const home of homes) {
  const point = home.lat + ',' + home.lng
  if (!groups.has(point)) groups.set(point, [])
  groups.get(point)!.push(home)
}

const ids: Record<string, string> = {}
const unresolved: string[] = []
const queue = groups.values()
let checked = 0
async function worker(apiKey: string) {
  for (const group of queue) {
    for (let attempt = 0; ; attempt++) {
      try {
        const view = await lookup(group[0], apiKey)
        if (view) for (const home of group) ids[home.id] = view.pano
        break
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !(
            error.name === 'TimeoutError' ||
            error instanceof TypeError ||
            /UNKNOWN_ERROR$|HTTP 5[0-9][0-9]$/.test(error.message)
          )
        )
          throw error
        if (attempt === 2) {
          unresolved.push(...group.map((home) => home.id))
          break
        }
        await pause(500 * (attempt + 1))
      }
    }
    if (++checked % 1000 === 0) console.log('Checked', checked, 'locations')
    await pause(120)
  }
}
await Promise.all(Array.from({ length: 40 }, () => worker(key)))
if (unresolved.length)
  console.warn('Google could not resolve these homes. Retry on demand:', unresolved.join(', '))
const path = 'ingestion/street-view-ids.json'
writeFileSync(path + '.tmp', JSON.stringify(ids))
renameSync(path + '.tmp', path)
console.log(Object.keys(ids).length, 'of', homes.length, 'records have a nearby panorama')
