import { browser, base } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
// perf.mjs friend [solo clean ordinary difficult asymmetric skipped] runs
// a real clock with independently delayed game sockets on the same road.
if (process.argv[2] === 'friend') {
  process.argv.splice(2, 1)
  await import('./road-test.mjs')
  process.exit(process.exitCode ?? 0)
}
const b = await browser(),
  results = []
const seconds = Number(process.env.DURATION || 10)
try {
  const cases = [
    ['laptop', 1440, 900, 1, 0],
    ['portrait', 390, 844, 3, 0],
    ['water', 1600, 900, 1, 2],
    ['retina', 1512, 982, 2, 1],
    ['night', 1440, 900, 1, 0],
    ['night-retina', 1512, 982, 2, 0],
    ['mirror', 1440, 900, 1, 0],
    ['mirror-touch', 390, 844, 3, 0],
  ]
  for (const [id, width, height, deviceScaleFactor, demo] of cases) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue
    const touch = id === 'portrait' || id === 'mirror-touch'
    const mirror = id.startsWith('mirror')
    const p = await b.newPage({
      viewport: { width, height },
      deviceScaleFactor,
      hasTouch: touch,
      isMobile: touch,
    })
    const errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message)
    })
    p.on('console', (m) => {
      if (m.type() === 'error') console.log(m.text().slice(0, 512))
    })
    const start = Date.now()
    await p.goto(base + (id.startsWith('night') ? '?night=1' : mirror ? '?example=1' : ''))
    await p.waitForFunction(() => !!window.gp)
    const ready = await p.evaluate(async () => {
      await window.gp.assets
      const gl = window.gp.world.renderer.getContext()
      return {
        gpu: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        ready: Math.round(performance.now()),
      }
    })
    if (demo) await p.evaluate((i) => gp.selectDemo(i), demo)
    await p.click(mirror ? '[data-do=start]' : '[data-do=example]')
    await p.keyboard.down('w')
    if (mirror) await p.keyboard.down('b')
    const data = await p.evaluate(async (seconds) => {
      const game = window.gp,
        r = game.world.renderer
      r.info.autoReset = false
      r.info.reset()
      const stats = []
      let mirrorFrames = 0
      const frames = await new Promise((ok) => {
        let first = 0,
          last = 0,
          k = 0
        const f = (t) => {
          if (!first) first = t
          const elapsed = t - first
          if (last && t - last > 0) {
            if (game.world.rearView) mirrorFrames++
            const info = r.info.render,
              c = r.domElement
            stats.push({
              t: Math.round(elapsed),
              ms: t - last,
              section: game.intro <= 1.48 ? 0 : game.intro < 5.8 ? 1 : game.intro < 7.5 ? 2 : 3,
              scale: game.scale,
              tri: info.triangles,
              calls: info.calls,
              w: c.width,
              h: c.height,
              s: game.car.s,
            })
          }
          r.info.reset()
          last = t
          k++
          if (game.car.ticks >= 120 * seconds || game.car.finish || elapsed > (seconds + 12) * 1000)
            ok(stats)
          else requestAnimationFrame(f)
        }
        requestAnimationFrame(f)
      })
      const sections = ['grid', 'reveal', 'lights', 'race'].map((name, i) => {
        const samples = frames.filter((v) => v.section === i),
          n = samples.length
        const values = (k) => samples.map((v) => v[k]).sort((a, b) => a - b)
        const at = (k, q) => +values(k)[Math.min(n - 1, Math.floor(n * q))]?.toFixed(3)
        if (!n) return { name, n }
        return {
          name,
          n,
          avgFPS: +((n * 1000) / values('ms').reduce((a, b) => a + b)).toFixed(1),
          p50: at('ms', 0.5),
          p95: at('ms', 0.95),
          p99: at('ms', 0.99),
          worst: at('ms', 1),
          calls: at('calls', 0.5),
          triangles: at('tri', 0.5),
          pixels: samples.at(-1).w + 'x' + samples.at(-1).h,
          slowFrames: samples.filter((v) => v.ms > 34).length,
        }
      })
      return { sections, frames, ms: game.car.finish, hits: game.car.hits, scale: game.scale, mirrorFrames }
    }, seconds)
    console.log(id, ready, Date.now() - start + ' ms', data.ms, data.hits)
    console.table(data.sections)
    if (mirror) assert(data.mirrorFrames > data.sections[3].n * 0.95)
    else assert.equal(data.mirrorFrames, 0)
    results.push({ id, width, height, deviceScaleFactor, seconds, ...ready, ...data })
    await mkdir('.work/perf', { recursive: true })
    await p.screenshot({ path: '.work/perf/' + id + '.jpg', quality: 93 })
    await p.close()
    assert.deepEqual(errors, [])
    await writeFile(process.env.OUTPUT || '.work/perf/run.json', JSON.stringify(results))
  }
} finally {
  await b.close()
}
