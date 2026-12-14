// Opening a saved result can paint the time before the mesh is ready.
// Hold the GLB response while using the real action buttons.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { browser, base } from './browser.mjs'

const b = await browser()
const out = process.env.OUT || '.work/loading'
await mkdir(out, { recursive: true })
const saved = (await readFile('public/sundaze-race.gp', 'utf8')).trim()
try {
  for (const action of ['poster', 'watch', 'start']) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } })
    p.setDefaultTimeout(12000)
    const pending = Promise.withResolvers()
    const arrived = Promise.withResolvers()
    const errors = [],
      files = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('download', (f) => files.push(f))
    await p.route('**/mare.glb', async (r) => {
      arrived.resolve()
      await pending.promise
      await r.continue()
    })
    await p.goto(base + (action === 'start' ? '/?example=1' : '/#finish=b0.' + saved), {
      waitUntil: 'domcontentloaded',
    })
    if (action === 'watch') await p.click('.finish .toggle')
    const trigger = '[data-do=' + (action === 'poster' ? 'share' : action) + ']'
    await p.waitForSelector(trigger)
    await arrived.promise
    const complete = p.waitForResponse((r) => r.url().endsWith('/mare.glb'))
    await p.click(trigger)
    if (action === 'start') await p.click('header [data-do=home]')
    await p.waitForTimeout(550)
    const early = files.length
    const jumped = await p.locator('.race-tools').count()
    pending.resolve()
    assert((await complete).ok())
    if (action === 'poster') {
      const ready = p.waitForEvent('download')
      assert(await p.locator('.share-print').isVisible())
      await p.click('[data-share=save]')
      const file = await ready
      await file.saveAs(out + '/poster.png')
      assert.equal(early, 0, 'Poster download started without the car')
      assert.equal(file.suggestedFilename(), 'git-gp-city-sprint.png')
      assert.equal(files.length, 1)
    } else if (action === 'watch') {
      await p.waitForSelector('.race-tools')
    } else {
      await p.waitForTimeout(600)
      assert(await p.locator('#solo').isVisible(), 'A pending start reopened a closed challenge')
    }
    assert.equal(jumped, 0, 'Playback started without the car')
    assert.deepEqual(errors, [])
    console.log('Delayed car', action, 'OK')
    await p.close()
  }
} finally {
  await b.close()
}
