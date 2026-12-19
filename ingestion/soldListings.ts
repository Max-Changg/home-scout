import { load } from 'cheerio'

export const site = 'https://www.mlslistings.com'
const addressKey = (address: string) =>
  address
    .toLowerCase()
    .replace(/\b(apt|unit|suite)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
export const saleKey = (address: string, city: string, zip: string, price: number | null) => [addressKey(address), city, zip, price].join('|')

export function soldPage(html: string) {
  const $ = load(html)
  const cards: { url: string; key: string; date: string; image?: string }[] = []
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
      image: $(el).find('img.listing-image').first().attr('data-src')?.replace(/^\/\//, 'https://'),
      key: saleKey(parts[1], parts[2], parts[3], price),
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
