import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const [width, colorScheme] of [
    [390, 'light'],
    [900, 'dark'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 810 }, colorScheme })
    page.setDefaultTimeout(4500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    async function edit(field) {
      await button('Edit filters').click()
      await page.getByLabel('Search field').selectOption(field)
    }
    async function apply() {
      const response = page.waitForResponse((r) => r.url().endsWith('/action'))
      await button('Apply').click()
      const result = (await (await response).json()).result
      assert.ok(result)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      return result.criteria
    }
    await page.goto(process.env.URL || 'http://127.0.0.1:8787')
    await edit('budget')
    await page.getByLabel('Target', { exact: true }).fill('2M')
    await page.getByLabel('Maximum').fill('1M')
    await button('Apply').click()
    await page.getByRole('alert').waitFor()
    await page.getByLabel('Maximum').fill('2.3M')
    await page.getByLabel('Minimum beds above target').fill('4')
    assert.deepEqual((await apply()).budget, { target: 2000000, ceiling: 2300000, minBeds: 4 })
    await edit('budget')
    assert.equal(await page.getByLabel('Maximum').inputValue(), '2300000')
    await page.getByLabel('Maximum').fill('2.4M')
    assert.equal((await apply()).budget.ceiling, 2400000)
    await edit('excludeTypes')
    await button('Condo').click()
    assert.deepEqual((await apply()).excludeTypes, ['Condo'])
    await edit('anyProximity')
    await page.getByLabel('Place 1').fill('Basketball courts')
    await button('Apply').click()
    await page.getByText(/no location data for .*basketball courts/).waitFor()
    assert.equal(await page.getByRole('alert').count(), 0)
    await edit('anyProximity')
    await page.getByLabel('Place 1').fill('Tennis')
    await page.getByLabel('Radius 1').fill('0.5')
    await page.getByLabel('Place 2').fill('Groceries')
    await page.getByLabel('Radius 2').fill('1')
    assert.equal((await apply()).anyProximity.length, 2)
    await edit('relativeTo')
    await page.getByLabel('Reference home').selectOption({ index: 1 })
    await page.getByLabel('At least $ less').fill('10k')
    assert.equal((await apply()).relativeTo.minSavings, 10000)
    assert.deepEqual(errors, [])
    console.log('Advanced conditions passed', width, colorScheme)
    await page.close()
  }
} finally {
  await browser.close()
}
