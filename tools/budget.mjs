import { browser, base } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
const b = await browser()
await mkdir('.work/perf', { recursive: true })
try {
  const page = await b.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  await page.goto(base)
  await page.waitForFunction(() => !!window.gp)
  const sections = await page.evaluate(async () => {
    const { gp } = window
    gp.freeze()
    await gp.assets
    const w = gp.world,
      summary = []
    const batches = [w.city.scene, w.road, w.coast.group, w.cars.vehicle, w.cars.ghost, w.fx.group]
    const labels = ['towers', 'track', 'coast', 'driver', 'ghost', 'particles']
    const entries = []
    for (const [i, group] of batches.entries()) {
      function track(o, name) {
        if (o.isMesh) {
          const item = {
            name: name.replace(/^towers\.1\.3\.\d+/, 'gardens'),
            main: 0,
            shadow: 0,
            mirror: 0,
          }
          entries.push(item)
          const count = () => {
            const g = o.geometry
            const n = g.index?.count || g.attributes.position.count
            return (Math.max(0, Math.min(n - g.drawRange.start, g.drawRange.count)) * (o.count ?? 1)) / 3
          }
          const render = o.onBeforeRender.bind(o)
          o.onBeforeRender = (r, s, c, ...params) => {
            if (c === w.camera) item.main += count()
            else item.mirror += count()
            return render(r, s, c, ...params)
          }
          const depth = o.onBeforeShadow.bind(o)
          o.onBeforeShadow = (...args) => {
            item.shadow += count()
            return depth(...args)
          }
        }
        o.children.forEach((child, k) => track(child, name + '.' + (child.name || k)))
      }
      track(group, labels[i])
    }
    for (const high of [false, true]) {
      w.high = high
      for (const t of [1.2, 3.7, 7, 24, 41, 62]) {
        for (const q of entries) q.main = q.shadow = q.mirror = 0
        gp.scene(t)
        const frame = {}
        for (const q of entries) {
          if (q.main + q.shadow + q.mirror === 0) continue
          const k = q.name
          const row = (frame[k] ??= { name: k, main: 0, shadow: 0, mirror: 0 })
          row.shadow += q.shadow
          row.main += q.main
          row.mirror += q.mirror
        }
        const list = Object.values(frame)
          .map((q) => ({ ...q, sum: Math.round(q.main + q.mirror + q.shadow) }))
          .sort((a, b) => b.sum - a.sum)
        summary.push({ high, t, list, total: list.reduce((n, q) => n + q.sum, 0) })
      }
    }
    return summary
  })
  await writeFile(process.env.OUT || '.work/perf/budget.json', JSON.stringify(sections))
  for (const { high, t, total, list } of sections) {
    console.log(high ? 'HIGH' : 'LOW', t, total)
    if (t === 24 || (t === 3.7 && !high)) console.table(list.slice(0, 14))
  }
} finally {
  await b.close()
}
