import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const url = process.env.URL || 'http://127.0.0.1:8787'
const criteria = { cities: ['Palo Alto'], minBeds: 3, maxPrice: 2e6, near: 'school', maxMiles: 0.5 }
const host = (await build({ entryPoints: ['tests/bridge.mjs'], bundle: true, write: false })).outputFiles[0]
  .text
const browser = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})

// Chat calls never inject their responses into the open dashboard. It must follow the search itself.
async function search({ searchId, revision } = {}, action = { type: 'refine', criteria }) {
  const response = await fetch(url + '/mcp', {
    method: 'POST',
    headers: { accept: 'text/event-stream, application/json', 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'home_search', arguments: { searchId, revision, ...action } },
    }),
  })
  const { result, error } = await response.json()
  if (error || result.isError) throw Error(error?.message || result.content[0].text)
  return result.structuredContent
}

async function mount(width, tool, initial) {
  const mobile = width === 390
  const page = await browser.newPage({
    viewport: { width, height: 850 },
    colorScheme: mobile ? 'dark' : 'light',
    hasTouch: mobile,
  })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url + '/health')
  await page.setContent(
    '<style>body{margin:0}iframe{border:none;width:100%;height:100vh}</style><iframe></iframe>',
  )
  await page.evaluate(
    (options) => {
      Object.assign(window, options)
    },
    { tool, initial },
  )
  await page.addScriptTag({ content: host })
  const frame = page.frameLocator('iframe')
  const button = (name) => frame.getByRole('button', { name, exact: true })
  const context = () => page.evaluate(() => window.context)
  const close = async () => {
    assert.ok(await frame.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert.deepEqual(errors, [])
    assert.equal(await page.evaluate(() => !!window.regressed), false)
    await page.close()
  }
  return { page, frame, button, context, close }
}

async function introduction(width) {
  const args = { type: 'refine', criteria: { cities: ['Palo Alto'] } }
  const start = await search({}, args)
  assert.equal(start.question.key, 'intro:budget')
  assert.equal(start.top, undefined)
  const card = await mount(width, 'home_question', { searchId: start.searchId })
  const { page, frame, button } = card
  await button('Show homes now').waitFor()
  assert.equal(await frame.locator('canvas, nav').count(), 0)
  await button('Other').click()
  await frame.getByRole('textbox', { name: 'Custom answer' }).fill('$2M')
  await button('Apply').click()
  await button('No preference').waitFor()
  await frame.getByRole('button', { name: /^3\+/ }).click()
  await page.waitForFunction(() => window.chatMessage?.includes('dashboard'), null, { timeout: 5000 })
  assert.equal((await card.context()).criteria.minBeds, 3)
  assert.equal((await card.context()).criteria.maxPrice, 2000000)
  const panel = await mount(width, 'home_dashboard', { searchId: start.searchId })
  await panel.frame.locator('.summary').first().waitFor()
  await panel.close()
  await card.close()
  const start2 = await search({}, args)
  const skip = await mount(width, 'home_question', { searchId: start2.searchId })
  await skip.button('Show homes now').click()
  await skip.page.waitForFunction(() => window.chatMessage?.includes('dashboard'), null, { timeout: 5000 })
  assert.deepEqual((await skip.context()).criteria, args.criteria)
  await skip.close()
}

// Hold the MCP response to distinguish local feedback from a fast backend.
async function immediate(width) {
  const panel = await mount(width, 'home_dashboard', { criteria })
  const { page, button, frame, context } = panel
  await frame.locator('.summary').first().waitFor()
  const { searchId } = await context()
  const card = await mount(width, 'home_question', { searchId })
  await card.button('No').waitFor()
  const hold = async (p) =>
    p.evaluate(() => {
      window.delayAction = true
      delete window.releaseAction
    })
  const release = async (p) => {
    await p.waitForFunction(() => !!window.releaseAction)
    await p.evaluate(() => window.releaseAction())
  }
  await hold(page)
  await button('Saved 0').click()
  await frame.getByText('Start your shortlist').waitFor({ timeout: 450 })
  assert(await button('Compare').isDisabled())
  await button('Explore').click()
  await frame.locator('.summary').first().waitFor({ timeout: 450 })
  await release(page)
  await page.waitForFunction(() => window.context.mode === 'results' && window.context.revision === 3)
  // The card is now two revisions behind, but the question is identical.
  await hold(card.page)
  await card.button('No').click()
  await card.frame.getByText('Excluding condos…').waitFor({ timeout: 450 })
  await release(card.page)
  await card.page.waitForFunction(() => window.context?.confirmed === 19)
  assert.doesNotMatch(await card.frame.locator('body').innerText(), /repeat your change|no longer applies/i)
  await frame.getByText(/19 matching sales/).waitFor()
  await card.close()
  assert.equal(await button('View profile').count(), 0)
  await button('Remove School within 0.5 mi').click()
  await page.waitForFunction(() => !window.context.criteria.near)
  assert.equal((await context()).criteria.maxMiles, undefined)
  assert.equal((await context()).criteria.maxPrice, 2e6)
  await button('Edit filters').click()
  await frame.getByRole('dialog').waitFor()
  await panel.close()
}

async function editFilters(width) {
  const proximity = ['school', 'supermarket', 'park'].map((near) => ({ near, maxMiles: 0.45 }))
  const initial = { cities: ['Palo Alto'], minBeds: 3, maxPrice: 2e6, proximity }
  const { page, frame, button, context, close } = await mount(width, 'home_dashboard', { criteria: initial })
  const edit = button('Edit filters')
  const dialog = frame.getByRole('dialog', { name: 'Edit filters' })
  await edit.press('Enter')
  await dialog.getByRole('button', { name: /^Budget/ }).waitFor()
  assert.doesNotMatch(await dialog.innerText(), /Add filter|Profile|Undo|Search history/)
  assert.equal(await dialog.getByRole('combobox').count(), 0)
  await dialog.getByRole('button', { name: /^Beds & baths/ }).click()
  const before = await context()
  await button('2.5+').click()
  await button('Apply').click()
  await page.waitForFunction(() => window.context.criteria.minBaths === 2.5)
  assert.equal((await context()).revision, before.revision + 1)
  assert.deepEqual((await context()).criteria, { ...initial, minBaths: 2.5 })
  await button('Edit 3+ beds · 2.5+ baths').click()
  await dialog.getByRole('group', { name: 'Bedrooms' }).getByRole('button', { name: 'Any' }).click()
  await button('Apply').click()
  await page.waitForFunction(() => !window.context.criteria.minBeds)
  assert.equal((await context()).criteria.minBaths, 2.5)

  await button('Edit School within 0.45 mi').click()
  await dialog.getByLabel('Maximum distance in miles').fill('1')
  await button('Apply').click()
  await page.waitForFunction(() => window.context.criteria.proximity[0].maxMiles === 1)
  await button('Remove Supermarket within 0.45 mi').click()
  await page.waitForFunction(() => window.context.criteria.proximity.length === 2)
  const remaining = await context()
  assert.deepEqual(remaining.criteria.proximity, [{ near: 'school', maxMiles: 1 }, proximity[2]])
  const restored = await search(remaining, {
    type: 'refine', criteria: { proximity: [...remaining.criteria.proximity, proximity[1]] },
  })
  await button('Edit Supermarket within 0.45 mi').waitFor()
  await search(restored, { type: 'back' })
  await button('Edit Supermarket within 0.45 mi').waitFor({ state: 'detached' })
  assert.deepEqual((await context()).criteria, remaining.criteria)
  await close()
}

async function amenities(width) {
  const { page, frame, button, close } = await mount(width, 'home_dashboard', {
    criteria: {
      cities: ['Palo Alto'], minBeds: 3, maxPrice: 2e6,
      proximity: ['school', 'supermarket', 'park'].map((near) => ({ near, maxMiles: 0.45 })),
    },
  })
  await button('Hide places').waitFor()
  const pins = frame.locator('.place-pin')
  const colors = new Set()
  for (const icon of ['graduation-cap', 'shopping-basket', 'trees']) {
    const pin = frame.locator('.place-pin:visible:has(.lucide-' + icon + ')').first()
    colors.add(await pin.evaluate((el) => getComputedStyle(el).color))
    assert.match(await pin.getAttribute('href'), /^https:\/\//)
  }
  assert.equal(colors.size, 3)
  const names = frame.locator('.place-pin[data-name] .place-name:visible')
  if (width === 390) {
    assert.equal(await names.count(), 0)
    await button('Zoom in').click()
  }
  await names.first().waitFor()
  await button('Fit homes on map').click()
  await button('Hide places').click()
  await pins.first().waitFor({ state: 'detached' })
  await button('Show places').click()
  await frame.locator('.home-pin').filter({ hasText: /^4$/ }).press('Enter')
  await page.waitForFunction(() => window.context?.selected?.number === 4)
  const store = frame.locator('.place-pin:visible[aria-label*="Grocery Outlet"]').first()
  if (width === 390) await store.focus()
  else await store.hover()
  const tip = await store.evaluate((el) => getComputedStyle(el, '::after').content)
  assert.match(tip, /Grocery Outlet · 0.23 mi from #4 \(straight line\)/)
  const active = await page.evaluate(() => window.context)
  await search(active, { type: 'open', id: active.selected.id })
  await frame.locator('.place-letter').first().waitFor()
  await frame.locator('.place-index').first().waitFor()
  assert.deepEqual(
    await frame.locator('.place-letter').allTextContents(),
    await frame.locator('.place-index').allTextContents(),
  )
  await close()
}

async function photoSearch(width) {
  const { page, button, frame, context, close } = await mount(width, 'home_dashboard', { criteria })
  const street = '3477 South Ct'
  await frame.locator('.home-pin[title*="3477 South Ct"]').first().press('Enter')
  await button('Ask about this home').click()
  await page.waitForFunction(() => window.chatMessage)
  assert.match(await page.evaluate(() => window.chatMessage), /3477 South Ct, Palo Alto, CA 94306/)
  assert.equal((await context()).selected.price, 1340000)
  assert.equal(await button('Open home').count(), 0)
  await frame.locator('.dash-results .detail').waitFor()
  await frame.locator('.detail').getByText('Question sent. See ChatGPT for the answer.').waitFor()
  await page.evaluate(() => delete window.chatMessage)
  await button('Find photos').click()
  await page.waitForFunction(() => window.chatMessage)
  const prompt = await page.evaluate(() => window.chatMessage)
  assert.match(prompt, /3477 South Ct, Palo Alto, CA 94306/)
  assert.match(prompt, /embed.*verified.*inline in chat/i)
  assert.match(prompt, /always.*original photo link/i)
  assert.match(prompt, /gallery link/i)
  const { searchId, selected, listingPhoto } = await context()
  assert.equal(selected.address, street)
  const source = 'https://www.redfin.com/CA/Palo-Alto/3477-South-Ct-94306/home/1315395'
  const kitchen = 'https://ssl.cdn-redfin.com/photo/8/bigphoto/515/ML81447515_2_4.jpg'
  const bath = 'https://ssl.cdn-redfin.com/photo/8/bigphoto/515/ML81447515_9_4.jpg'
  // Simulate the model's call and render the actual inline card in a second host.
  const card = await mount(width, 'record_home_photos', {
    searchId,
    id: selected.id,
    source,
    listingId: 'ML81447515',
    photos: [
      { room: 'Kitchen', url: kitchen },
      { room: 'Bathroom', url: bath },
    ],
    year: 2015,
  })
  await card.frame.getByRole('heading', { name: street }).waitFor()
  if (process.env.SCOUT_CHECK_PHOTO_LINKS === '1') {
    await card.frame.getByAltText('Kitchen').evaluate((img) => img.decode())
    await card.frame.getByAltText('Bathroom').evaluate((img) => img.decode())
  }
  await card.frame.getByAltText('Kitchen').dispatchEvent('error')
  await card.frame.getByText('Preview unavailable').first().waitFor()
  assert.equal(await card.frame.getByRole('link', { name: 'Kitchen' }).getAttribute('href'), kitchen)
  assert.equal(await card.frame.getByRole('link', { name: 'Bathroom' }).getAttribute('href'), bath)
  await card.close()
  await frame.getByText('redfin.com · 2015').waitFor()
  await button('Save ' + street).click()
  await page.waitForFunction(() => window.context.saved.length === 1)
  await close()
  const again = await mount(width, 'home_dashboard', { searchId })
  await again.button('Saved 1').click()
  const row = again.frame.locator('.summary').filter({ hasText: street })
  if (process.env.SCOUT_CHECK_PHOTO_LINKS === '1') {
    assert.equal(await row.locator('img').getAttribute('src'), listingPhoto?.url ?? kitchen)
  }
  await row.click()
  await again.button('Ask about this home').click()
  await again.page.waitForFunction(() => window.chatMessage)
  assert.match(await again.page.evaluate(() => window.chatMessage), /3477 South Ct, Palo Alto, CA 94306/)
  if (process.env.SCOUT_CHECK_PHOTO_LINKS === '1') {
    assert.equal(await again.frame.locator('.property-photo img').getAttribute('src'), listingPhoto?.url ?? kitchen)
  }
  await again.frame.getByText('Photo links saved with this home').waitFor()
  assert.equal(await again.frame.locator('.room-photo').count(), 2)
  assert.equal(await again.frame.getByRole('link', { name: 'Kitchen' }).getAttribute('href'), kitchen)
  assert.equal(await again.frame.getByRole('link', { name: 'Bathroom' }).getAttribute('href'), bath)
  // Optional live check for disappearing photos or a CDN serving an HTML error page.
  if (width === 1080 && process.env.SCOUT_CHECK_PHOTO_LINKS === '1') {
    for (const room of ['Kitchen', 'Bathroom']) {
      const popup = again.page.waitForEvent('popup')
      await again.frame.getByRole('link', { name: room }).click()
      const photo = await popup
      try {
        await photo.locator('img').first().evaluate((img) => img.decode(), undefined, { timeout: 12000 })
        assert.equal(await photo.evaluate(() => document.contentType), 'image/jpeg')
      } finally {
        await photo.close()
      }
    }
  }
  await again.close()
}

async function markers(width) {
  const { page, button, frame, context, close } = await mount(width, 'home_dashboard', { criteria })
  const pins = frame.locator('.home-pin')
  let lookups = 0
  await page.route('**/mcp', (route) => {
    const { id, params } = route.request().postDataJSON()
    if (params?.name !== 'home_street_view') return route.continue()
    lookups++
    const view = { url: 'https://www.google.com/maps/embed/v1/streetview?pano=fixture' }
    return route.fulfill({ json: { jsonrpc: '2.0', id, result: { content: [], _meta: { view } } } })
  })
  await page.route('https://www.google.com/maps/embed/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: 'Panorama fixture' }),
  )
  const last = pins.filter({ hasText: /^43$/ })
  await last.waitFor()
  // Pause before release to remove inertia. No home should jump when the camera settles.
  const map = await frame.locator('.map-canvas').boundingBox()
  const centers = () => pins.evaluateAll((items) =>
    items.map((el) => {
      const box = el.getBoundingClientRect()
      return [box.x + box.width / 2, box.y + box.height / 2]
    }),
  )
  const initial = await centers()
  await page.mouse.move(map.x + 120, map.y + 120)
  await page.mouse.down()
  await page.mouse.move(map.x + 200, map.y + 150, { steps: 10 })
  await page.waitForTimeout(300)
  const held = await centers()
  await page.mouse.up()
  await button('Search this area').waitFor()
  const released = await centers()
  assert.equal(released.length, 43)
  for (const [index, [x, y]] of released.entries()) {
    assert.ok(Math.abs(held[index][0] - initial[index][0] - 80) <= 1, 'Drag x for home ' + (index + 1))
    assert.ok(Math.abs(held[index][1] - initial[index][1] - 30) <= 1, 'Drag y for home ' + (index + 1))
    assert.ok(Math.hypot(x - held[index][0], y - held[index][1]) <= 1, 'Jump on release for home ' + (index + 1))
  }
  await button('Fit homes on map').click()
  await button('Search this area').waitFor({ state: 'hidden' })
  // Overlapping sales can cover one another. Exercise hover on an exposed circle.
  const exposed = async (selector) => {
    const matches = frame.locator(selector)
    const index = await matches.evaluateAll((items) => items.findIndex((el) => {
      const box = el.getBoundingClientRect()
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === el
    }))
    assert.ok(index >= 0, 'No exposed ' + selector)
    return matches.nth(index)
  }
  const compact = await exposed('.home-pin[data-price]:not([data-visible])')
  const edge = await exposed('.home-pin[data-edge]')
  await edge.hover()
  assert.ok(
    await edge.evaluate((el) => {
      const price = getComputedStyle(el, '::after')
      return price.content !== 'none' && parseFloat(price.top) >= el.clientHeight
    }),
  )
  await page.mouse.move(0, 0)
  const position = await compact.boundingBox()
  const priceText = (el) => getComputedStyle(el, '::after').content
  assert.equal(await compact.evaluate(priceText), 'none')
  await compact.hover()
  assert.equal(await compact.evaluate(priceText), '"' + (await compact.getAttribute('data-price')) + '"')
  const hovered = await compact.boundingBox()
  assert.ok(Math.hypot(hovered.x - position.x, hovered.y - position.y) < 1)
  assert.ok(
    await compact.evaluate((el) => {
      const others = [...el.parentElement.querySelectorAll('.home-pin')].filter((pin) => pin !== el)
      return others.every((pin) => Number(getComputedStyle(pin).zIndex) < Number(getComputedStyle(el).zIndex))
    }),
  )
  await page.mouse.move(0, 0)
  assert.equal(await compact.evaluate(priceText), 'none')
  const numberStyle = (el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]
  const originalColors = await frame.locator('.summary .home-number').first().evaluate(numberStyle)
  const baseline = await context()
  const expected = Array.from({ length: 43 }, (_, i) => String(i + 1))
  assert.deepEqual(await pins.allTextContents(), expected)
  assert.deepEqual(await frame.locator('.summary .home-number').allTextContents(), expected.slice(0, 12))
  // Sales 23 and 42 project within one circle at the initial zoom.
  const stack = pins.filter({ hasText: /^42$/ })
  const nearby = pins.filter({ hasText: /^23$/ })
  const a = await stack.boundingBox()
  const b = await nearby.boundingBox()
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < a.width / 2)
  const point = [a.x + a.width / 2, a.y + a.height / 2]
  if (width === 390) await page.touchscreen.tap(...point)
  else await page.mouse.click(...point)
  const choices = frame.locator('.home-choices')
  for (const number of [23, 42]) {
    await choices.locator('[data-home-id="' + baseline.homeNumbers[number] + '"]').waitFor()
  }
  await page.keyboard.press('Escape')
  await choices.waitFor({ state: 'hidden' })
  const address = (await last.getAttribute('title')).split(' · ')[0]
  await page.route('https://imagery.nationalmap.gov/**', (route) => route.abort())
  await page.evaluate(() => (window.delayAction = true))
  const beforePreview = await centers()
  const checkPreview = async () => {
    assert.deepEqual(await pins.allTextContents(), expected)
    assert.equal(await last.getAttribute('data-status'), 'preview')
    for (const [index, [x, y]] of (await centers()).entries()) {
      const [left, top] = beforePreview[index]
      assert.ok(Math.hypot(x - left, y - top) <= 1, 'Preview moved home ' + (index + 1))
    }
  }
  await last.press('Enter')
  await button('Ask about this home').waitFor({ timeout: 450 })
  assert.equal(await frame.locator('.detail .home-number').innerText(), '43')
  assert.ok((await frame.locator('.detail .address').innerText()).startsWith(address))
  await page.waitForFunction(() => !!window.releaseAction)
  await checkPreview()
  await page.evaluate(() => window.releaseAction())
  await page.waitForFunction(() => window.context?.selected?.number === 43)
  await checkPreview()
  if (!(await context()).listingPhoto) await frame.locator('.property-photo').waitFor({ state: 'detached' })
  assert.equal(lookups, 0)
  await button('Street View').click()
  await frame.frameLocator('iframe').getByText('Panorama fixture').waitFor()
  assert.equal(lookups, 1)
  await button('Close').click()
  await frame.locator('iframe').waitFor({ state: 'detached' })
  await button('Street View').waitFor()
  assert.equal((await context()).selected.id, baseline.homeNumbers[43])
  await button('Save ' + address).click()
  await page.waitForFunction(() => window.context?.saved[0]?.number === 43)
  await button('Back to homes').click()
  await frame.locator('.summary .home-number').filter({ hasText: /^43$/ }).waitFor()
  assert.deepEqual(await frame.locator('.summary .home-number').allTextContents(), expected.slice(36))
  assert.ok((await frame.locator('.summary .address').last().innerText()).startsWith(address))
  assert.equal(await last.getAttribute('data-status'), 'saved')
  await frame.locator('.maplibregl-ctrl-zoom-in').click()
  await button('Search this area').waitFor()
  await frame.locator('.home-pin[data-visible]').first().waitFor()
  assert.ok(
    await frame.locator('.home-pin[data-visible]').evaluateAll((items) =>
      items.every((el) => {
        const price = getComputedStyle(el, '::after')
        return parseFloat(price.left) + parseFloat(price.paddingLeft) >= el.clientWidth
      }),
    ),
  )
  const priced = frame.locator('.home-pin[data-price]').filter({ hasText: /^9$/ })
  await priced.waitFor()
  assert.equal(await priced.getAttribute('data-price'), '$1.92M')
  // The median of all 43 matching Palo Alto sales is $1.702M.
  for (const [number, band, color] of [
    ['1', 'below', 'rgb(8, 115, 69)'],
    ['4', 'near', 'rgb(180, 75, 0)'],
    ['9', 'above', 'rgb(192, 43, 49)'],
  ]) {
    const pin = pins.filter({ hasText: new RegExp('^' + number + '$') })
    assert.equal(await pin.getAttribute('data-band'), band)
    assert.deepEqual(await pin.locator('span').evaluate(numberStyle), originalColors)
    assert.equal(await pin.evaluate((el) => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)')
    assert.equal(await pin.evaluate((el) => getComputedStyle(el, '::after').color), color)
  }
  assert.deepEqual(await pins.allTextContents(), expected)
  assert.deepEqual((await context()).criteria, criteria)
  await close()
}
async function individualPin(width) {
  const { page, frame, button, close } = await mount(width, 'home_dashboard', {
    criteria: { cities: ['Cupertino'], maxPrice: 450000 },
  })
  const pin = frame.locator('.home-pin').first()
  await pin.waitFor()
  const address = (await pin.getAttribute('title')).split(' · ')[0]
  assert.ok((await pin.evaluate((el) => el.offsetHeight)) < 44)
  await page.route('https://imagery.nationalmap.gov/**', (route) => route.abort())
  await page.evaluate(() => (window.delayAction = true))
  await pin.click()
  await button('Ask about this home').waitFor({ timeout: 450 })
  assert.ok((await frame.locator('.detail .address').textContent()).startsWith(address))
  await page.waitForFunction(() => !!window.releaseAction)
  await page.evaluate(() => window.releaseAction())
  await close()
}

async function unseenEdit() {
  const { page, frame, context, button, close } = await mount(1080, 'home_dashboard', { criteria })
  await button('Saved 0').click()
  await page.waitForFunction(() => window.context?.mode === 'saved')
  const changed = await search(await context(), { type: 'refine', criteria: { maxPrice: 1.5e6 } })
  await page.evaluate(() => (window.delayAction = true))
  await button('Explore').click()
  await button('Remove Up to $2,000,000').click()
  await page.waitForFunction(() => !!window.releaseAction)
  await page.evaluate(() => window.releaseAction())
  await frame.locator('.scout-progress').waitFor({ state: 'detached' })
  const actual = await search(changed, { type: 'sync' })
  assert.equal(actual.criteria.maxPrice, 1.5e6)
  await close()
}
async function lifestyle(width) {
  const walkable = await search({}, { type: 'refine', criteria: { ...criteria, keywords: ['walkable'] } })
  const places = await mount(width, 'home_question', { searchId: walkable.searchId })
  await places.button('Playgrounds').waitFor()
  assert.equal(await places.button('Other').count(), 0)
  await places.button('Pools').click()
  await places.button('Parks').click()
  assert.equal(await places.button('Pools').getAttribute('aria-pressed'), 'true')
  await places.button('Apply').click()
  await places.page.waitForFunction(() => window.context?.criteria.proximity?.length === 2)
  assert.deepEqual((await places.context()).criteria.proximity.map(p => p.near), ['pool', 'park'])
  await places.close()

  const start = await search(
    {},
    {
      type: 'refine',
      criteria: { ...criteria, keywords: ['quiet neighborhood', 'walkable lifestyle'] },
    },
  )
  assert.equal(start.confirmed, 43)
  assert.deepEqual(start.criteria, criteria)
  const card = await mount(width, 'home_question', { searchId: start.searchId })
  await card.button('Away from highways').waitFor()
  assert.equal(await card.button('1–2 mi').count(), 0)
  await card.button('Groceries nearby').click()
  await card.button('Show 20 homes').waitFor()
  await card.button('Away from highways').click()
  await card.button('0–1 mi').click()
  await card.button('Show 11 homes').waitFor()
  await card.button('1–2 mi').click()
  await card.button('Show 9 homes').waitFor()
  await card.button('2–5 mi').click()
  await card.frame.getByText(/No matches/).waitFor()
  assert.equal(await card.button('Don’t care').count(), 0)
  await card.button('Away from highways').click()
  await card.button('Show 20 homes').waitFor()
  await card.button('Away from highways').click()
  await card.button('1–2 mi').click()
  await card.button('Show 9 homes').click()
  await card.page.waitForFunction(() => window.context?.confirmed === 9)
  const final = await card.context()
  assert.deepEqual(final.criteria, {
    ...criteria,
    roadRange: '1-2',
    proximity: [{ near: 'supermarket', maxMiles: 0.5 }],
  })
  assert.deepEqual(final.inferred, [])
  await card.button('Go back').click()
  await card.button('Away from highways').waitFor()
  const restored = await card.context()
  assert.equal(restored.confirmed, 43)
  assert.deepEqual(restored.criteria, criteria)
  await card.button('Other').click()
  await card.frame.getByRole('textbox', { name: 'Custom answer' }).fill('more space between homes')
  await card.button('Send to chat').click()
  await card.page.waitForFunction(() => window.chatMessage?.includes('more space between homes'))
  assert.deepEqual((await card.context()).criteria, criteria)
  await card.close()
}

async function questions(width) {
  const initial = await search()
  const { searchId } = initial
  assert.equal(initial.confirmed, 43)
  const dashboard = await mount(width, 'home_dashboard', { searchId })
  await dashboard.frame.getByText(/43 matching sales/).waitFor()
  await dashboard.button('Edit filters').click()
  await dashboard.frame.getByRole('dialog').waitFor()
  const card = await mount(width, 'home_question', { searchId })
  await card.button('No').waitFor()
  assert.equal(await card.frame.locator('canvas, nav').count(), 0)
  await card.button('No').click()
  await card.page.waitForFunction(() => window.context?.confirmed === 19)
  assert.deepEqual((await card.context()).criteria, { ...criteria, excludeTypes: ['Condo'] })
  await dashboard.frame.getByRole('dialog').waitFor({ state: 'detached' })
  await dashboard.button('Remove No Condo').waitFor()
  const alternatives = ['Single family', 'Townhouse']
  if (width === 390) await card.frame.getByLabel('Home types').selectOption(alternatives)
  else {
    for (const name of alternatives) await card.frame.getByRole('checkbox', { name }).check()
  }
  const apply = card.button('Apply · 19 matches')
  await apply.waitFor()
  const before = await card.context()
  assert.equal((await search(before, { type: 'sync' })).revision, before.revision)
  await apply.click()
  await card.page.waitForFunction((revision) => window.context.revision > revision, before.revision)
  const after = await card.context()
  assert.equal(after.confirmed, 19)
  assert.deepEqual(after.criteria, { ...before.criteria, keywords: alternatives })
  await card.frame.getByText('Single family or Townhouse', { exact: true }).waitFor()
  await card.button('Go back').click()
  await card.page.waitForFunction((revision) => window.context.revision > revision, after.revision)
  const undone = await card.context()
  assert.deepEqual(undone.criteria, before.criteria)
  // A specific request in chat should open the home in the dashboard.
  const opened = await search(undone, { type: 'open', id: undone.top[0].id })
  await dashboard.button('Back to homes').click()
  await dashboard.page.waitForFunction((revision) => window.context.revision > revision, opened.revision)
  await dashboard.frame.locator('.summary').first().waitFor()
  assert.equal(await dashboard.frame.locator('.dash-top nav').count(), 0)
  await dashboard.button('Saved 0').waitFor()
  const latest = await dashboard.context()
  await dashboard.close()
  const inChat = await search(latest, { type: 'refine', criteria: { maxPrice: 1.5e6 } })
  await card.button('Open dashboard').click()
  await card.page.waitForFunction(() => window.chatMessage)
  assert.match(await card.page.evaluate(() => window.chatMessage), /open.*dashboard/i)
  assert.equal((await card.context()).revision, inChat.revision)
  await card.close()

  const fresh = await search()
  const dismiss = await mount(width, 'home_question', { searchId: fresh.searchId })
  await dismiss.button('Dismiss').click()
  await dismiss.page.waitForFunction((revision) => window.context?.revision > revision, fresh.revision)
  assert.deepEqual((await dismiss.context()).criteria, criteria)
  await dismiss.close()

  const custom = await mount(width, 'home_question', { searchId: (await search()).searchId })
  await custom.button('Other').click()
  await custom.frame.getByLabel('Custom answer').fill('Townhouse')
  await custom.frame.getByRole('button', { name: /^Apply/ }).click()
  await custom.page.waitForFunction(() => window.context?.confirmed === 10)
  await custom.close()
}

async function properties(width) {
  const panel = await mount(width, 'home_dashboard', { criteria })
  const { frame, button, context, page } = panel
  await frame.getByText(/43 matching sales/).waitFor()
  await frame.locator('.pagination').scrollIntoViewIfNeeded()
  await page.waitForFunction(() => window.context?.offset === 12)
  const { searchId, top } = await context()
  const [first, second] = top.filter((home) => home.price > 1.5e6)
  for (const home of [first, second]) {
    await frame.locator('.summary').filter({ hasText: home.address }).click()
    await page.waitForFunction((id) => window.context.selected?.id === id, home.id)
    assert.equal((await context()).activeTab, undefined)
    assert.equal((await context()).open.length, home === first ? 0 : 1)
    await frame.locator('canvas').waitFor()
    await search(await context(), { type: 'open', id: home.id })
    await page.waitForFunction((id) => window.context.activeTab === id, home.id)
    if (home === first) await button('Back to homes').click()
  }
  await frame.getByRole('tab', { name: first.address }).click()
  await page.waitForFunction((id) => window.context.activeTab === id, first.id)
  const active = await context()
  assert.equal(active.selected.id, first.id)
  assert.deepEqual(active.criteria, criteria)
  assert.deepEqual(active.saved, [])
  const cheaper = await search(active, { type: 'refine', criteria: { maxPrice: 1.5e6 } })
  assert.equal(cheaper.confirmed, 17)
  assert.equal(cheaper.temporary, undefined)
  assert.equal(cheaper.activeTab, first.id)
  await frame.getByText('Outside your current filters').waitFor()
  assert.equal(await button('Remove Up to $1,500,000').locator('..').getAttribute('data-changed'), 'true')
  await frame.getByText(cheaper.selected.conflicts[0], { exact: true }).first().waitFor()
  await page.waitForFunction(() => window.context.confirmed === 17)
  await panel.close()

  const reopened = await mount(width, 'home_dashboard', { searchId })
  await reopened.button('Back to matching homes').waitFor()
  await reopened.page.waitForFunction((id) => window.context?.activeTab === id, first.id)
  const restored = await reopened.context()
  assert.equal(restored.offset, 12)
  assert.deepEqual(
    restored.open.map((home) => home.id),
    [first.id, second.id],
  )
  await reopened.button('Save ' + first.address).click()
  await reopened.page.waitForFunction((id) => window.context.saved[0]?.id === id, first.id)
  await reopened.button('Back to matching homes').click()
  await reopened.frame.getByText('13–17 of 17').waitFor()
  await reopened.frame.getByRole('tab', { name: second.address }).click()
  await reopened.button('Save ' + second.address).click()
  await reopened.page.waitForFunction(() => window.context.saved.length === 2)
  await reopened.button('Saved 2').click()
  await reopened.button('Compare').click()
  for (const home of [second, first])
    await reopened.frame.locator('.summary .address').filter({ hasText: home.address }).click()
  await reopened.button('Remove ' + first.address + ' from comparison').click()
  assert(await reopened.button('Send comparison to chat').isDisabled())
  await reopened.frame.locator('.summary .address').filter({ hasText: first.address }).click()
  await reopened.frame.getByLabel('Comparison question').fill('Which has more space?')
  assert.equal(await reopened.page.evaluate(() => window.chatMessage), undefined)
  await reopened.button('Send comparison to chat').click()
  await reopened.page.waitForFunction(() => window.chatMessage)
  assert.match(await reopened.page.evaluate(() => window.chatMessage), /^Which has more space/)
  const sent = await reopened.context()
  assert.deepEqual(sent.compared.map(h => h.id), [second.id, first.id])
  assert.equal(sent.mode, 'saved')
  assert.equal(await reopened.frame.locator('table').count(), 0)
  await reopened.button('Unsave ' + second.address).click()
  await reopened.page.waitForFunction(() => window.context.saved?.length === 1)
  await reopened.button('Explore').click()
  await reopened.button('Close ' + first.address).click()
  await reopened.page.waitForFunction(() => window.context.open.length === 1)
  const closed = await reopened.context()
  assert.equal(closed.open[0].id, second.id)
  assert.equal(closed.saved[0].id, first.id)
  await reopened.close()
}

try {
  await unseenEdit()
  for (const width of [390, 1080]) {
    await introduction(width)
    console.log('Pass', width, 'chat-first search, custom budget, bedrooms, dashboard handoff and skip')
    await lifestyle(width)
    console.log('Pass', width, 'lifestyle previews, combined filters, undo and custom chat')
    await individualPin(width)
    await amenities(width)
    await markers(width)
    await photoSearch(width)
    console.log('Pass', width, 'stable map targets, exact property preview and unavailable imagery')
    await editFilters(width)
    console.log('Pass', width, 'edit room counts, individual distances and chat revert')
    await immediate(width)
    console.log('Pass', width, 'immediate navigation, pending answer and safe stale-card recovery')
    await questions(width)
    console.log('Pass', width, 'chat card, dashboard sync, multiple types, undo, dismiss and custom answer')
    await properties(width)
    console.log('Pass', width, 'two tabs, active home, budget change, reopen, compare and independent save')
  }
} finally {
  await browser.close()
}
