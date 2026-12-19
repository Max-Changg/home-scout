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
        preferences: { near: 'school' },
        inferred: ['Townhouse'],
      }),
    )
    await profile.getByText('Prefer · Near school', { exact: true }).waitFor()
    assert.deepEqual((await context()).criteria, base.criteria)
    await button('What matters to you').click()
    await profile.getByText('Filters', { exact: true }).waitFor()
    await profile.getByText('Unconfirmed · Townhouse').waitFor()
    assert.equal(await button('Undo last change').count(), 0)
    await button('Done').click()
    await page.evaluate(() => window.runSearch({ type: 'back' }))
    await page.waitForFunction(() => !window.context.preferences.near)
    assert.deepEqual((await context()).criteria, base.criteria)
    await button('Remove 2+ beds').click()
    await page.waitForFunction(() => !window.context.criteria.minBeds)
    await page.evaluate(() => window.runSearch({ type: 'back' }))
    await page.waitForFunction(() => window.context.criteria.minBeds === 2)
    assert.deepEqual((await context()).criteria, base.criteria)
    await button('What matters to you').click()
    await button('Edit 2+ beds').click()
    assert.equal(
      await frame.getByRole('button', { name: /high priority|low priority|require match/i }).count(),
      0,
    )
    await button('Done').click()
    await page.evaluate(() =>
      window.runSearch({
        type: 'refine',
        criteria: { maxPrice: 1500000, minBeds: 4, near: 'school', maxMiles: 0.5 },
      }),
    )
    const narrow = await context()
    assert.equal(narrow.confirmed, 2)
    const options = frame.locator('.more-matches')
    await options.getByText('+15 matches · 17 total').waitFor()
    assert.equal(await options.getByText(/^(high|low)$/i).count(), 0)
    for (const [title, patch, total] of [
      ['Bedrooms 4+ → 3+', { minBeds: 3 }, 17],
      ['Budget $1.5M → $1.85M', { maxPrice: 1850000 }, 3],
      ['Also include Mountain View', { cities: ['Palo Alto', 'Mountain View'] }, 3],
    ]) {
      await button('Make flexible · ' + title).click()
      await page.waitForFunction((n) => window.context.confirmed === n, total)
      const expanded = await context()
      assert.deepEqual(expanded.criteria, { ...narrow.criteria, ...patch })
      assert.deepEqual(expanded.preferences, narrow.preferences)
      assert.equal(expanded.temporary, undefined)
      await page.evaluate(() => window.runSearch({ type: 'back' }))
      await page.waitForFunction(() => window.context.confirmed === 2)
      assert.deepEqual((await context()).criteria, narrow.criteria)
    }
    assert.ok(await profile.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    console.log(
      'Pass',
      width,
      colorScheme,
      'profile starter, custom edits, concrete budget, bedroom and city gains, chat revert',
    )
    await page.close()
  }
} finally {
  await browser.close()
}
