// Local, real-clock instrumentation of the actual game loop. A sample ends
// when the WebGL draw that turned the front wheels has returned to JavaScript.
// This includes browser dispatch, simulation and draw submission, not scanout.
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { browser, base } from './browser.mjs'
import { network, stats } from './pit-network.mjs'

const out = process.env.OUT || '.work/road-test'
const duration = Number(process.env.DURATION || 55)
const hz = Number(process.env.HZ || 60)
const start = performance.now()
const b = await browser()
const log = (...args) => console.log(Math.round((performance.now() - start) / 1000) + 's', ...args)
const round = (n) => +n.toFixed(3)
function instrument(hz) {
  const raf = requestAnimationFrame.bind(window)
  const d = (window.meters = {
    intervals: [],
    draws: [],
    input: [],
    events: 0,
    early: false,
    corrections: [],
    samples: [],
    hits: [],
    state: [],
    target: hz,
  })
  let previous,
    waiting,
    lastHit,
    wheel,
    lastRender = 0,
    next
  window.addEventListener(
    'keydown',
    (e) => {
      if (!['KeyA', 'KeyD'].includes(e.code) || e.repeat || !d.go || !wheel) return
      d.events++
      waiting = {
        at: performance.now(),
        turn: gp.car.turn,
        wheel: wheel.rotation.y,
        sign: e.code === 'KeyA' ? -1 : 1,
      }
    },
    true,
  )
  function measure(t, elapsed) {
    const game = window.gp
    if (!game || game.view !== 'race') return
    const world = game.world,
      c = game.car,
      f = game.friend,
      m = f?.sim
    if (!world || world.renderer.info.render.frame === lastRender) return
    lastRender = world.renderer.info.render.frame
    const end = performance.now()
    wheel ??= world.cars.playerRig.children.find((node) => node.name.startsWith('Front'))
    if (game.intro < 7.5) {
      if (c.s !== 0 || c.v !== 0) d.early = true
      previous = undefined
      return
    }
    if (!d.go) {
      d.go = end + performance.timeOrigin
      d.pixels = [world.renderer.domElement.width, world.renderer.domElement.height]
      d.gpu = world.renderer
        .getContext()
        .getParameter(
          world.renderer.getContext().getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL,
        )
    }
    if (previous && t > previous) d.intervals.push(t - previous)
    previous = t
    d.draws.push(elapsed)
    if (
      waiting &&
      wheel &&
      waiting.sign * (c.turn - waiting.turn) > 1e-6 &&
      Math.abs(wheel.rotation.y - waiting.wheel) > 1e-6
    ) {
      d.input.push(end - waiting.at)
      waiting = null
    }
    if (m) {
      const corr = m.correction
      if (corr) d.corrections.push([corr.tick, corr.own, corr.rival, corr.contact ? 1 : 0, corr.age])
      if (m.strike && lastHit !== m.strike) {
        lastHit = m.strike
        d.hits.push([m.strike.tick, m.predicted.tick, m.strike.strength])
      }
      const actual = m.predicted.cars[m.seat],
        rival = m.predicted.cars[m.other]
      const residual = Math.hypot(m.own.s - actual.s, m.own.u - actual.u)
      const separationError = Math.hypot(
        m.own.s - m.rival.s - (actual.s - rival.s),
        m.own.u - m.rival.u - (actual.u - rival.u),
      )
      const dist = Math.abs(actual.s - rival.s)
      d.samples.push([
        m.predicted.tick,
        m.base?.tick ?? 0,
        residual,
        dist,
        dist < 10 ? separationError : null,
        m.predicted.rub > 0 || m.predicted.tick - (m.predicted.touch?.tick ?? -1000) < 40 ? 1 : 0,
        actual.s,
        actual.u,
        rival.s,
        rival.u,
        m.own.s,
        m.own.u,
        m.rival.s,
        m.rival.u,
      ])
    }
  }
  window.requestAnimationFrame = (fn) => {
    if (fn.name !== 'animate') return raf(fn)
    const run = (t) => {
      const start = performance.now()
      fn(t)
      measure(t, performance.now() - start)
    }
    if (hz === 60) return raf(run)
    if (hz === 30) return raf((t) => raf(run))
    // Timer stress, not a physical high-refresh display.
    const now = performance.now()
    if (!next || now - next > 32) next = now
    next += 1000 / hz
    return setTimeout(() => run(performance.now()), Math.round(next - now))
  }
}

function summarize(data, gateway) {
  const intervals = data.intervals,
    corr = data.corrections
  const running = intervals.reduce((total, v) => total + v, 0)
  const values = (list, k) => list.map((r) => r[k])
  const pairs = corr.filter((c) => c[3])
  const outside = corr.filter((c) => !c[3])
  const worst = pairs.reduce((a, c) => (!a || c[1] > a[1] ? c : a), undefined)
  const settle = worst && data.samples.find((row) => row[0] > worst[0] && row[2] <= 0.025)
  const seats = data.samples
  const near = seats.filter((v) => v[3] < 10)
  return {
    pixels: data.pixels,
    target: hz,
    frames: stats(intervals),
    fps: round((1000 * intervals.length) / running),
    over33: round((100 * intervals.filter((ms) => ms > 33).length) / intervals.length),
    draw: stats(data.draws),
    input: stats(data.input),
    events: data.events,
    outside: stats(values(outside, 1)),
    contact: stats(values(pairs, 1)),
    worstTick: worst?.[0],
    settleMs: settle && round(((settle[0] - worst[0]) * 1000) / 120),
    rival: stats(values(corr, 2)),
    snapshotAge: stats(values(corr, 4)),
    nearMismatch: stats(values(near, 4)),
    strikes: data.hits.length,
    rtt: gateway?.roundTrip,
    downBps: gateway && Math.round((gateway.rx * 1000) / running),
    upBps: gateway && Math.round((gateway.tx * 1000) / running),
    suppressed: gateway?.skipped,
    transportDrops: gateway?.drops,
  }
}
async function measure(name) {
  const solo = name === 'solo'
  const net = await network(base, solo ? 'clean' : name)
  const pages = []
  const errors = []
  const many = (f) => Promise.all(pages.map(f))
  try {
    for (let i = 0; i < (solo ? 1 : 2); i++) {
      const touch = i === 1 && process.env.PHONE === '1'
      const p = await b.newPage({
        viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        deviceScaleFactor: touch ? 3 : 1,
        isMobile: touch,
        hasTouch: touch,
      })
      p.on('pageerror', (e) => errors.push(e.name))
      p.setDefaultTimeout(20000)
      await p.addInitScript(instrument, hz)
      pages.push(p)
    }
    const [a, c] = pages
    await a.goto(net.origin)
    await a.waitForFunction(() => !!window.gp)
    if (!solo) await a.locator('.player-choice label').nth(1).click()
    await a.click('[data-do=example]')
    if (!solo) {
      await c.goto(await a.locator('dialog input').inputValue())
      await c.click('[data-pit=join]')
      await a.click('[data-pit=ready]:enabled')
    }
    await many(async (p) => {
      await p.waitForSelector('.race-tools')
      await p.keyboard.down('w')
    })
    await many((p) => p.waitForFunction(() => !!meters.go))
    const go = await many((p) => p.evaluate(() => meters.go))
    const skew = round(Math.abs(go[0] - go.at(-1)))
    const wait = (ms) => sleep(Math.max(0, go[0] + ms - Date.now()))
    log(name, 'both ready, skew', skew)
    await many(async (p, i) => {
      const primary = i ? 'a' : 'd',
        opposite = i ? 'd' : 'a'
      const press = async (k, at, duration) => {
        await wait(at)
        await p.keyboard.down(k)
        await wait(at + duration)
        await p.keyboard.up(k)
      }
      await press(primary, 1190, 500)
      await press(opposite, 1690, 230)
      if (i) {
        await wait(3500)
        await p.keyboard.up('w')
        await press('s', 3510, 152)
        await p.keyboard.down('w')
      }
      for (let j = 0, t = 4300 + 115 * i; t < duration * 1000 - 420; j++) {
        const key = j % 4 === 1 || j % 4 === 2 ? opposite : primary
        await press(key, t, 107 + ((j * 17 + 13 * i) % 112))
        t += 364 + ((37 * j + i * 17) % 104)
      }
    })
    await wait(duration * 1000)
    const data = await many((p) => p.evaluate(() => meters))
    const gateway = net.clients.map((c) => c.report)
    const summary = data.map((d, i) => summarize(d, gateway[i]))
    const report = { case: name, duration, hz, skew, summary, errors, gateway, data }
    await mkdir(out, { recursive: true, mode: 0o700 })
    await writeFile(out + '/' + name + '.json', JSON.stringify(report), { mode: 0o600 })
    log(
      name,
      summary.map((d) => ({
        fps: d.fps,
        over33: d.over33,
        p95: d.frames.p95,
        input: d.input,
        rtt: d.rtt?.p50,
        ordinary: d.outside.p95,
        hit: d.contact.max,
        settle: d.settleMs,
        close: d.nearMismatch.max,
        strikes: d.strikes,
      })),
    )
    assert(!errors.length)
    assert(data.every((d) => !d.early && d.input.length >= 0.9 * d.events && d.events > 5))
    if (!solo) {
      assert.equal(gateway.length, 2)
      assert(gateway.every((g) => !g.drops && g.maxRate <= 45))
      assert(summary.every((d) => d.nearMismatch.max < 0.00001 && d.strikes))
    }
  } finally {
    for (const p of pages) await p.close()
    net.close()
  }
}
try {
  for (const name of process.argv.length > 2
    ? process.argv.slice(2)
    : ['solo', 'clean', 'ordinary', 'difficult', 'asymmetric'])
    await measure(name)
} catch (e) {
  console.error(String(e.stack).replace(/#race=[^"'\s]*/g, '[private]'))
  process.exitCode = 1
} finally {
  await b.close()
}
