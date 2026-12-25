import { browser, base } from './browser.mjs'
import { mkdir, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
const b = await browser()
const out = process.env.OUT || '.work/camera'
await mkdir(out, { recursive: true })
try {
  for (const [width, height] of [
    [1366, 768],
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    const p = await b.newPage({
      viewport: { width, height },
      hasTouch: width <= 844,
      isMobile: width <= 844,
    })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(base)
    await p.waitForFunction(() => window.gp)
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
      document.getElementById('ui').replaceChildren()
      const { inspectView } = await import('/tools/sightlines.mjs')
      window.shot = inspectView(gp.world)
      for (const id of ['hud', 'ui', 'overlay'])
        document.getElementById(id)?.style.setProperty('display', 'none')
    })
    const rows = await p.evaluate(() => {
      const cases = []
      for (const speed of [0, 42, 78])
        for (const s of [85, 243, 2710]) {
          for (const delta of [-5.4, -5.8, -6.5, -7.5, -9, -11]) {
            for (const side of [0, 1.7, -1.7]) cases.push({ s, v: speed, delta, side })
          }
          for (const side of [-3.84, -2.34, 2.34, 3.84]) cases.push({ s, u: -side * 0.5, side, v: speed })
        }
      cases.push(
        { s: 0, u: -1.92, v: 0, side: 3.84, grid: true },
        { s: 0, u: 1.92, v: 0, side: -3.84, grid: true, seat: 1 },
      )
      return cases.map((c) => ({ case: c, ...window.shot(c) }))
    })
    const board = rows.filter((row) => row.case.grid)
    const worst = rows.reduce((a, c) => (c.hidden > a.hidden ? c : a))
    const largest = rows.reduce((a, c) => (c.other > a.other ? c : a))
    const obscured = rows.filter((row) => row.hidden > 5)
    const clipped = rows.filter(
      (row) => !row.case.delta && (row.extent[1][0] < -1.001 || row.extent[1][1] > 1.001),
    )
    console.log(width, {
      maxHidden: worst.hidden,
      worst: worst.case,
      blocked: obscured.length,
      largest: +((largest.other * 100) / largest.total).toFixed(2),
      clipped: clipped.length,
      grid: board.map((row) => row.extent[1]),
    })
    await writeFile(out + '/' + width + '.json', JSON.stringify(rows))
    for (const [file, c] of Object.entries({
      worst: worst.case,
      largest: largest.case,
      grid: board[0].case,
      brush: { s: 210, u: 1.2, side: -2.4, v: 55, seat: 1 },
      train: { s: 2710, delta: -5.45, v: 60, night: true },
      overtake: { s: 264, delta: 3, side: 2.6, u: -3, v: 45, seat: 1 },
      onboard: { s: 175, delta: 5.5, v: 63, camera: 'Onboard' },
    })) {
      await p.evaluate((v) => window.shot(v, true), c)
      await p.screenshot({ path: out + '/' + width + '-' + file + '.jpg', quality: 93 })
    }
    assert.deepEqual(errors, [])
    if (process.argv.includes('verify')) {
      assert(!obscured.length, 'Chase obstruction')
      assert(
        board.every((r) => r.other > 100 && r.extent[1][0] >= -1 && r.extent[1][1] <= 1),
        'starting car is clipped',
      )
    }
    await p.close()
  }
} finally {
  await b.close()
}
