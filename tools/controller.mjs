// Simulated standard gamepad. No physical controller required.
import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
const b = await browser()
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 760 } })
  p.setDefaultTimeout(8000)
  await p.addInitScript(() => {
    window.simulated = []
    Object.defineProperty(navigator, 'getGamepads', { value: () => window.simulated })
  })
  await p.goto(base)
  await p.waitForFunction(() => window.gp)
  await p.evaluate(async () => {
    await gp.assets
    gp.freeze()
  })
  const set = (x = 0, buttons = []) =>
    p.evaluate(
      async ([x, b]) => {
        window.simulated =
          x === null
            ? []
            : [
                {
                  connected: true,
                  mapping: 'standard',
                  axes: [x],
                  buttons: Array.from({ length: 16 }, (_, i) => ({
                    pressed: b.includes(i),
                    value: +b.includes(i),
                  })),
                },
              ]
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      },
      [x, buttons],
    )
  const step = (n = 0) =>
    p.evaluate((n) => {
      gp.advance(n, null)
      return { ...gp.car, paused: gp.paused }
    }, n)
  await p.click('[data-do=example]')
  await p.waitForFunction(() => gp.view === 'race')
  await set(0, [7])
  const drive = await step((await p.evaluate(() => gp.gridTicks)) + 450)
  assert(drive.v > 30)
  await set(0, [7, 4])
  assert.deepEqual(await step(), drive)
  assert(await p.evaluate(() => gp.world.rearView))
  await set(-0.67, [0, 7])
  const steer = await step(28)
  assert(!(await p.evaluate(() => gp.world.rearView)))
  assert(steer.turn < -0.25 && steer.slip < 0)
  await set(0, [6])
  const slower = await step(66)
  assert(slower.v < steer.v - 6)
  await set(0, [1])
  const recover = await step(12)
  assert.equal(recover.resets, 1)
  await set(0, [9])
  assert((await step(10)).paused)
  await set(0)
  await set(0, [9])
  assert(!(await step()).paused)
  await set(0, [2, 7])
  const fresh = await step(10)
  assert.equal(fresh.ticks, 0)
  assert(await p.evaluate(() => gp.gridTicks > 420))
  assert.equal(fresh.resets, 0)
  await set(0, [7])
  await step(1000)
  await set(null)
  assert((await step(10)).paused)
  console.log(
    'Standard gamepad simulation passed. Analog steering, gas, mirror, braking, drift, recover, restart, pause, disconnect.',
  )
} finally {
  await b.close()
}
