import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const [width, colorScheme] of [
    [780, 'light'],
    [390, 'dark'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme })
    page.setDefaultTimeout(6500)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const criteria = { cities: ['Palo Alto'], near: 'school', minBeds: 2, maxMiles: 0.5 }
    async function start() {
      await page.route(
        '**/action',
        (route) => route.continue({ postData: JSON.stringify({ type: 'refine', criteria }) }),
        { times: 1 },
      )
      await page.goto(process.env.URL || 'http://127.0.0.1:8787')
      await page.getByText(/Middle 50%/).waitFor()
    }
    async function response(name) {
      const pending = page.waitForResponse((r) => r.url().endsWith('/action'))
      await button(name).click()
      return (await (await pending).json()).result
    }
    await start()
    const type = await response('Single family')
    assert.deepEqual(type.criteria.keywords, ['Single family'])
    const level = await response('Elementary')
    assert.equal(level.criteria.near, 'elementary school')
    assert.equal(level.criteria.maxMiles, 0.5)
    assert.ok(level.confirmed > 0 && level.confirmed <= type.confirmed)
    await start()
    const skipped = await response('Dismiss home type')
    assert.deepEqual(skipped.criteria, criteria)
    await button('Other').click()
    await page.getByLabel('School name').fill('El Carmelo Elementary')
    const result = await response('Apply')
    assert.equal(result.criteria.near, 'El Carmelo Elementary')
    assert.ok(result.confirmed > 0)
    await button('Remove Near El Carmelo Elementary').waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await start()
    await response('Dismiss home type')
    const both = await response('Dismiss school level')
    assert.deepEqual(both.criteria, criteria)
    await button('Dismiss school level').waitFor({ state: 'detached' })
    console.log('Pass', width, colorScheme, 'presets, custom school, skip, radius and range')
    await page.close()
  }
} finally {
  await browser.close()
}
