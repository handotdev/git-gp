// Exercise the second camera with an actual verified ghost and inspect
// the live rear view at regular intervals throughout a lap.
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { browser, base } from './browser.mjs'
import { drivers } from './two-drivers.mjs'
import { mirrorBox } from '../src/mirror.ts'
import { HZ } from '../src/drive.ts'
const out = process.env.OUT || '.work/mirror'
await mkdir(out, { recursive: true })
const b = await browser()
// Exercise both real camera passes while the other seat is braking, even
// with the saved solo ghost switch off. The live rig must actually draw.
async function mirrorRace(night) {
  const { a, c, both, join, launch, screenshot, close } = await drivers(b, {
    phone: night,
    night,
    init: (p) =>
      p.addInitScript((dark) => {
        if (dark) localStorage.setItem('gp.night', '1')
      }, night),
  })
  await join()
  await launch()
  await both((p) =>
    p.evaluate(() => {
      const w = gp.world,
        rig = w.cars.solid,
        body = rig.children.find((p) => p.name === 'Coach')
      const view = (window.mirrorChecks = {
        front: 0,
        rear: 0,
        transparent: 0,
        motion: 0,
        braking: false,
        day: !w.night,
        shadow: body.castShadow,
        wrongLayer: false,
      })
      const prev = body.onBeforeRender
      body.onBeforeRender = function (r, scene, camera, geo, mat, ...rest) {
        if (scene === w.scene) {
          view[camera === w.camera ? 'front' : 'rear']++
          if (mat.transparent || !mat.depthWrite || mat.opacity !== 1) view.transparent++
          if (!rig.visible || !rig.parent.visible || rig.parent.children[0].visible) view.wrongLayer = true
          view.motion = Math.max(
            view.motion,
            Math.abs(rig.children.find((w) => w.name === 'FrontR').rotation.z),
          )
          view.braking ||= gp.friend.sim.rival.accel < -9
        }
        prev.call(this, r, scene, camera, geo, mat, ...rest)
      }
    }),
  )
  await both((p) => p.waitForFunction(() => gp.car.v > 13))
  await c.keyboard.up('w')
  await c.keyboard.down('s')
  await a.waitForFunction(() => gp.friend.sim.rival.accel < -9)
  await screenshot(a, night ? 'night-brakes' : 'day-brakes')
  await c.keyboard.up('s')
  if (!night) await c.keyboard.down('w')
  await a.waitForFunction(() => gp.car.s - gp.friend.sim.rival.s > 7)
  await a.keyboard.down('b')
  await c.keyboard.press('v')
  await a.waitForFunction(() => gp.world.rearView && mirrorChecks.rear > 8)
  await c.waitForFunction(() => gp.world.camera.near < 0.08)
  await both((p, i) => screenshot(p, (night ? 'night' : 'day') + (i ? '-cockpit' : '-mirror')))
  await a.keyboard.up('b')
  await c.keyboard.press('v')
  await a.keyboard.up('w')
  await a.keyboard.down('s')
  await c.waitForFunction(() => gp.car.s - gp.friend.sim.rival.s > 6)
  await a.keyboard.up('s')
  await a.keyboard.down('w')
  await c.keyboard.down('b')
  await a.keyboard.press('v')
  await c.waitForFunction(() => gp.world.rearView && mirrorChecks.rear > 8)
  await both((p, i) =>
    screenshot(p, (night ? 'night' : 'day') + (i ? '-reverse-mirror' : '-reverse-cockpit')),
  )
  await c.keyboard.up('b')
  const results = await both((p) =>
    p.evaluate(() => ({
      ...mirrorChecks,
      restored:
        gp.world.cars.vehicle.visible && gp.world.cars.solid.visible && gp.world.lens.linear.value === 0,
      preference: localStorage.getItem('gp.ghost'),
    })),
  )
  console.log('Real-clock chase, onboard and rear passes', results)
  for (const r of results) {
    assert.equal(r.preference, '0')
    assert(r.rear > 8 && r.front > 30 && !r.transparent && !r.wrongLayer)
    assert(r.restored && r.motion > 12 && r.braking && r.shadow)
    assert.equal(r.day, !night)
  }
  await close()
}

try {
  if (process.argv[2] === 'friend') {
    await mirrorRace(false)
    await mirrorRace(true)
  } else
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
          return {
            passes,
            ghosts,
            restored,
            high,
            image: sheet.toDataURL('image/jpeg', 0.95).split(',')[1],
          }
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
