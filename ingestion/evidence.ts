import { rename, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { load } from 'cheerio'
import type { Place } from '../contract'
import { parkBase, parkPage } from './park'
import parks from './parks.json' with { type: 'json' }
import snapshot from './tennis.json' with { type: 'json' }

const policyUrl =
  'https://www.paloalto.gov/Departments/Community-Services/Facility-Rentals/Field-and-Tennis-Court-Reservations'
const courts = parks.filter((p) => p.kind === 'tennis' && p.source.startsWith(parkBase))
export const tennisParks = courts.map((p) => p.name)

async function cityPage(source: string) {
  const response = await fetch(source, { redirect: 'error', signal: AbortSignal.timeout(4000) })
  if (response.status !== 200) throw Error('City page unavailable')
  return response.text()
}

async function readPolicy() {
  const $ = load(await cityPage(policyUrl))
  const expected =
    /^Tennis courts are available for reservation for [A-Za-z ,/]+ use only\. Otherwise, tennis courts are available for individual use on a first-come, first-served basis\.$/
  const paragraphs = $('p')
    .toArray()
    .map((p) => $(p).text().replace(/\s+/g, ' ').trim())
  if (
    $('h1').first().text().trim() !== 'Field and Tennis Court Reservations' ||
    !paragraphs.some((p) => expected.test(p))
  )
    throw Error('Tennis policy changed, review the city source')
  return {
    individualUse: 'Palo Alto city courts are first-come, first-served for individuals outside reservations.',
    source: policyUrl,
    checkedAt: new Date().toISOString(),
  }
}

async function readCourt(court: Place) {
  const { name, labels } = parkPage(await cityPage(court.source))
  if (name !== court.name || !labels.includes('Tennis Courts'))
    throw Error('Unverified court at ' + court.name)
  // Positive park-level facts only. A missing label cannot establish absence or court accessibility.
  const parkFeatures = ['Drinking Fountains', 'Restrooms', 'Wheelchair Access'].filter((f) =>
    labels.includes(f),
  )
  return { name, source: court.source, checkedAt: new Date().toISOString(), parkFeatures }
}

const file = fileURLToPath(new URL('tennis.json', import.meta.url))
export async function refreshTennis(target = file) {
  const [policy, parks] = await Promise.all([readPolicy(), Promise.all(courts.map(readCourt))])
  await writeFile(target + '.tmp', JSON.stringify({ policy, parks }, null, 2) + '\n')
  await rename(target + '.tmp', target)
}

let policy: Awaited<ReturnType<typeof readPolicy>> = snapshot.policy
const facts = new Map<string, Awaited<ReturnType<typeof readCourt>>>(snapshot.parks.map((p) => [p.source, p]))
const stale = (date?: string) => !date || !(Date.parse(date) >= Date.now() - 30 * 86_400_000)

export function tennisEvidence(place: Place) {
  const park = facts.get(place.source)
  if (place.kind !== 'tennis' || !park || park.name !== place.name || !tennisParks.includes(park.name)) return
  return { ...park, policy, availability: 'unknown', stale: stale(park.checkedAt) || stale(policy.checkedAt) }
}

const pending = new Map<string, Promise<void>>()
const retryAt = new Map<string, number>()
function update(url: string, fetchAndSave: () => Promise<void>) {
  const existing = pending.get(url)
  if (existing) return existing
  if ((retryAt.get(url) ?? 0) > Date.now()) return
  const task = fetchAndSave()
    .catch(() => {
      retryAt.set(url, Date.now() + 60_000)
    })
    .finally(() => pending.delete(url))
  pending.set(url, task)
  return task
}

export async function researchTennis(park: string) {
  // Only a local catalog entry can supply a URL, never the caller.
  const court = courts.find((p) => p.name.toLowerCase() === park.trim().toLowerCase())
  if (!court) return { status: 'unknown' }
  const current = tennisEvidence(court)
  if (current && !current.stale) return { status: 'cached', evidence: current }
  await Promise.all([
    stale(current?.checkedAt) &&
      update(court.source, async () => {
        facts.set(court.source, await readCourt(court))
      }),
    stale(policy.checkedAt) &&
      update(policyUrl, async () => {
        policy = await readPolicy()
      }),
  ])
  const evidence = tennisEvidence(court)
  if (!evidence) return { status: 'unknown' }
  return { status: evidence.stale ? 'stale' : 'refreshed', evidence }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await refreshTennis()
