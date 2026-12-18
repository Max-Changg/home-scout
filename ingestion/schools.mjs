// Run with a downloaded CDE Public Schools and Districts tab-delimited file.
import { readFileSync, writeFileSync } from 'node:fs'
const [header, ...rows] = readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/)
const fields = header.split('\t')
const levels = new Map([
  ['Elementary Schools (Public)', 'elementary school'],
  ['Intermediate/Middle Schools (Public)', 'middle school'],
  ['High Schools (Public)', 'high school'],
])
const schools = []
for (const row of rows) {
  const cells = row.split('\t')
  const get = (field) => cells[fields.indexOf(field)]
  const kind = levels.get(get('SOCType'))
  const lat = Number(get('Latitude')),
    lng = Number(get('Longitude'))
  if (
    !kind ||
    get('StatusType') !== 'Active' ||
    get('Virtual') !== 'N' ||
    !(lat > 37.14 && lat < 37.57 && lng > -122.3 && lng < -121.65)
  )
    continue
  const code = get('CDSCode')
  if (!/^\d{14}$/.test(code) || !get('School')) throw Error('Invalid school row')
  schools.push({
    kind,
    name: get('School'),
    lat,
    lng,
    source: 'https://www.cde.ca.gov/schooldirectory/details?cdscode=' + code,
  })
}
if (schools.length < 100 || !schools.some((s) => s.name === 'El Carmelo Elementary'))
  throw Error('Incomplete school data')
writeFileSync(
  new URL('schools.json', import.meta.url),
  '[\n' + schools.map((s) => JSON.stringify(s)).join(',\n') + '\n]\n',
)
