import { load } from 'cheerio'
import { readFileSync, appendFileSync, existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setTimeout as pause } from 'node:timers/promises'
import { parse } from 'csv-parse/sync'

const site = 'https://www.mlslistings.com'
const addressKey = (address) =>
  address
    .toLowerCase()
    .replace(/\b(apt|unit|suite)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
const key = (address, city, zip, price) => [addressKey(address), city, zip, price].join('|')

export function soldPage(html) {
  const $ = load(html)
  const cards = []
  $('.listing-card').each((_, el) => {
    const a = $(el).find('.listing-address a')
    const url = a.attr('href')
    const parts = a
      .text()
      .trim()
      .match(/^(.+),\s*([^,]+),\s*CA (\d{5})$/)
    const time = Date.parse($(el).find('.status-closed').text().replace('Sold on ', '') + ' UTC')
    const price = Number($(el).find('.listing-price').text().replace(/[$,]/g, ''))
    if (!url?.startsWith('/property/') || !parts || !Number.isFinite(time) || !price) return
    cards.push({
      url: site + url,
      key: key(parts[1], parts[2], parts[3], price),
      date: new Date(time).toISOString().slice(0, 10),
    })
  })
  if (!cards.length && !/No results found|No listings found/i.test($('body').text()))
    throw Error('No readable sold results')
  const pages = Number(
    $('.page-link.last')
      .attr('href')
      ?.match(/\/(\d+)\?/)?.[1] || 1,
  )
  return { cards, pages, next: $('.page-link[aria-label="Next"]').attr('href') }
}

function garageDescription(fields, spaces) {
  const line = fields.match(/^Garage\/Parking\s*\|[ \t]*(.+)$/im)?.[1]
  const count = Number(line?.match(/\bGarage:\s*(\d+) Car\(s\)/i)?.[1])
  if (!line || /\bNo Garage\b/i.test(line) || !count || count !== Number(spaces)) return
  const details = [count === 1 ? '1 car' : count + ' cars']
  if (/\bAttached Garage\b/i.test(line)) details.push('attached')
  else if (/\bDetached\b/i.test(line)) details.push('detached')
  if (/\bTandem Parking\b/i.test(line)) details.push('tandem')
  return details.join(' · ')
}

export function evidence(url, fields) {
  const x = Object.fromEntries(
    [...fields.matchAll(/^\s*?(\w+):[ \t]*(.*)$/gm)].map((m) => [m[1], m[2].trim().replace(/^"|"$/g, '')]),
  )
  if (
    !/^https:\/\/(?:www|about)\.mlslistings\.com\/property\//i.test(url) ||
    !x.listing_id ||
    url.split('/')[4].toUpperCase() !== x.listing_id.toUpperCase() ||
    x.status !== 'Closed' ||
    !x.address ||
    !(Number(x.hoa_fee) > 0) ||
    !Number.isFinite(Number(x.hoa_fee))
  )
    return
  return {
    key: key(x.address, x.city, x.zip, x.price),
    sqft: Number(x.sqft_living),
    listing: x.listing_id,
    amount: Number(x.hoa_fee),
    garage: garageDescription(fields, x.garage_spaces),
    period: x.hoa_frequency || '',
    url,
  }
}

const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '')
const lines = (path) =>
  read(path)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
function save(path, text) {
  writeFileSync(path + '.tmp', text)
  renameSync(path + '.tmp', path)
}

async function run(dir, seed, collect) {
  mkdirSync(dir, { recursive: true })
  const homes = JSON.parse(readFileSync(new URL('./homes.json', import.meta.url))).homes
  const byKey = new Map()
  for (const h of homes) {
    const k = key(h.address, h.city, h.source.slice(-5), h.price)
    if (!byKey.has(k)) byKey.set(k, [])
    byKey.get(k).push(h)
  }
  const match = (k, check) => {
    const candidates = byKey.get(k)?.filter(check)
    return candidates?.length === 1 ? candidates[0] : undefined
  }
  const history = join(dir, 'lookup.jsonl')
  const log = join(dir, 'pages.jsonl')
  const [columns, ...rows] = parse(readFileSync(seed))
  const previous = rows.map((row) => Object.fromEntries(columns.map((c, i) => [c, row[i]])))
  if (!columns.includes('garage_detail')) columns.push('garage_detail')
  const found = new Map()
  const conflicts = new Set()
  const byId = new Map(homes.map((h) => [h.id, h]))
  for (const row of previous) {
    const h = byId.get(row.home_scout_id)
    if (
      !h ||
      h.address !== row.address ||
      h.city !== row.city ||
      h.price !== +row.sale_usd ||
      h.sqft !== +row.sqft ||
      h.date !== row.home_scout_sale_date ||
      !(+row.listed_hoa_usd > 0) ||
      !row.listing_source
        .toLowerCase()
        .replace('https://about.mlslistings.com/', site + '/')
        .startsWith(site + '/property/' + row.listing_id.toLowerCase() + '/') ||
      (row.monthly_hoa_usd && (row.frequency !== 'Monthly' || row.monthly_hoa_usd !== row.listed_hoa_usd))
    )
      throw Error('Invalid seed ' + row.home_scout_id)
    found.set(h.id, row)
  }
  const tried = new Set()
  function apply(entry) {
    if (entry.url) tried.add(entry.url)
    for (const { url, fields } of entry.results) {
      const e = evidence(url, fields)
      if (!e) continue
      const h = match(e.key, (h) => h.sqft === e.sqft && (!entry.date || h.date === entry.date))
      if (!h || (entry.date && entry.id !== h.id) || conflicts.has(h.id)) continue
      const old = found.get(h.id)
      if (
        old &&
        (old.listing_id !== e.listing ||
          +old.listed_hoa_usd !== e.amount ||
          (old.frequency && e.period && old.frequency !== e.period))
      ) {
        conflicts.add(h.id)
        found.delete(h.id)
        continue
      }
      if (old && (old.frequency || !e.period)) {
        old.garage_detail ||= e.garage
        if (entry.date) old.additional_sale_date_source ||= url
        continue
      }
      const monthly = e.period === 'Monthly'
      found.set(h.id, {
        home_scout_id: h.id,
        address: h.address,
        city: h.city,
        home_scout_sale_date: h.date,
        sale_usd: h.price,
        sqft: h.sqft,
        listing_id: e.listing,
        garage_detail: e.garage || old?.garage_detail,
        listed_hoa_usd: e.amount,
        frequency: e.period,
        monthly_hoa_usd: monthly ? e.amount : '',
        listing_source: url,
        status: monthly ? 'monthly' : 'check period',
        additional_sale_date_source: entry.date ? url : '',
      })
    }
  }
  lines(history).forEach(apply)
  const sources = join(dir, 'supplement.jsonl')
  function report() {
    for (const { id, listing, amount, monthly, includes, source, dateSource } of lines(sources)) {
      const row = found.get(id)
      if (!row || row.listing_id !== listing || +row.listed_hoa_usd !== +amount) continue
      if (monthly && !row.frequency) {
        row.frequency = 'Monthly'
        row.monthly_hoa_usd = amount
        row.status = 'monthly'
        row.additional_frequency_source = monthly
      }
      if (includes && source) {
        row.reported_inclusions_partial = includes
        row.inclusions_source = source
      }
      if (dateSource) row.additional_sale_date_source = dateSource
    }
    const rows = [...found.values()]
    const csv = [columns, ...rows.map((r) => columns.map((c) => r[c] ?? ''))]
    save(
      join(dir, 'fees.csv'),
      csv.map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\n') +
        '\n',
    )
    save(
      join(dir, 'unmatched.csv'),
      'home_scout_id\n' +
        homes
          .filter((h) => h.type !== 'Single family' && !found.has(h.id))
          .map((h) => h.id)
          .join('\n') +
        '\n',
    )
    save(join(dir, 'conflicts.txt'), [...conflicts].join('\n'))
    console.log(
      new Date().toISOString(),
      rows.length,
      'fees,',
      rows.filter((r) => r.monthly_hoa_usd).length,
      'monthly,',
      conflicts.size,
      'conflicts',
    )
  }
  report()
  if (!collect) return
  const pages = new Map(lines(log).map((p) => [p.zip + ':' + p.page, p]))
  const zips = [...new Set(homes.filter((h) => h.type !== 'Single family').map((h) => h.source.slice(-5)))]
  for (const zip of zips) {
    let next
    for (let page = 1; ; page++) {
      let data = pages.get(zip + ':' + page)
      if (!data) {
        const body = new URLSearchParams({
          transactionType: 'recentlySold',
          searchText: zip,
          sold_in: 'Last2Years',
        })
        body.append('property_type', 'Condominium')
        body.append('property_type', 'Townhouse')
        if (page > 1 && !next?.startsWith('/Search/Result/')) throw Error('Invalid pagination')
        try {
          await pause(1000)
          const r = await fetch(site + (page === 1 ? '/Search/ResultPost' : next), {
            ...(page === 1 ? { method: 'POST', body } : {}),
            signal: AbortSignal.timeout(50000),
          })
          if (r.status === 429 || r.status === 403) return console.warn('Stopped', r.status)
          if (!r.ok) throw Error('HTTP ' + r.status)
          data = { zip, page, ...soldPage(await r.text()) }
          data.cards = data.cards.filter((c) => byKey.has(c.key))
          appendFileSync(log, JSON.stringify(data) + '\n')
        } catch (err) {
          console.warn(zip, page, err.message)
          break
        }
      }
      for (const card of data.cards) {
        const h = match(card.key, (h) => h.date === card.date)
        if (!h || tried.has(card.url) || found.get(h.id)?.monthly_hoa_usd) continue
        await pause(1000)
        try {
          const r = await fetch(card.url, {
            headers: { Accept: 'text/markdown' },
            signal: AbortSignal.timeout(25000),
          })
          if ([403, 429].includes(r.status)) return console.warn('Stopped', r.status)
          if (!r.ok) throw Error('HTTP ' + r.status)
          const fields = (await r.text())
            .split('\n')
            .filter((l) =>
              /^(listing_id|status|price|sqft_living|address|city|zip|hoa_fee|hoa_frequency|garage_spaces):/.test(l) || /^Garage\/Parking\s*\|/i.test(l),
            )
            .join('\n')
          if (!fields.includes('listing_id:')) throw Error('Missing structured fields')
          const entry = { id: h.id, date: card.date, url: card.url, results: [{ url: card.url, fields }] }
          appendFileSync(history, JSON.stringify(entry) + '\n')
          apply(entry)
        } catch (err) {
          console.warn(h.id, err.message)
        }
      }
      console.log(zip, page, '/', data.pages)
      report()
      next = data.next
      if (page >= data.pages) break
    }
  }
  console.log('Pass finished. Check page and property errors above.')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, seed, mode] = process.argv.slice(2)
  if (!dir || !seed) throw Error('Usage: node ingestion/hoa.mjs OUTPUT_DIRECTORY SEED_CSV [--collect]')
  await run(dir, seed, mode === '--collect')
}
