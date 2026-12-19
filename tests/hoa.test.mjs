import { expect, it } from 'vitest'
import { evidence, soldPage } from '../ingestion/hoa.mjs'

const url = 'https://www.mlslistings.com/property/ml123/example'
const fields = `listing_id: ML123
status: Closed
address: "123 Main St Unit 5"
city: San Jose
zip: 95123
price: 750000
sqft_living: 940
hoa_fee: 450
hoa_frequency: Monthly`

it('keeps the unit and the fee frequency in the archived listing', () => {
  const result = evidence(url, fields)
  expect(result).toMatchObject({
    key: '123mainst5|San Jose|95123|750000',
    amount: 450,
    period: 'Monthly',
    sqft: 940,
  })
  expect(evidence(url, fields.replace('Unit 5', '#6')).key).not.toBe(result.key)
  expect(evidence(url, fields.replace('Monthly', '')).period).toBe('')
  expect(evidence(url, fields.replace('Monthly', 'Annually')).period).toBe('Annually')
})
it('rejects missing fees, open listings and mixed listing IDs', () => {
  for (const f of [
    fields.replace('450', ''),
    fields.replace('Closed', 'Active'),
    fields.replace('ML123', 'ML124'),
  ])
    expect(evidence(url, f)).toBeUndefined()
})
it('matches a sold card by price, unit and local calendar date', () => {
  const page =
    soldPage(`<div class="listing-card"><div class="listing-address"><a href="/property/ml123/example">123 Main St #5, San Jose, CA 95123</a></div>
 <b class="listing-price">$750,000</b><span class="status-closed">Sold on Sep 7, 2025</span></div>
 <a class="page-link last" href="/Search/Result/95123/3?view=list"></a>`)
  expect(page.pages).toBe(3)
  expect(page.cards).toEqual([{ url, key: evidence(url, fields).key, date: '2025-09-07' }])
  expect(() => soldPage('<title>Server error</title>')).toThrow()
})

it('requires a consistent garage count and keeps attachment and tandem details', () => {
  const garage = (description) =>
    evidence(url, fields + '\ngarage_spaces: 2\nGarage/Parking | ' + description).garage
  expect(garage('Attached Garage, Tandem Parking, Garage: 2 Car(s)')).toBe('2 cars · attached · tandem')
  expect(garage('Detached, Garage: 2 Car(s)')).toBe('2 cars · detached')
  expect(garage('No Garage, Garage: 2 Car(s)')).toBeUndefined()
  expect(garage('Garage: 1 Car(s)')).toBeUndefined()
  expect(garage('Assigned parking')).toBeUndefined()
})
