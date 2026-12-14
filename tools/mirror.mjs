// Exercise the second camera with an actual verified ghost and inspect
// the live rear view at regular intervals throughout a lap.
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { browser, base } from './browser.mjs'
import { mirrorBox } from '../src/mirror.ts'
import { HZ } from '../src/drive.ts'
const out = process.env.OUT || '.work/mirror'
await mkdir(out, { recursive: true })
const b = await browser()
try {
  for (const [width, height, night, low] of [
    [1440, 900, false, false],
    [390, 844, true, false],
    [568, 320, false, true],
  ]) {
    const errors = []
    const p = await b.newPage({
      viewport: { width, height },
      isMobile: width < 640,
      hasTouch: width < 640,
      deviceScaleFactor: width < 640 ? 2 : 1,
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 400))
    })
    await p.goto(base + '/?example=1' + (night ? '&night=1' : ''))
    await p.waitForFunction(() => window.gp?.view === 'ready')
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
    })
    if (low) {
      await p.click('[data-do=options]')
      await p.selectOption('#quality', 'Low')
      await p.click('[data-do=close]')
    }
    await p.click('[data-do=start]')
    await p.waitForFunction(() => gp.view === 'race')
    await p.keyboard.down('b')
    const box = mirrorBox(width, height)
    const result = await p.evaluate(
      ({ box, HZ }) => {
        const { renderer: r, fx, cars, lens } = gp.world
        const src = r.domElement
        const { x, y, w, h } = box
        const sheet = document.createElement('canvas')
        sheet.width = w * 3
        sheet.height = h * 8
        const ctx = sheet.getContext('2d')
        const original = r.render
        let passes = 0,
          ghosts = 0
        r.render = function (scene, camera) {
          if (scene === gp.world.scene && !cars.vehicle.visible && camera.aspect === w / h) {
            passes++
            if (cars.ghost.visible) {
              ghosts++
            }
          }
          original.call(this, scene, camera)
        }
        let restored = true
        gp.advance(gp.gridTicks)
        for (let i = 0; i < 24; i++) {
          gp.advance(3 * HZ)
          const sx = src.width / innerWidth,
            sy = src.height / innerHeight
          ctx.drawImage(src, x * sx, y * sy, w * sx, h * sy, (i % 3) * w, Math.floor(i / 3) * h, w, h)
          restored &&= r.autoClear && !r.getRenderTarget() && cars.vehicle.visible && !lens.linear.value
          if (fx.group.visible) restored &&= fx.pointHeight.value === src.height
        }
        const high = gp.world.high
        r.render = original
        return { passes, ghosts, restored, high, image: sheet.toDataURL('image/jpeg', 0.95).split(',')[1] }
      },
      { box, HZ },
    )
    await writeFile(out + '/' + width + '.jpg', Buffer.from(result.image, 'base64'))
    assert.equal(result.passes, 25)
    assert(result.restored)
    assert(result.ghosts > 5)
    if (low) assert.equal(result.high, false)
    await p.keyboard.up('b')
    const finish = await p.evaluate(() => {
      gp.advance(2000)
      return gp.car.finish
    })
    assert.equal(finish, 74843)
    console.log(
      width,
      'high',
      result.high,
      'mirror frames',
      result.passes,
      'trailing rival',
      result.ghosts,
      'verified',
      finish,
    )
    assert.deepEqual(errors, [])
    await p.close()
  }
} finally {
  await b.close()
}
