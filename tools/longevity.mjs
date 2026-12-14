import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
const b = await browser()
const errors = []
try {
  const p = await b.newPage({ viewport: { width: 1160, height: 700 } })
  p.setDefaultTimeout(12000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(base)
  await p.waitForFunction(() => window.gp)
  await p.evaluate(async () => {
    await gp.assets
    gp.freeze()
  })
  const session = await p.context().newCDPSession(p)
  const readings = []
  for (let i = 0; i < 36; i++) {
    await p.evaluate(() => {
      const action = (a) => document.querySelector('[data-do="' + a + '"]').click()
      if (gp.view !== 'home') gp.scene(-1)
      action('cycle')
      gp.scene(3.84)
      gp.scene(16)
      gp.scene(42)
    })
    if (i % 3 === 2) {
      await session.send('HeapProfiler.collectGarbage')
      const report = await p.evaluate(() => {
        const { memory, programs } = gp.world.renderer.info
        return { ...memory, programs: programs.length }
      })
      const heap = await session.send('Runtime.getHeapUsage')
      readings.push({
        loads: i + 1,
        ...report,
        heap: Math.round(heap.usedSize / 100000) / 10,
        buffers: Math.round(heap.backingStorageSize / 100000) / 10,
      })
    }
  }
  console.table(readings)
  for (const k of ['geometries', 'textures', 'programs'])
    assert(readings.at(-1)[k] <= readings[1][k] + 1, 'Unbounded ' + k)
  for (const k of ['heap', 'buffers']) assert(readings.at(-1)[k] <= readings[1][k] + 5, 'Unbounded ' + k)
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
