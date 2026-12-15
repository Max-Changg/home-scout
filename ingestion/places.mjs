// Optional regeneration from a saved Overpass JSON export. See README for the query.
import { readFileSync, writeFileSync } from 'node:fs'

const data = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const features = []
for (const { tags, lat, lon, center, id, type } of data.elements) {
  if (tags.access && !['yes', 'permissive'].includes(tags.access)) continue
  const kind =
    tags.shop === 'supermarket'
      ? 'supermarket'
      : tags.leisure === 'park'
        ? 'park'
        : tags.leisure === 'pitch'
          ? tags.sport
          : null
  if (!['supermarket', 'park', 'tennis', 'pickleball'].includes(kind)) continue
  const court = ['tennis', 'pickleball'].includes(kind)
  const name = court ? kind[0].toUpperCase() + kind.slice(1) + ' court · access unverified' : tags.name
  if (!name) continue
  features.push({
    kind,
    name,
    lat: lat ?? center.lat,
    lng: lon ?? center.lon,
    source: 'https://www.openstreetmap.org/' + type + '/' + id,
  })
}
if (!features.length) throw Error('Empty Overpass response')
writeFileSync(
  new URL('places.json', import.meta.url),
  '[\n' + features.map((p) => JSON.stringify(p)).join(',\n') + '\n]\n',
)
