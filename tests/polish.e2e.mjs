import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 810 } })
  page.setDefaultTimeout(6000)
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(process.env.URL || 'http://127.0.0.1:8787')
  const pin = page.locator('.home-pin').first()
  await pin.waitFor()
  const pos = () =>
    pin.evaluate((el) => {
      // Returning restores the list scroll position, so measure the camera within the map.
      const map = el.closest('.map-shell').getBoundingClientRect()
      const marker = el.getBoundingClientRect()
      return [Math.round(marker.x - map.x), Math.round(marker.y - map.y)]
    })
  const before = await pos()
  const box = await page.locator('.maplibregl-canvas').boundingBox()
  await page.mouse.move(box.x + 90, box.y + 70)
  await page.mouse.down()
  await page.mouse.move(box.x + 130, box.y + 95, { steps: 10 })
  await page.waitForTimeout(250)
  await page.mouse.up()
  await button('Search this area').waitFor()
  await page.waitForTimeout(350)
  const pan = await pos()
  assert.notDeepEqual(pan, before)
  const first = page.locator('.summary').first()
  await first.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const listPosition = await page.evaluate(() => window.scrollY)
  await first.click()
  await button('Back to homes').click()
  await pin.waitFor()
  await page.waitForTimeout(350)
  assert.ok((await pos()).every((coord, i) => Math.abs(coord - pan[i]) <= 1))
  await button('Search this area').waitFor()
  assert.equal(await page.evaluate(() => window.scrollY), listPosition)
  await page.locator('.summary time').first().waitFor()
  await page.getByText('Viewed', { exact: true }).first().waitFor()
  await button('Edit filters').click()
  await page.getByLabel('Search field').selectOption('weights')
  await button('Lower price').click()
  await button('More space').click()
  await button('Other').click()
  await page.getByLabel('Custom sort preference').fill('Townhouse')
  await button('Apply').click()
  await button('Remove Townhouse').waitFor()
  await button('Edit filters').click()
  await page.getByLabel('Search field').selectOption('weights')
  assert.equal(await button('More space').getAttribute('aria-pressed'), 'true')
  await page.getByLabel('Search field').selectOption('cities')
  await button('Other').click()
  await page.getByLabel('Custom cities').fill('Seattle')
  await button('Apply').click()
  await page.getByText(/Outside coverage/).waitFor()
  await page
    .getByText(/Cupertino, Mountain View/)
    .first()
    .waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('Passed camera restore, sales context, sort edits and unsupported city')
} finally {
  await browser.close()
}
