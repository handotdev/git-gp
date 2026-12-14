import { browser, base } from './browser.mjs'
import { feature } from '../src/feature.ts'
import { HZ } from '../src/drive.ts'
import { firefox, webkit } from 'playwright-core'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
const root = process.env.OUT || '.work/engines'
await mkdir(root, { recursive: true })
let failed = 0
const variants = [
  ['chrome', browser, { width: 1366, height: 768 }],
  ['webkit', () => webkit.launch({ headless: true }), { width: 1280, height: 800 }],
  ['webkit-mobile', () => webkit.launch({ headless: true }), { width: 393, height: 852 }],
  ['firefox', () => firefox.launch({ headless: true }), { width: 1536, height: 864 }],
]
for (const [engine, launch, viewport] of variants) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(engine)) continue
  let b
  try {
    b = await launch()
    const phone = engine.endsWith('mobile')
    const p = await b.newPage({
      viewport,
      ...(phone ? { hasTouch: true, deviceScaleFactor: 2, isMobile: true } : {}),
    })
    p.setDefaultTimeout(12000)
    const errors = []
    const shot = async (id) => p.screenshot({ path: root + '/' + engine + '-' + id + '.jpg', quality: 94 })
    const click = (action) =>
      p
        .locator('[data-do=' + action + ']:visible')
        .last()
        .click()
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(engine, e.message, e.stack?.slice(0, 670))
    })
    p.on('console', (m) => {
      if (m.type() === 'error') {
        console.log(engine, m.text().slice(0, 940))
        errors.push(m.text().slice(0, 400))
      }
    })
    await p.goto(base + '/?example=1' + (process.env.NIGHT ? '&night=1' : ''))
    await p.waitForFunction(() => window.gp?.view === 'ready')
    const initial = await p.evaluate(async () => {
      const g = window.gp
      await g.assets
      g.freeze()
      const gl = g.world.renderer.getContext()
      return {
        gpu: gl.getParameter(
          gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER,
        ),
        rival: g.cup.a[0].ms,
        active: g.track.cal.active,
      }
    })
    console.log(engine, initial)
    assert.equal(initial.rival, feature.rival)
    await shot('ready')
    await click('film')
    await p.waitForFunction(() => window.gp.view === 'watch')
    for (const [i, n] of [114, 335, 376, 2560, 2300, 3150].entries()) {
      await p.evaluate((n) => window.gp.advance(n), n)
      await shot(String(i))
    }
    const finish = await p.evaluate(
      (ticks) => {
        const g = window.gp
        if (!g.car.finish) g.advance(ticks - g.car.ticks + 2)
        return g.car.finish
      },
      Math.ceil((feature.winner * HZ) / 1000),
    )
    assert.equal(finish, feature.winner)
    await p.evaluate(() => window.gp.advance(410))
    assert.equal(await p.evaluate(() => window.gp.view), 'ready')
    await click('start')
    await p.waitForFunction(() => window.gp.view === 'race')
    await p.keyboard.down('b')
    await p.evaluate(() => gp.advance(gp.gridTicks + 12 * 120))
    await shot('mirror')
    await p.keyboard.up('b')
    const ms = await p.evaluate(() => {
      window.gp.advance(13350)
      return window.gp.car.finish
    })
    assert.equal(ms, 74843)
    await shot('finished')
    console.log(engine, 'verified demo and human-slot finish', finish, ms)
    await click('home')
    await p.evaluate(() => {
      window.gp.freeze()
      window.gp.scene(-1)
    })
    await shot('home')
    assert.deepEqual(errors, [])
  } catch (e) {
    console.error(engine, e.message)
    failed++
  } finally {
    await b?.close()
  }
}
process.exitCode = failed ? 1 : 0
