import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const host = (await build({ entryPoints: ['tests/bridge.mjs'], bundle: true, write: false })).outputFiles[0]
  .text
const browser = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const [width, colorScheme] of [
    [390, 'dark'],
    [900, 'light'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, colorScheme })
    page.setDefaultTimeout(6000)
    await page.goto((process.env.URL || 'http://127.0.0.1:8787') + '/health')
    await page.setContent(
      '<style>body{margin:0}iframe{border:none;width:100%;height:100vh}</style><iframe></iframe>',
    )
    await page.evaluate(() => (window.initial = { type: 'results' }))
    await page.addScriptTag({ content: host })
    const frame = page.frameLocator('iframe')
    const button = (name) => frame.getByRole('button', { name, exact: true })
    const profile = frame.getByRole('region', { name: 'Buyer profile' })
    const context = () => page.evaluate(() => window.context)
    await frame.locator('.summary').first().waitFor()
    await button('Bedrooms').click()
    await button('Other').click()
    await frame.getByLabel('Custom bedrooms').fill('2')
    await button('Apply').click()
    await page.waitForFunction(() => window.context.criteria.minBeds === 2)
    await page.evaluate(() => window.runSearch({ type: 'refine', criteria: { cities: ['Palo Alto'] } }))
    const base = await context()
    await page.evaluate(() =>
      window.runSearch({
        type: 'refine',
        preferences: { near: 'school', weights: { near: 5 } },
        inferred: ['Townhouse'],
      }),
    )
    await profile.getByText('High priority · Near school', { exact: true }).waitFor()
    assert.deepEqual((await context()).criteria, base.criteria)
    await button('What matters to you').click()
    await profile.getByText('Filters', { exact: true }).waitFor()
    await profile.getByText('Unconfirmed · Townhouse').waitFor()
    await button('Undo last change').click()
    await page.waitForFunction(() => !window.context.preferences.near)
    assert.deepEqual((await context()).criteria, base.criteria)
    await button('Remove 2+ beds').click()
    await page.waitForFunction(() => !window.context.criteria.minBeds)
    await button('Undo last change').click()
    await page.waitForFunction(() => window.context.criteria.minBeds === 2)
    assert.deepEqual((await context()).criteria, base.criteria)
    await button('What matters to you').click()
    await button('Edit 2+ beds').click()
    await button('High priority').click()
    await button('Apply').click()
    await page.waitForFunction(() => window.context.preferences.weights?.minBeds === 5)
    assert.equal((await context()).criteria.minBeds, undefined)
    await profile.getByText('High priority · 2+ beds', { exact: true }).waitFor()
    await button('Undo last change').click()
    await page.waitForFunction(() => window.context.criteria.minBeds === 2)
    await page.evaluate(() =>
      window.runSearch({ type: 'refine', criteria: { near: 'school', maxMiles: 0.5 } }),
    )
    await button('What matters to you').click()
    await button('Edit Near school').click()
    await button('High priority').click()
    await button('Apply').click()
    await page.waitForFunction(() => window.context.preferences.weights?.near === 5)
    assert.equal((await context()).preferences.maxMiles, 0.5)
    assert.deepEqual((await context()).criteria, base.criteria)
    await button('Undo last change').click()
    await page.waitForFunction(() => window.context.criteria.maxMiles === 0.5)
    assert.equal((await context()).criteria.near, 'school')
    await page.evaluate(() =>
      window.runSearch({ type: 'refine', criteria: { maxPrice: 1500000, minBeds: 4 } }),
    )
    const narrow = await context()
    assert.equal(narrow.confirmed, 2)
    assert.equal(narrow.priorityGains.minBeds, 59)
    assert.equal(await profile.getByText(/needed/i).count(), 0)
    for (const [level, weight] of [
      ['high', 5],
      ['low', 1],
    ]) {
      await button('Make 4+ beds ' + level + ' priority').click()
      await page.waitForFunction((w) => window.context.preferences.weights?.minBeds === w, weight)
      const expanded = await context()
      assert.equal(expanded.confirmed, narrow.confirmed + narrow.priorityGains.minBeds)
      assert.deepEqual(expanded.criteria, {
        cities: ['Palo Alto'],
        near: 'school',
        maxMiles: 0.5,
        maxPrice: 1500000,
      })
      await button('Undo last change').click()
      await page.waitForFunction(() => window.context.criteria.minBeds === 4)
      assert.equal((await context()).confirmed, 2)
    }
    assert.ok(await profile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log('Pass', width, colorScheme, 'profile starter, chat priority, unconfirmed, undo and removal')
    await page.close()
  }
} finally {
  await browser.close()
}
