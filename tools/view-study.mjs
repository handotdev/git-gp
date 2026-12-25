// Diagnostic, loopback-only. Both clients drive the demo through the
// actual page. Remember the order in which *each* renderer saw its
// frames and control patches. Do not collect lobby, identity or URL data.
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { demo } from '../src/calendar.ts'
import { bodyYaw } from '../src/drive.ts'
import { outline } from '../src/footprint.ts'
import { course } from '../src/course.ts'
import { keys } from '../src/replay.ts'
import { Prediction } from '../src/prediction.ts'
import { NEUTRAL, PROTOCOL } from '../src/race.ts'
import { stats } from './pit-network.mjs'

// Independent check against all ten vertices. A small distance along
// the road does not imply contact if the cars are in opposite lanes.
export function wingClearance(driver, rival) {
  const side = Math.sign(rival.u - driver.u)
  function width(car, sign) {
    const angle = bodyYaw(car)
    return Math.max(...outline.map(({ x, z }) => sign * (x * Math.sin(angle) + z * Math.cos(angle))))
  }
  return Math.abs(rival.u - driver.u) - width(driver, side) - width(rival, -side)
}

export function observe(v) {
  const sim = window.gp.friend.sim
  if (
    !['localhost', '127.0.0.1'].includes(location.hostname) ||
    sim.predicted.tick !== 0 ||
    sim.track.cal.data.origin !== 'demo'
  )
    throw Error('Expected an idle local demo grid')
  const tape = (window.study = {
    v,
    round: sim.round,
    seat: sim.seat,
    // On a phone auto-throttle can arrive before the instrument is
    // attached, even from the other player. Recreate the actual first
    // sample and any unacknowledged patch already on the grid.
    initial: { seq: sim.seq, code: sim.previous },
    entries: [],
    frames: [],
  })
  function take(m) {
    if (m?.t === 'input' || m?.t === 'frame') tape.entries.push(structuredClone(m))
  }
  take(sim.base)
  const queued = sim.commands[sim.other]
  if (queued.length) take({ t: 'input', r: sim.round, seat: sim.other, commands: queued })
  const receive = sim.receive.bind(sim)
  sim.receive = (m) => {
    take(m)
    return receive(m)
  }
  const drive = sim.drive.bind(sim)
  sim.drive = (ms, input, jitter) => {
    const steps = []
    const m = drive(
      ms,
      () => {
        const keys = input()
        steps.push({ ...keys })
        return keys
      },
      jitter,
    )
    tape.entries.push({ t: 'draw', ms, jitter, steps })
    tape.frames.push([
      m.tick,
      sim.own.s,
      sim.own.u,
      sim.rival.s,
      sim.rival.u,
      +!!m.rub,
      sim.strike?.tick ?? 0,
      sim.base?.tick ?? -1,
      m.cars[sim.seat].s,
      m.cars[sim.other].s,
    ])
    return m
  }
}

function replay(track, t) {
  assert.equal(t.v, PROTOCOL)
  const { seq, code } = t.initial ?? { seq: t.neutral ? 1 : 0, code: NEUTRAL }
  const p = new Prediction(track, t.seat, t.round, Math.max(0, seq - 1))
  if (seq) p.drive(-12000, () => keys(code), 0)
  let i = 0,
    prior
  const actual = [],
    view = [],
    backward = [],
    changes = [],
    residual = [],
    close = []
  for (const a of t.entries) {
    if (a.t !== 'draw') {
      assert(a.t === 'input' || a.t === 'frame')
      p.receive(a)
      continue
    }
    const ref = t.frames[i++]
    let k = 0
    const m = p.drive(a.ms, () => a.steps[k++], a.jitter)
    assert.equal(k, a.steps.length)
    assert.equal(m.tick, ref[0])
    const own = m.cars[p.seat],
      rival = m.cars[p.other]
    actual.push(Math.max(Math.abs(own.s - ref[8]), Math.abs(rival.s - ref[9])))
    if (a.ms <= 0) continue
    view.push(
      Math.max(
        Math.hypot(p.own.s - ref[1], p.own.u - ref[2]),
        Math.hypot(p.rival.s - ref[3], p.rival.u - ref[4]),
      ),
    )
    const gap = p.rival.s - p.own.s
    if (m.rub || Math.abs(rival.s - own.s) <= 6) {
      const offset = Math.hypot(gap - (rival.s - own.s), p.rival.u - p.own.u - (rival.u - own.u))
      residual.push(offset)
      if (m.rub || wingClearance(own, rival) <= 1) close.push(offset)
    }
    if (
      prior &&
      m.tick <= prior.tick + 5 &&
      rival.v > 0 &&
      prior.car.v > 0 &&
      rival.resets === prior.car.resets
    ) {
      backward.push(Math.max(0, prior.car.s - p.rival.s))
      if (Math.abs(gap) < 10) changes.push(Math.abs(gap - prior.gap))
    }
    prior = { tick: m.tick, car: p.rival, gap }
  }
  assert.equal(i, t.frames.length)
  return {
    seat: t.seat,
    draws: i,
    physics: stats(actual),
    view: stats(view),
    backward: stats(backward),
    gapChange: stats(changes),
    atReach: stats(residual),
    fighting: stats(close),
  }
}

export async function review(path) {
  const track = course(demo())
  const pair = JSON.parse(await readFile(path, 'utf8'))
  assert.equal(pair.length, 2)
  return pair.map((t) => replay(track, t))
}
