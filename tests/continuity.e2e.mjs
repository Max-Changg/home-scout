import { chromium } from 'playwright'
import { build } from 'esbuild'
import assert from 'node:assert/strict'
const b = await chromium.launch({
  executablePath: process.env.BRAVE || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  args: ['--enable-unsafe-swiftshader'],
})
const host = (await build({ entryPoints: ['tests/bridge.mjs'], bundle: true, write: false })).outputFiles[0]
  .text
const base = { minBeds: 3, maxPrice: 2000000, near: 'tennis', maxMiles: 0.5 }
async function tab(initial) {
  const p = await b.newPage()
  p.setDefaultTimeout(5000)
  await p.goto((process.env.URL || 'http://127.0.0.1:8787') + '/health')
  await p.setContent('<style>body{margin:0}iframe{width:100%;height:100vh;border:0}</style><iframe></iframe>')
  await p.evaluate((a) => (window.initial = a), initial)
  await p.addScriptTag({ content: host })
  const f = p.frameLocator('iframe')
  await f.locator('.summary').first().waitFor()
  return { p, f, ctx: () => p.evaluate(() => window.context) }
}
try {
  const first = await tab({ type: 'refine', criteria: base })
  const { searchId, revision } = await first.ctx()
  const next = await tab({ searchId, revision, type: 'refine', criteria: { minBeds: 4 } })
  const latest = await tab({
    searchId,
    revision: (await next.ctx()).revision,
    type: 'refine',
    criteria: { maxPrice: 1950000 },
  })
  const id = (await first.ctx()).top[0].id
  await first.f.locator('button[aria-label^="Save "]').first().click()
  await first.p.waitForFunction((id) => window.context.saved[0]?.id === id, id)
  assert.deepEqual((await first.ctx()).criteria, (await latest.ctx()).criteria)
  await next.f.getByLabel('Remove 4+ beds').click()
  await next.p.waitForFunction(() => window.context.saved.length === 1)
  assert.equal((await next.ctx()).criteria.minBeds, 4)
  assert.equal((await next.ctx()).revision, (await first.ctx()).revision)
  await latest.f.locator('.summary').first().click()
  await latest.p.waitForFunction(() => window.context.selected)
  assert.equal((await latest.ctx()).saved[0].id, id)
  await latest.f.getByText('Back to homes').click()
  await latest.f.getByLabel('Edit filters').click()
  assert.equal(await latest.f.getByText('Search memory', { exact: true }).count(), 0)
  await latest.p.evaluate((historyRevision) => window.runSearch({ type: 'recall', historyRevision }), revision)
  await latest.p.waitForFunction(() => window.context.criteria.minBeds === 3)
  assert.equal((await latest.ctx()).saved[0].id, id)
  console.log('Pass · three connected widgets, safe stale save, resync, history and shortlist')
} finally {
  await b.close()
}
