// Local, real-clock instrumentation of the actual game loop. A sample ends
// when the WebGL draw that turned the front wheels has returned to JavaScript.
// This includes browser dispatch, simulation and draw submission, not scanout.
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { browser, base } from './browser.mjs'
import { observe, review, wingClearance } from './view-study.mjs'
import { unpackMatch, TICK_MS, PROTOCOL } from '../src/race.ts'
import { opening } from './race-lines.mjs'
import { key as drive, useTouch } from './steer.mjs'
import { network, stats } from './pit-network.mjs'

const out = process.env.OUT || '.work/road-test'
const duration = Number(process.env.DURATION || 55)
const line = process.env.LINE
if (line)
  assert(
    ['quarter', 'brush', 'double'].includes(line) && process.env.PHONE !== '1',
    'Use the quarter, brush or double line with two manual throttles',
  )
const hz = Number(process.env.HZ || 60)
const rate = Number(process.env.CPU || 1)
const night = process.env.NIGHT === '1'
assert(rate >= 1 && rate <= 12 && (rate === 1 || process.env.PHONE === '1'))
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
  const pressed = (sign, method) => {
    if (!d.go || !wheel) return
    d.method = method
    d.events++
    waiting = {
      at: performance.now(),
      turn: gp.car.turn,
      wheel: wheel.rotation.y,
      sign,
    }
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.repeat && ['KeyA', 'KeyD'].includes(e.code)) pressed(e.code === 'KeyA' ? -1 : 1, 'keyboard')
    },
    true,
  )
  window.addEventListener(
    'pointerdown',
    (e) => {
      const code = e.target.closest('[data-key]')?.dataset.key
      if (e.pointerType === 'touch' && ['ArrowLeft', 'ArrowRight'].includes(code))
        pressed(code === 'ArrowLeft' ? -1 : 1, 'touch')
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
      d.firstTick = c.ticks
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
      // Same tick, local simulation before and after reconciliation.
      const corr = m.correction
      if (corr)
        d.corrections.push([
          corr.tick,
          corr.own,
          corr.rival,
          corr.contact ? 1 : 0,
          corr.age,
          end + performance.timeOrigin - d.go,
        ])
      if (m.strike && lastHit !== m.strike) {
        lastHit = m.strike
        d.hits.push([
          m.strike.tick,
          m.predicted.tick,
          m.strike.strength,
          m.strike.audioOnly,
          !!world.strike,
          m.strike.power,
        ])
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
        end + performance.timeOrigin - d.go,
        m.displayAt - ((m.base?.tick ?? 0) * 1000) / 120,
        m.base?.touch?.tick ?? 0,
        rival.v,
        m.rival.resets,
        m.buffer,
        m.predicted.rub,
        f.warning === 'Weak connection' ? 1 : 0,
        m.lead,
        dist <= 6 && separationError > 1e-7 ? [actual, rival] : null,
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
  // Settle when the smoothed view is back within 25 mm of local
  // simulation for three consecutive draws after the largest correction.
  const settle =
    worst &&
    data.samples.find(
      (row, i, all) =>
        row[14] >= worst[5] && all[i + 2] && [row, all[i + 1], all[i + 2]].every((r) => r[2] <= 0.025),
    )
  const correctionDelay = data.hits.map(([tick, shown]) => (shown - tick) * TICK_MS)
  const seats = data.samples
  const near = seats.filter((v) => v[3] < 10)
  const reach = near.filter((row) => row[3] <= 6 || row[20] > 0)
  // Keep the original six-metre measurement as well as a tighter
  // check on the cars that can actually reach each other, plus 1 m of air.
  const open = reach.filter((row) => row[23]).map((row) => wingClearance(...row[23]))
  const fighting = reach.filter((row) => row[20] > 0 || !row[23] || wingClearance(...row[23]) <= 1)
  const wrong = seats.slice(1).flatMap((r, i) => {
    const last = seats[i]
    return r[17] > 0 && last[17] > 0 && r[18] === last[18] ? [Math.max(0, last[12] - r[12])] : []
  })
  return {
    method: data.method,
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
    residual: stats(values(data.samples, 2)),
    contactResidual: stats(
      values(
        data.samples.filter((row) => row[5]),
        2,
      ),
    ),
    worstTick: worst?.[0],
    settleMs: settle && round(settle[14] - worst[5]),
    confirmedCue: stats(correctionDelay),
    rival: stats(values(corr, 2)),
    snapshotAge: stats(values(data.samples, 15)),
    changeAge: stats(values(corr, 4)),
    nearMismatch: stats(values(near, 4)),
    atReach: stats(values(reach, 4)),
    fighting: stats(values(fighting, 4)),
    openLane: stats(open),
    backward: stats(wrong),
    weakFrames: seats.filter((r) => r[21]).length,
    strikes: data.hits.length,
    soft: data.hits.filter((r) => r[3]).length,
    rtt: gateway?.roundTrip,
    downBps: gateway && Math.round((gateway.driving.rx * 1000) / gateway.driving.ms),
    upBps: gateway && Math.round((gateway.driving.tx * 1000) / gateway.driving.ms),
    suppressed: gateway?.skipped,
    transportDrops: gateway?.drops,
  }
}
// Compare both views with the tick on which the room actually resolved
// a hit. Interpolate consecutive samples only, without extrapolating.
function agreement(data) {
  function pose(side, tick) {
    const s = data[side].samples
    const k = s.findIndex((row) => row[0] >= tick)
    if (k < 0) return
    const b = s[k],
      a = b[0] === tick ? b : s[k - 1]
    if (!a || b[0] - a[0] > 10) return
    const f = a === b ? 1 : (tick - a[0]) / (b[0] - a[0])
    const points = [10, 11, 12, 13].map((i) => a[i] * (1 - f) + b[i] * f)
    return side ? [...points.slice(2), ...points.slice(0, 2)] : points
  }
  function compare(x, y) {
    return Math.max(Math.hypot(x[0] - y[0], x[1] - y[1]), Math.hypot(x[2] - y[2], x[3] - y[3]))
  }
  // Compare position calls on the same authority tick. Use the most
  // recent draw within one frame, never infer a position through a stall.
  const heads = [0, 0]
  const calls = { sampled: 0, opposed: 0, incorrect: 0, level: 0, maxLevelGap: 0 }
  function measureLead(tick, gap) {
    const views = data.map(({ samples }, i) => {
      while (samples[heads[i] + 1]?.[0] <= tick) heads[i]++
      const row = samples[heads[i]]
      if (row[0] > tick || tick - row[0] > Math.ceil(120 / hz)) return
      return (i ? -1 : 1) * row[22]
    })
    const [x, y] = views
    if (x === undefined || y === undefined) return
    calls.sampled++
    if (x * y < 0) calls.opposed++
    if (Math.abs(gap) >= 0.05 && (x * gap < 0 || y * gap < 0)) calls.incorrect++
    if (!x || !y) {
      calls.level++
      calls.maxLevelGap = Math.max(calls.maxLevelGap, round(Math.abs(gap)))
    }
  }
  const impacts = [[], []],
    difference = [],
    during = [],
    truth = [[], []]
  const second = new Map(data[1].state.map((row) => [row[0], row]))
  let contact
  for (const row of data[0].state) {
    const [tick, hit, ...actual] = row
    if (second.has(tick)) assert.deepEqual(second.get(tick), row, 'authority state diverged')
    if (hit && hit !== contact) {
      contact = hit
      impacts[0].push(hit)
    }
    const a = pose(0, tick),
      b = pose(1, tick)
    if (!a || !b || Math.abs(actual[0] - actual[2]) >= 10) continue
    measureLead(tick, actual[0] - actual[2])
    for (const [i, sample] of [a, b].entries()) truth[i].push(compare(sample, actual))
    const distance = compare(a, b)
    difference.push(distance)
    if (hit && tick - hit < 40) during.push(distance)
  }
  for (const [, hit] of data[1].state) if (hit && hit !== impacts[1].at(-1)) impacts[1].push(hit)
  const cut = Math.min(...data.map((d) => d.state.at(-1)?.[0] ?? 0))
  const common = impacts.map((h) => h.filter((t) => t <= cut))
  assert.deepEqual(common[0], common[1], 'different contact resolution')
  const first = common[0][0]
  const cues = data.map((d) => d.hits.filter(([t]) => t === first))
  assert(
    cues.every((h) => h.length === 1),
    'expected one presentation of first impact on both seats',
  )
  const after = data.map((d) => d.samples.find((r) => r[16] === first)?.[0])
  return {
    calls,
    impactTicks: common[0],
    firstCueTicks: cues.map((h) => h[0][1]),
    firstAcknowledgedAt: after,
    betweenViews: stats(difference),
    duringContact: stats(during),
    versusOwner: truth.map(stats),
  }
}
async function measure(name) {
  const solo = name === 'solo'
  const study = !solo && process.env.VIEW_TAPE === '1'
  const net = await network(base, solo ? 'clean' : name)
  const pages = []
  const errors = []
  const states = [[], []]
  const many = (f) => Promise.all(pages.map(f))
  try {
    for (let i = 0; i < (solo ? 1 : 2); i++) {
      const touch = (solo || i === 1) && process.env.PHONE === '1'
      const p = await b.newPage({
        viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
        deviceScaleFactor: touch ? 3 : 1,
        isMobile: touch,
        hasTouch: touch,
      })
      if (touch) {
        await useTouch(p)
        if (rate > 1) {
          const client = await p.context().newCDPSession(p)
          await client.send('Emulation.setCPUThrottlingRate', { rate })
        }
      }
      p.on('websocket', (ws) => {
        if (!ws.url().endsWith('/api/race')) return
        ws.on('framereceived', ({ payload }) => {
          const m = JSON.parse(payload)
          if (m.t !== 'frame') return
          const [a, b] = unpackMatch(m).cars
          states[i].push([m.tick, m.touch?.tick ?? 0, a.s, a.u, b.s, b.u])
        })
      })
      p.on('pageerror', (e) => errors.push(e.name))
      p.setDefaultTimeout(20000)
      await p.addInitScript(instrument, hz)
      if (name === 'late')
        await p.addInitScript(() => {
          // One filter attack per confirmed knock, separate from engine
          // and rail sounds. Observe scheduling without recording any audio.
          const set = AudioParam.prototype.setValueAtTime
          window.audioTicks = []
          AudioParam.prototype.setValueAtTime = function (hz, at) {
            if (hz === 2860) window.audioTicks.push(window.gp?.friend?.sim?.strike?.tick)
            return set.call(this, hz, at)
          }
        })
      pages.push(p)
    }
    const [a, c] = pages
    await a.goto(net.origin + (night ? '/?night=1' : ''))
    await a.waitForFunction(() => !!window.gp)
    if (!solo) await a.locator('.player-choice label').nth(1).click()
    await a.click('[data-do=example]')
    if (!solo) {
      await c.goto(await a.locator('dialog input').inputValue())
      await c.click('[data-pit=join]')
      if (name === 'late') await a.click('[data-pit=audio][aria-pressed=false]')
      await a.click('[data-pit=ready]:enabled')
    }
    await many(async (p, i) => {
      await p.waitForSelector('.race-tools')
      if (study) await p.evaluate(observe, PROTOCOL)
      if (!line || opening[line][i][0][1]) await drive(p, 'w')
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
        await drive(p, k)
        await wait(at + duration)
        await drive(p, k, false)
      }
      if (line) {
        const moves = opening[line][i]
        let last = moves[0][1]
        for (const [at, next] of moves.slice(1)) {
          await wait(at)
          for (const k of last) if (!next.includes(k)) await drive(p, k, false)
          for (const k of next) if (!last.includes(k)) await drive(p, k)
          last = next
        }
      } else {
        await press(primary, 1190, 500)
        await press(opposite, 1690, 230)
        if (i) {
          await wait(3500)
          await drive(p, 'w', false)
          await press('s', 3510, 152)
          await drive(p, 'w')
        }
      }
      for (let j = 0, t = (line ? 4700 : 4300) + 115 * i; t < duration * 1000 - 420; j++) {
        const key = j % 4 === 1 || j % 4 === 2 ? opposite : primary
        await press(key, t, 107 + ((j * 17 + 13 * i) % 112))
        t += 364 + ((37 * j + i * 17) % 104)
      }
    })
    await wait(duration * 1000)
    const data = await many((p) => p.evaluate(() => ({ ...meters, audioTicks: window.audioTicks })))
    const gateway = net.clients.map((c) => c.report)
    const summary = data.map((d, i) => summarize(d, gateway[i]))
    for (const [i, d] of data.entries()) d.state = states[i]
    const paired = solo ? undefined : agreement(data)
    const report = {
      case: name,
      touchCpuFactor: rate,
      night,
      line: line ?? 'rub',
      duration,
      hz,
      skew,
      summary,
      errors,
      gateway,
      data,
      paired,
    }
    await mkdir(out, { recursive: true, mode: 0o700 })
    if (study) {
      const file = out + '/view-' + name + '.json'
      await writeFile(file, JSON.stringify(await many((p) => p.evaluate(() => window.study))), {
        mode: 0o600,
      })
      report.replay = await review(file)
    }
    await writeFile(out + '/' + name + '.json', JSON.stringify(report), { mode: 0o600 })
    if (study)
      assert(
        report.replay.every(
          (d) => d.physics.max === 0 && d.view.max === 0 && d.fighting.max === 0 && d.atReach.max <= 1.55,
        ),
        'view replay did not match to the millimetre',
      )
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
        reach: d.atReach.max,
        fighting: d.fighting.max,
        spare: d.openLane.min,
        backward: d.backward.max,
        strikes: d.strikes,
      })),
    )
    assert(!errors.length)
    if (process.env.PHONE === '1') assert.equal(data.at(-1).method, 'touch')
    assert(data.every((d) => !d.early && d.input.length >= 0.9 * d.events && d.events > 5))
    if (!solo) {
      if (name === 'late') {
        assert(gateway.every((g) => g.down.stalls === 1))
        for (const d of data) {
          const [tick, shown, , soft, visual] = d.hits[0]
          assert.equal(tick, paired.impactTicks[0])
          assert(soft && !visual && shown - tick > 30)
          assert.equal(new Set(d.hits.map((h) => h[0])).size, d.hits.length)
        }
        assert.deepEqual(
          data[0].audioTicks,
          data[0].hits.map((h) => h[0]),
        )
        assert.deepEqual(data[1].audioTicks, [])
        if (line === 'double') {
          const [a, b] = paired.impactTicks
          assert(b - a >= 21 && b - a <= 34, 'expected two close but distinct impacts')
          for (const d of data) {
            assert.deepEqual(
              d.hits.slice(0, 2).map(([tick]) => tick),
              [a, b],
            )
            assert(d.hits[1][1] - d.hits[0][1] >= 7, 'allow both attacks to play')
          }
        }
      }
      assert.equal(gateway.length, 2)
      assert(gateway.every((g) => !g.drops && g.maxRate <= 45 && g.driving.rtt.n > 0))
      assert(summary.every((d) => d.fighting.max < 0.00001 && d.strikes))
      for (const [seat, d] of summary.entries()) {
        if (!d.openLane.n || name === 'clean') {
          assert(d.atReach.max === 0)
          continue
        }
        assert(d.openLane.min >= 1 && d.atReach.max <= 1.55)
        if (name !== 'ordinary') continue
        // When a draw repeats a physics tick and a late brake arrives
        // between draws, don't force the car to reverse on screen. Only
        // allow it to hold its previous place in a completely separate
        // lane and require exact spacing on the next simulated step.
        const rows = data[seat].samples
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i]
          if (!r[23]) continue
          const prev = rows[i - 1]
          assert(prev && r[0] === prev[0])
          assert(Math.abs(r[12] - prev[12]) < 1e-6 && r[4] < 0.25)
          const next = rows.slice(i + 1).find((x) => x[0] > r[0])
          assert(next && next[4] != null && next[4] < 1e-6)
        }
      }
      // In the extra four metres before contact, a correction can use
      // spare room to keep the leading car rolling forwards under braking.
      // Keep the full error distribution in addition to the exact reach check.
      if (name === 'clean') assert(summary.every((d) => d.nearMismatch.max < 0.00001))
      if (name === 'ordinary')
        assert(
          summary.every((d) => d.nearMismatch.p95 < 0.00001 && d.nearMismatch.max < 0.25 && !d.weakFrames),
        )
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
