import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'

// Run against the built widget served by npm start with at least three homes.
const browser = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const width of [900, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 810 }, colorScheme: 'light' })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const noOverflow = async () =>
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        true,
        'widget should fit its viewport',
      )
    await page.goto(process.env.URL || 'http://127.0.0.1:8787')
    await page.getByText('Homes 1–48 of 11,838').waitFor()
    assert.equal(await page.locator('.home-pin').count(), 48)
    // Narrow to three real sales so we can exercise individual pins as well.
    await page.route(
      '**/action',
      (route) =>
        route.continue({
          postData: JSON.stringify({ type: 'refine', criteria: { cities: ['Cupertino'], maxPrice: 450000 } }),
        }),
      { times: 1 },
    )
    await page.reload()
    const pins = page.locator('.home-pin')
    await pins.nth(1).waitFor()
    await page.locator('.maplibregl-canvas').waitFor()
    await noOverflow()
    const [first, second] = await pins.evaluateAll((items) =>
      items.slice(0, 2).map((el) => el.title.split(' · ')[0]),
    )
    assert.notEqual(first, second, 'expected distinct first and second homes')
    await pins.nth(1).click()
    await page.locator('.detail .address').getByText(second, { exact: false }).waitFor()
    await button('Save ' + second).click()
    await button('Unsave ' + second).waitFor()
    await button('Back to homes').click()
    await button('Save ' + first).click()
    await button('Saved 2').waitFor()
    await button('Compare').click()
    for (const address of [second, first])
      await page.locator('.summary .address').filter({ hasText: address }).click()
    assert.equal(await page.locator('.draft-homes button').count(), 2)
    await page.locator('.scout-progress').waitFor({ state: 'detached' })
    assert(await button('Send comparison to chat').isEnabled())
    await button('Cancel').click()
    await noOverflow()
    await button('Results').click()
    await button('Dashboard').click()
    await button('Exit fullscreen').waitFor()
    await noOverflow()
    await button('Exit fullscreen').click()
    await page
      .locator('.row')
      .filter({ has: page.locator('button[aria-pressed=false]') })
      .first()
      .locator('.summary')
      .click()
    await page.getByRole('link', { name: 'Property source' }).waitFor()
    assert.equal(await button('Hide home').count(), 0)
    assert.equal(await page.getByLabel('Reason for hiding').count(), 0)
    await button('Back to homes').click()
    await button('Saved 2').click()
    await page.getByRole('heading', { name: 'Saved homes' }).waitFor()
    assert.equal(await page.locator('.summary').count(), 2)
    await page.route(
      '**/action',
      (route) => route.fulfill({ status: 400, json: { error: 'This search expired.' } }),
      { times: 1 },
    )
    await button('Results').click()
    await button('Restart with filters and available saves').click()
    await button('Results').waitFor({ state: 'detached' })
    await button('Saved 2').waitFor()
    await page.getByRole('heading', { name: '3 home sales' }).waitFor()
    assert.deepEqual(errors, [])
    await page.close()
    console.log(
      'Pass · ' + width + 'px · map selection, saves, comparison, fullscreen, property details and restart',
    )
  }
} finally {
  await browser.close()
}
