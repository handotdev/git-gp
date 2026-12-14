import { browser, base } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
const b = await browser()
const times = process.argv.slice(2).map(Number)
if (!times.length)
  times.push(
    0,
    0.68,
    1.34,
    1.97,
    2.46,
    2.94,
    3.36,
    3.72,
    4.14,
    4.55,
    4.97,
    5.2,
    5.98,
    6.49,
    7.1,
    7.22,
    7.88,
    8.62,
    9.06,
    9.49,
    10,
    10.51,
    10.83,
    11.14,
    11.62,
    12.04,
    12.55,
    12.82,
    13.42,
    13.58,
    14.05,
    14.39,
    14.92,
    15.23,
    15.33,
    15.55,
    15.97,
    16.34,
    16.91,
    17.21,
    17.51,
    17.62,
    17.78,
    17.98,
  )
try {
  for (const [kind, width, height] of [
    ['wide', 1280, 720],
    ['tall', 432, 768],
  ]) {
    if (process.env.ASPECT && process.env.ASPECT !== kind) continue
    const out = (process.env.OUT || '.work/cut') + '-' + kind
    await mkdir(out, { recursive: true })
    const errors = [],
      p = await b.newPage({ viewport: { width, height } })
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    p.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text())
        console.log(m.text().slice(0, 320))
      }
    })
    await p.goto(base)
    await p.waitForFunction(() => !!window.gp)
    await p.evaluate(
      async ({ width, height }) => {
        const gp = window.gp
        gp.freeze()
        await gp.assets
        document.querySelector('#ui').replaceChildren()
        const { createCut } = await import('/src/shoot.ts')
        const cut = await createCut('cut')
        window.frame = cut.init(gp.world, width, height)
      },
      { width, height },
    )
    for (const t of times) {
      await p.evaluate((t) => {
        window.frame(t)
      }, t)
      await p.screenshot({ path: out + '/' + t + '.jpg', quality: 95 })
    }
    assert.deepEqual(errors, [])
    console.log(kind, times.length, 'samples')
    await p.close()
  }
} finally {
  await b.close()
}
