import { chromium } from 'playwright'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})
try {
  const p = await browser.newPage({ viewport: { width: 1050, height: 800 } })
  p.setDefaultTimeout(8000)
  p.on('pageerror', (e) => console.error(e))
  await p.goto((process.env.URL || 'http://127.0.0.1:8787') + '/health')
  await p.setContent(
    '<style>body{margin:0} iframe{border:none;width:100%;height:100vh}</style><iframe></iframe>',
  )
  await p.addScriptTag({
    content: (await build({ entryPoints: ['tests/bridge.mjs'], bundle: true, write: false })).outputFiles[0]
      .text,
  })
  const frame = p.frameLocator('iframe')
  const second = frame.locator('.summary').nth(1)
  await second.waitFor()
  const id = await p.evaluate(() => window.context.top[1].id)
  await second.click()
  await p.waitForFunction((id) => window.context.selected?.id === id, id)
  await frame.locator('button[aria-label^="Save "]').first().click()
  await p.waitForFunction((id) => window.context.saved[0]?.id === id, id)
  const original = await p.evaluate(() => window.context.criteria)
  await p.evaluate(() => window.runSearch({ type: 'refine', criteria: { maxPrice: 1 } }))
  await frame.getByText('Up to $1', { exact: true }).waitFor()
  assert.equal(await p.evaluate(() => window.context.criteria.maxPrice), 1)
  assert.equal(await p.evaluate(() => window.context.temporary), undefined)
  assert.equal(await frame.getByText('Go back').count(), 0)
  await p.evaluate(() => window.runSearch({ type: 'back' }))
  await p.waitForFunction(() => !window.context.criteria.maxPrice)
  assert.deepEqual(await p.evaluate(() => window.context.criteria), original)
  assert.equal(await p.evaluate(() => window.context.saved[0].id), id)
  await frame.getByRole('button', { name: 'Dashboard', exact: true }).click()
  await frame.getByRole('button', { name: 'Saved 1', exact: true }).waitFor()
  // Hold a deselection until a newer chat edit has reached the widget.
  await p.evaluate(() => {
    window.delayAction = true
  })
  await frame.getByText('Back to homes').click()
  await p.waitForFunction(() => window.releaseAction != null)
  await p.evaluate(() => window.runSearch({ type: 'refine', criteria: { minBeds: 4 } }))
  await frame.getByText('4+ beds', { exact: true }).waitFor()
  const newest = await p.evaluate(() => window.context.revision)
  await p.evaluate(() => window.releaseAction())

  await frame.getByRole('button', { name: 'Remove 4+ beds' }).click()
  await p.waitForFunction((revision) => window.context.revision > revision, newest)
  assert.equal(await p.evaluate(() => window.context.criteria.minBeds), undefined)
  assert.equal(await p.evaluate(() => !!window.regressed), false)
  console.log('MCP app passed: resource → second result → model context → save → refine → back → expand')
} finally {
  await browser.close()
}
