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
    const cluster = page.locator('.scout-cluster').first()
    const original = await page.getByRole('heading').first().innerText()
    const count = await cluster.innerText()
    await cluster.click()
    await page.getByRole('heading', { name: count + ' home sales' }).waitFor()
    await button('Go back').click()
    await page.getByRole('heading', { name: original }).waitFor()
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
    // Dense areas collapse overlapping homes into dots. Exercise the second displayed price.
    const pins = page.locator('.home-pin:not(.crowded)')
    await pins.nth(1).waitFor()
    await page.locator('.maplibregl-canvas').waitFor()
    await noOverflow()
    const [first, second] = await pins.evaluateAll((items) => items.slice(0, 2).map((el) => el.title))
    assert.notEqual(first, second, 'expected distinct first and second homes')
    await pins.nth(1).click()
    await page.locator('.detail .address').getByText(second, { exact: false }).waitFor()
    await button('Save ' + second).click()
    await button('Unsave ' + second).waitFor()
    await button('Back to homes').click()
    await button('Save ' + first).click()
    await button('Saved 2').waitFor()
    await button('Compare').click()
    const columns = page.locator('thead th')
    await columns.nth(2).waitFor()
    assert.deepEqual((await columns.allTextContents()).slice(1), [second, first])
    assert.ok((await page.locator('tbody tr').count()) > 0)
    await noOverflow()
    await button('Results').click()
    await button('Expand map').click()
    await button('Exit fullscreen').waitFor()
    await noOverflow()
    await button('Exit fullscreen').click()
    await page
      .locator('.row')
      .filter({ has: page.locator('button[aria-pressed=false]') })
      .first()
      .locator('.summary')
      .click()
    await button('Hide home').click()
    await button('Undo hide').click()
    await button('Undo hide').waitFor({ state: 'detached' })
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
      'Pass · ' + width + 'px · map selection, saves, comparison, fullscreen, dismiss, undo and restart',
    )
  }
} finally {
  await browser.close()
}
