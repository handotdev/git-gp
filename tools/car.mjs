import { browser, base } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
const b = await browser()
try {
  const out = process.argv[2] || '.work/showroom'
  await mkdir(out, { recursive: true })
  const errors = [],
    p = await b.newPage({ viewport: { width: 1360, height: 765 } })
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
  await p.evaluate(async () => {
    const gp = window.gp
    gp.freeze()
    await gp.assets
    document.querySelector('#ui').replaceChildren()
    document.querySelector('#hud').style.display = 'none'
    const { createCut } = await import('/src/shoot.ts')
    const { viewfinder } = await import('/src/cameras.ts')
    const { offset } = await import('/src/course.ts')
    const cut = await createCut('run')
    const w = gp.world
    cut.init(w, 1360, 765)
    window.shot = (time, mode) => {
      const { c, intro } = cut.get(time)
      w.stage(c, intro, 0, false, undefined, cut.hero.trace)
      const t = w.track
      const at = t.at(c.s)
      if (Array.isArray(mode)) {
        const [x, y, z, h, a, f] = mode
        const m = w.camera
        m.position.copy(offset(at, c.u + z, y, x))
        const k = offset(at, c.u, h, a)
        m.near = 0.048
        m.lookAt(k.x, k.y, k.z)
        m.fov = f
        m.updateProjectionMatrix()
        w.city.update(1, c.s, w.high, true)
        w.visible(0, w.high, true)
      } else viewfinder(w, c, mode, false)
      w.expose(c, undefined, 0)
    }
  })
  for (const [id, time, mode] of [
    [0, 6.98, 'Chase'],
    [1, 42, 'Onboard'],
    [2, 22, 'Onboard'],
    [3, 41.15, [5, 1.7, -2, 0.52, 0.22, 28]],
    [4, 6.98, [2.32, 2.15, 0.61, 0.47, 0.97, 39]],
    [5, 6.98, [-4.9, 1.63, -1.62, 0.71, -1, 34]],
    [6, 41.15, [-4.9, 1.63, -1.62, 0.71, -1, 34]],
    [7, 41.15, [-1.88, 2.34, -4.81, 0.68, 0.53, 39]],
    [8, 41.15, [-2.43, 0.58, -1.84, 0.43, -1.26, 53]],
  ]) {
    await p.evaluate(([time, mode]) => window.shot(time, mode), [time, mode])
    await p.screenshot({ path: out + '/' + id + '.jpg', quality: 97 })
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
