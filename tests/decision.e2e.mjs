import assert from 'node:assert/strict'
import { chromium } from 'playwright'
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  for (const [width, colorScheme] of [
    [390, 'dark'],
    [900, 'light'],
  ]) {
    const page = await browser.newPage({ viewport: { width, height: 810 }, colorScheme })
    page.setDefaultTimeout(7000)
    const button = (name) => page.getByRole('button', { name, exact: true })
    await page.route(
      '**/action',
      (route) =>
        route.continue({
          postData: JSON.stringify({
            type: 'refine',
            criteria: { maxPrice: 2e6, minBeds: 3, near: 'tennis', maxMiles: 0.5 },
          }),
        }),
      { times: 1 },
    )
    await page.goto(process.env.URL || 'http://127.0.0.1:8787')
    await page.getByRole('heading', { name: 'Median sale price by city' }).waitFor()
    const card = await page.locator('.city-sale').first().innerText()
    assert.match(card, /Avg\. per sq ft: \$[\d,]+/)
    assert.doesNotMatch(card, /\d+ sales?\b/)
    const total = await page.getByRole('heading', { name: /home sales$/ }).innerText()
    const city = await page.locator('.city-sale b').first().innerText()
    await page.locator('.city-sale').first().click()
    await button('Remove ' + city).click()
    await page.getByRole('heading', { name: total, exact: true }).waitFor()
    const option = page.locator('.change-options button').first()
    const gain = parseInt((await option.locator('b').innerText()).replaceAll(',', ''))
    const count = (parseInt(total.replaceAll(',', '')) + gain).toLocaleString('en-US')
    await option.click()
    await page.getByRole('heading', { name: count + ' home sales', exact: true }).waitFor()
    await button('Undo').click()
    await page.getByRole('heading', { name: total, exact: true }).waitFor()
    const rows = page.locator('.summary')
    for (const length of [12, 24, 36]) {
      await rows.nth(length - 1).waitFor()
      assert.equal(await rows.count(), length)
      await page.locator('.pagination').scrollIntoViewIfNeeded()
    }
    await button('Load more').click()
    await rows.nth(47).waitFor()
    await rows.first().click()
    await button('What to verify').click()
    assert.match(await page.locator('.checks').innerText(), /access/)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    console.log('Pass', width, colorScheme, 'city exploration, exact gain, checklist')
    await page.close()
  }
} finally {
  await browser.close()
}
