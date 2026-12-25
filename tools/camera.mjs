import { browser, base } from './browser.mjs'
import { course } from '../src/course.ts'
import { demo } from '../src/calendar.ts'
import { grid, stepPair } from '../src/contact.ts'
import { keys } from '../src/replay.ts'
import { result, signature } from '../src/race.ts'
import { mkdir, writeFile, readFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
// Optionally sample both actual trajectories from the private demo tape
// at 15 Hz. No drive inputs leave Node. Keep this to local dev builds.
const history = []
async function passes(path) {
  assert(['127.0.0.1', 'localhost'].includes(new URL(base).hostname))
  const tape = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(tape.track, null)
  const track = course(demo())
  assert.equal(tape.tag, signature(track))
  const m = grid(tape.r),
    cases = []
  for (const packed of tape.inputs) {
    stepPair(m, track, [keys(packed & 255), keys(packed >> 8)])
    history[m.tick] = [{ ...m.cars[0] }, { ...m.cars[1] }]
    if (m.tick % 8 && m.touch?.tick !== m.tick) continue
    const [a, b] = m.cars
    if (Math.abs(a.s - b.s) > 8 || a.finish || b.finish) continue
    for (const seat of [0, 1])
      cases.push({
        tick: m.tick,
        seat,
        pair: history[m.tick],
        touch: m.touch,
        delta: m.cars[1 - seat].s - m.cars[seat].s,
        side: m.cars[1 - seat].u - m.cars[seat].u,
      })
  }
  assert.deepEqual(result(m), tape.outcome)
  return cases
}
const pass = process.env.TRACE ? await passes(process.env.TRACE) : []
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
    await p.evaluate(
      async (tag) => {
        await gp.assets
        const { signature } = await import('/src/race.ts')
        if (signature(gp.world.track) !== tag) throw Error('Expected the demo track')
        gp.freeze()
        document.getElementById('ui').replaceChildren()
        const { inspectView } = await import('/tools/sightlines.mjs')
        window.shot = inspectView(gp.world)
        for (const id of ['hud', 'ui', 'overlay'])
          document.getElementById(id)?.style.setProperty('display', 'none')
      },
      signature(course(demo())),
    )
    const rows = await p.evaluate(() => {
      const cases = []
      for (const speed of [0, 42, 78])
        for (const s of [85, 243, 2710]) {
          for (const delta of [-5.4, -5.8, -6.5, -7.5, -9, -11]) {
            for (const side of [0, 1.7, -1.7]) cases.push({ s, v: speed, delta, side })
          }
          for (const side of [-3.84, -2.34, 2.34, 3.84])
            for (const steady of [false, true])
              for (const delta of [-1.5, 0, 1.5])
                cases.push({ s, u: -side * 0.5, side, v: speed, delta, steady })
        }
      cases.push(
        { s: 0, u: -1.92, v: 0, side: 3.84, grid: true },
        { s: 0, u: 1.92, v: 0, side: -3.84, grid: true, seat: 1 },
      )
      return cases.map((c) => ({ case: c, ...window.shot(c) }))
    })
    if (pass.length) {
      const samples = []
      for (let i = 0; i < pass.length; i += 64) {
        const part = pass.slice(i, i + 64)
        const shots = await p.evaluate((batch) => batch.map((c) => window.shot(c)), part)
        for (const [j, shot] of shots.entries()) {
          const { pair, ...state } = part[j]
          samples.push({ ...state, ...shot })
        }
      }
      const side = samples.filter((v) => Math.abs(v.delta) < 1.6 && Math.abs(v.side) < 4.1)
      const cut = side.filter((r) => r.extent[1][0] < -1 || r.extent[1][1] > 1 || r.extent[1][2] < -1)
      const own = samples.filter((r) => r.extent[0][0] < -1 || r.extent[0][1] > 1 || r.extent[0][2] < -1)
      const blocked = samples.reduce((a, b) => (a.hidden > b.hidden ? a : b))
      assert(side.length > 0)
      if (process.argv.includes('verify')) {
        assert(!own.length, 'Chase camera cut off the driver')
        assert(!cut.length, 'Chase camera cut off a car alongside')
      }
      console.log('On track', width, {
        n: samples.length,
        side: side.length,
        clip: cut.length,
        driverClip: own.length,
        hidden: blocked.hidden,
        tick: blocked.tick,
      })
      await writeFile(out + '/' + width + '-trace.json', JSON.stringify(samples), { mode: 0o600 })
      const left = side.reduce((a, b) => (a.extent[1][0] < b.extent[1][0] ? a : b))
      const right = side.reduce((a, b) => (a.extent[1][1] > b.extent[1][1] ? a : b))
      const bottom = side.reduce((a, b) => (a.extent[1][2] < b.extent[1][2] ? a : b))
      for (const target of new Set([blocked, cut[0], own[0], left, right, bottom].filter(Boolean))) {
        const c = { ...pass.find((v) => v.tick === target.tick && v.seat === target.seat) }
        c.history = history.slice(Math.max(1, c.tick - 72), c.tick + 1)
        await p.evaluate((v) => window.shot(v, true), c)
        await p.screenshot({
          path: out + '/' + width + '-trace-' + target.tick + '-' + target.seat + '.jpg',
          quality: 92,
        })
      }
    }
    const board = rows.filter((row) => row.case.grid)
    const worst = rows.reduce((a, c) => (c.hidden > a.hidden ? c : a))
    const largest = rows.reduce((a, c) => (c.other > a.other ? c : a))
    const obscured = rows.filter((row) => row.hidden > 5)
    const clipped = rows.filter(
      (row) =>
        Math.abs(row.case.delta ?? 0) <= 1.5 &&
        row.extent.some(([l, r, b, t]) => l < -1.001 || r > 1.001 || b < -1.001 || t > 1.001),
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
      assert(!clipped.length, 'A car is clipped during a close pass')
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
