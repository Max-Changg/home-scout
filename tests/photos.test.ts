import { expect, it } from 'vitest'
import { attachCovers, soldCovers } from '../ingestion/listingPhotos'
import { act, attachPhotos } from '../session'
import { gallery, photoInput } from '../photos'
import type { Home } from '../contract'

const home: Home = {
  id: 'home',
  address: '3477 South Ct',
  city: 'Palo Alto',
  state: 'CA',
  source: 'https://realestatedataset.com/california/94306',
  lat: 37.42,
  lng: -122.12,
  price: 1340000,
  priceType: 'sold',
  date: '2025-09-25',
  beds: 3,
  baths: 2,
  sqft: 1118,
  places: [],
}
const source = 'https://www.redfin.com/CA/Palo-Alto/3477-South-Ct-94306/home/1315395'
const request = { searchId: crypto.randomUUID(), id: home.id, source }
it('accepts address-bearing listing pages and rejects near misses, redirects and wrong units', () => {
  expect(gallery(home, { ...request, source: source + '?utm_source=chatgpt' }).source).toBe(source)
  const unit = {
    ...home,
    address: '1945 Mount Vernon Ct #14',
    city: 'Mountain View',
    source: 'https://realestatedataset.com/california/94040',
  }
  const listing = 'https://www.redfin.com/CA/Mountain-View/1945-Mount-Vernon-Ct-94040/unit-14/home/1095176'
  expect(gallery(unit, { ...request, source: listing }).source).toBe(listing)
  expect(
    gallery(unit, {
      ...request,
      source:
        'https://www.zillow.com/homedetails/1945-Mount-Vernon-Ct-APT-14-Mountain-View-CA-94040/19514055_zpid/',
    }).photos,
  ).toEqual([])
  for (const url of [
    listing.replace('unit-14', 'unit-4'),
    listing.replace('/unit-14', ''),
    listing.replace('94040', '94041'),
  ])
    expect(() => gallery(unit, { ...request, source: url })).toThrow()
  for (const url of [
    source.replace('3477', '3080'),
    source.replace('.com', '.com.evil.org'),
    source.replace('/home/', '/redirect/'),
    source.replace('https:', 'http:'),
  ])
    expect(() => gallery(home, { ...request, source: url })).toThrow()
  expect(
    gallery(home, { ...request, photos: [{ room: 'Kitchen', url: 'https://evil.org/photo.jpg' }] }).photos,
  ).toEqual([])
  expect(
    gallery(home, photoInput.parse({ ...request, photos: [{ room: 'Kitchen', url: 'javascript:alert(1)' }] }))
      .photos,
  ).toEqual([])
})

it('keeps late results with the original saved home, isolated to its search', () => {
  const homes = [home, { ...home, id: 'next', address: '3080 South Ct' }]
  const { searchId } = act(homes, { type: 'select', id: home.id })
  act(homes, { searchId, type: 'save', id: home.id, revision: 1 })
  act(homes, { searchId, type: 'select', id: 'next', revision: 2 })
  const photo = {
    room: 'Kitchen',
    url: 'https://ssl.cdn-redfin.com/photo/8/bigphoto/515/ML81447515_2_4.jpg',
  } as const
  attachPhotos(homes, {
    searchId,
    id: home.id,
    source,
    year: 2015,
    listingId: 'ML81447515',
    photos: [
      photo,
      { ...photo, url: photo.url.replace('ML81447515', 'ML82044654') },
      { ...photo, url: 'https://ssl.cdn-redfin.com/photo/rent/example.jpg' },
    ],
  })
  attachPhotos(homes, { searchId, id: home.id, source })
  const { state } = act(homes, { searchId, type: 'sync' }).result
  expect(state.selected).toBe('next')
  expect(state.saved).toEqual([home.id])
  expect(state.galleries).toEqual({ home: [{ source, year: 2015, photos: [photo] }] })
  const other = act(homes, { type: 'results' })
  expect(other.result.state.galleries).toBeUndefined()
  expect(() => attachPhotos(homes, { ...request, searchId: other.searchId })).toThrow(/Open/)
})

it('shows the sold card cover only for the same unit and transaction', () => {
  const image = 'https://media.mlslmedia.com/property/MLSL/81998739/example/2/1'
  const html = `<div class="listing-card">
    <div class="listing-address"><a href="/property/ml81998739/765-san-antonio-rd-61-palo-alto-ca-94303/16964877">
      765 San Antonio Rd #61, Palo Alto, CA 94303</a></div>
    <div class="listing-price">$1,250,000</div>
    <span class="status-closed">Sold on May 7, 2025</span>
    <img class="listing-image" data-src="${image}">
  </div>`
  const { covers } = soldCovers(html)
  expect(covers).toHaveLength(1)
  const sale = {
    ...home,
    address: '765 San Antonio Rd Unit 61',
    source: 'https://realestatedataset.com/california/94303',
    date: '2025-05-07',
    price: 1250000,
  }
  const homes = [sale, { ...sale, address: '765 San Antonio Rd #6' }, { ...sale, date: '2024-05-07' }]
  attachCovers(homes, { home: covers[0] })
  expect(homes.map(h => h.image)).toEqual([image, undefined, undefined])
  expect(soldCovers(html.replace(image, image.replace('81998739', '12345678'))).covers).toEqual([])
})
