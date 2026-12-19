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
    await page.locator('.city-summary summary').click()
    assert.ok((await page.locator('.city-sale').first().innerText()).includes('/ft²'))
    const total = await page.getByRole('heading', { name: /home sales$/ }).innerText()
    const city = await page.locator('.city-sale b').first().innerText()
    await page.locator('.city-sale').first().click()
    await button('Remove ' + city).click()
    await page.getByRole('heading', { name: total, exact: true }).waitFor()
    const option = page.locator('.alternatives button').first()
    const count = (await option.locator('b').innerText()).split(' ')[0]
    await option.click()
    await page.getByRole('heading', { name: count + ' home sales', exact: true }).waitFor()
    assert.equal(await button('Go back').count(), 0)
    await page.locator('.summary').first().click()
    await button('What to verify').click()
    assert.match(await page.locator('.checks').innerText(), /access/)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    console.log('Pass', width, colorScheme, 'city exploration, exact gain, checklist')
    await page.close()
  }
} finally {
  await browser.close()
}
