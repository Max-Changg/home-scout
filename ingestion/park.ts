import { load } from 'cheerio'

export const parkBase =
  'https://www.paloalto.gov/Departments/Community-Services/Parks-Open-Space-Golf-Division/Neighborhood-Parks/'

export function parkPage(html: string) {
  const $ = load(html)
  const name = $('h1').first().text().trim()
  const data = JSON.parse($('.gmap').attr('data-params') ?? '{}')
  const [lat, lng] = String(data.centerPoint).split(',').map(Number)
  const labels = $('.park-feature-list li')
    .toArray()
    .map((el) => $(el).text().trim())
  return { name, lat, lng, labels }
}
