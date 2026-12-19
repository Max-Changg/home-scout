import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const [width, colorScheme] of [
    [390, 'light'],
    [390, 'dark'],
    [900, 'light'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 810 }, colorScheme })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const prompt = page.locator('.guidance')
    const noOverflow = async () =>
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.goto(process.env.URL || 'http://127.0.0.1:8787')
    await page.locator('.summary').first().waitFor()
    await noOverflow()
    await button('Other').click()
    await page.getByLabel('Custom budget').fill('1.85M')
    await button('Apply').click()
    await button('Remove Up to $1,850,000').waitFor()
    await prompt.getByRole('button', { name: '3+', exact: true }).click()
    await button('Remove 3+ beds').waitFor()
    await prompt.getByText('Which cities are you open to?').waitFor()
    await button('Skip').click()
    await prompt.getByText('What would you like to live near?').waitFor()
    assert.equal(await button('Other').count(), 0)
    const places = ['Schools', 'Groceries', 'Parks', 'Pools', 'Trails', 'Playgrounds', 'Tennis', 'Pickleball']
    for (const name of places) {
      const option = prompt.getByRole('button', { name, exact: true })
      await option.locator('svg').waitFor()
      await option.click()
      assert.equal(await option.getAttribute('aria-pressed'), 'true')
    }
    await noOverflow()
    for (const name of places) await prompt.getByRole('button', { name, exact: true }).click()
    await button('Tennis').click()
    await button('Groceries').click()
    await button('Apply').click()
    await prompt.getByText('How far do you want to live from the nearest highway?').waitFor()
    await button('Skip').click()
    await prompt.waitFor({ state: 'detached' })
    await noOverflow()
    await button('Edit filters').click()
    await page.getByLabel('Search field').selectOption('near')
    assert.equal(await button('Other').count(), 0)
    await page.getByLabel('Search field').selectOption('minBeds')
    await button('4+').click()
    await button('Apply').click()
    await page.getByText('4+ beds', { exact: true }).waitFor()
    // The filter chip updates before the server replaces the previous results.
    await page.getByText('Updating matches…', { exact: true }).waitFor({ state: 'hidden' })
    await prompt.waitFor({ state: 'detached' })
    await noOverflow()
    await page.locator('.summary').first().click()
    await button('Compare sales').click()
    await page.getByText('Comparable sales', { exact: true }).waitFor()
    await button('Area prices').click()
    await page.getByText('Median sale price by city', { exact: true }).waitFor()
    await noOverflow()
    await button('Find similar').click()
    await button('Remove Similar homes').waitFor()
    assert.deepEqual(errors, [])
    console.log(
      'Pass · ' +
        width +
        'px ' +
        colorScheme +
        ' · custom budget, skip, nearby places, filters, comps and similar',
    )
    await page.close()
  }
} finally {
  await browser.close()
}
