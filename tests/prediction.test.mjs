import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Prediction, RaceClock } from '../src/prediction.ts'
import { Authority, TICK_MS, controls, NEUTRAL } from '../src/race.ts'
import { course } from '../src/course.ts'
import { demo } from '../src/calendar.ts'
import { keys, code } from '../src/replay.ts'
import { steeringStep } from '../src/steering.ts'
import { bodyYaw, idle } from '../src/drive.ts'
import { outline, reach } from '../src/footprint.ts'
import { penetration } from '../src/contact.ts'

const road = course(demo())
const gas = () => ({ ...idle(), gas: true })
const turn = () => ({ ...gas(), turn: 1 })
const at = (tick) => tick * TICK_MS + 0.01
const frame = (a) => structuredClone(a.frame(at(a.match.tick)))
function advance(a, tick) {
  while (a.match.tick < tick) a.advance(tick)
}
test('race clock rejects queue spikes, estimates the midpoint and never rewinds in play', () => {
  const c = new RaceClock()
  c.reset(700, 0)
  for (let n = 0; n < 3; n++) c.pong(n * 95, n * 95 + 80, 700 + n * 95 + 40)
  assert(c.synchronized)
  assert.equal(c.time(400), 1100)
  c.pong(-4000, 401, 9000)
  assert.equal(c.time(401), 1101)
  for (let n = 0; n < 24; n++) {
    const t = 420 + n * 100
    c.pong(t, t + 71, t + 730)
    assert(c.time(t + 100) >= c.time(t + 95))
  }
  const before = c.time(4000)
  assert(c.time(3000) >= before)
  assert(Math.abs(c.time(4010) - 4710) < 9)
})

test('lobby compilation cannot label a healthy race weak, or mask a later network stall', () => {
  const c = new RaceClock()
  c.reset(120, 0)
  // A slow graphics setup blocks the browser from dispatching the
  // server's first replies. Their wire time alone would have been 80 ms.
  c.pong(0, 1180, 160)
  c.pong(95, 1184, 255)
  c.pong(190, 1188, 350)
  assert(c.synchronized)
  assert(c.rtt > 205)
  c.measureFrom(1200)
  c.pong(420, 1215, 580)
  assert.equal(c.rtt, 0)
  assert(!c.synchronized)
  for (let t = 1300; t < 4000; t += 900) c.pong(t, t + 80, t + 160)
  assert.equal(c.rtt, 80)
  assert.equal(c.jitter, 0)
  assert(c.synchronized)
  assert(Math.abs(c.time(4100) - 4220) < 1)
  for (let t = 4200; t < 7500; t += 910) c.pong(t, t + 350, t + 295)
  assert(c.rtt > 205)
  const before = c.time(8000)
  c.measureFrom(8010)
  assert(c.time(7995) >= before)
  c.reset(0, 8200)
  assert(!c.synchronized)
  assert.equal(c.rtt, 0)
  assert.equal(c.jitter, 0)
})

test('hold through red, predict the first local tick and replay unacknowledged commands', () => {
  for (const seat of [0, 1]) {
    const a = new Authority(road, 0),
      p = new Prediction(road, seat, 0)
    p.receive(frame(a))
    p.drive(-700, gas, 0)
    const launch = p.drain(100)
    assert.equal(launch.commands[0][1], 1)
    assert.equal(p.own.s, 0)
    assert.equal(p.own.v, 0)
    a.accept(seat, launch.commands)
    p.drive(at(1), turn, 0)
    assert(p.own.turn > 0)
    assert(p.own.s > 0)
    p.receive(frame(a))
    p.drive(at(2), turn, 0)
    assert(p.own.turn > 0)
    const batch = p.drain(150)
    assert(a.accept(seat, batch.commands))
    advance(a, 2)
    p.receive(frame(a))
    p.drive(at(2), turn, 0)
    assert.equal(p.predicted.cars[seat].s, a.match.cars[seat].s)
    assert.equal(p.predicted.cars[seat].turn, a.match.cars[seat].turn)
    assert.equal(p.drain(180), undefined)
  }
})

test('the same spring moves both nearby cars on either seat, even while correcting a late turn', () => {
  for (const seat of [0, 1]) {
    const p = new Prediction(road, seat, 0)
    const a = new Authority(road, 0)
    a.match.cars[seat].v = 34
    a.match.cars[1 - seat].v = 34
    p.receive(frame(a))
    p.drive(at(16), turn, 0)
    const sent = p.drain(200).commands
    advance(a, 12)
    a.accept(seat, sent)
    p.receive(frame(a))
    p.drive(at(18), turn, 3)
    assert(p.correction.own > 0.001)
    for (let tick = 18; tick <= 60; tick += 2) {
      p.drive(at(tick), turn, 3)
      assert.equal(p.buffer, 0)
      const [a, b] = p.predicted.cars,
        [x, y] = p.cars
      for (const k of ['s', 'u']) assert(Math.abs(a[k] - b[k] - (x[k] - y[k])) < 1e-10)
    }
  }
})
test('one confirmed knock for multiple front and rear wheel touches, no speculative audio', () => {
  const a = new Authority(road, 0),
    p = new Prediction(road, 1, 0)
  advance(a, 12)
  p.receive(frame(a))
  p.drive(at(20), gas, 0)
  assert(!p.strike)
  const event = { tick: 12, s: 2, u: 1, strength: 3, side: 1, scrub: 2 }
  a.match.touch = event
  p.receive(frame(a))
  p.drive(at(22), gas, 0)
  const strike = p.strike
  assert.equal(strike.pan, -1)
  advance(a, 27)
  a.match.touch = { ...event, tick: 26, strength: 6 }
  for (let i = 0; i < 3; i++) {
    p.receive(frame(a))
    p.drive(at(32 + i), gas, 0)
    assert.equal(p.strike, strike)
  }
  advance(a, 70)
  p.receive(frame(a))
  p.drive(at(82), gas, 0)
  assert(!p.strike)
  a.match.touch = { ...event, tick: 70 }
  p.receive(frame(a))
  p.drive(at(83), gas, 0)
  assert(p.strike && p.strike !== strike)
})
test('queued work, estimation and command decay stay bounded after a long stall', () => {
  const a = new Authority(road, 3),
    p = new Prediction(road, 0, 3)
  p.receive(frame(a))
  p.drive(at(1), gas, 0)
  const initial = p.drain(0)
  a.accept(0, initial.commands)
  advance(a, 30)
  p.receive(frame(a))
  p.drive(at(3000), turn, 0)
  assert(p.predicted.tick <= 102)
  assert(p.drain(200).commands.length <= 16)
  p.receive({ ...frame(a), tick: 1800, r: 2 })
  assert.equal(p.base.tick, 30)
  assert.equal(controls([1, 3, 23], 50, { v: 14 }), NEUTRAL)
  assert.equal(controls([1, 3, 23], 90, { v: 14 }), NEUTRAL + 32)
  assert.equal(controls([1, 3, 23], 90, { v: 0 }), NEUTRAL)
})

test('a confirmed seat without a snapshot never sends the driver to the starting grid', () => {
  const a = new Authority(road, 2)
  a.match.cars[1].s = 338
  a.match.cars[1].v = 52
  a.match.tick = 751
  const p = new Prediction(road, 1, 2)
  p.receive(frame(a))
  p.drive(at(766), gas, 0)
  p.loseControl()
  for (let n = 768; n <= 1090; n += 2) {
    p.drive(at(n), turn, 4)
    assert(p.own.s >= 338 && p.own.v >= 0)
    assert(!p.drain(at(n)))
  }
  p.resume(73)
  p.drive(at(1092), turn, 6)
  const was = p.own.s
  advance(a, 1080)
  p.receive(frame(a))
  p.drive(at(1094), turn, 6)
  assert(Math.abs(was - p.own.s) < 2)
  assert.equal(p.drain(at(1094)).commands[0][0], 74)
  assert(!p.coasting)
})

test('a stalled stream hiding a brake tap slows the leader on screen before the cars touch', () => {
  // Reconstruct the approach measured in the quarter-panel road test.
  // Withhold all snapshots, then return to frames 20 ticks behind. Vary
  // seat, render rate, following distance and the last tick of the stall.
  for (const seat of [0, 1])
    for (const stride of [1, 2, 4])
      for (const gap of [5.84, 7.6, 8.59, 10])
        for (const arrive of [491, 497, 503]) {
          const other = 1 - seat,
            a = new Authority(road, 0),
            p = new Prediction(road, seat, 0)
          Object.assign(a.match.cars[seat], { s: 81.07, u: -0.63, v: 43.45, ticks: 442 })
          Object.assign(a.match.cars[other], { s: 81.07 + gap, u: 0.5, v: 49.56, ticks: 442 })
          // In the closest run the cars touch while the downstream queue is blocked.
          const during = gap < 6
          if (during) {
            Object.assign(a.match.cars[seat], { s: 83.03, u: -0.74, v: 44.28, side: 1.95 })
            Object.assign(a.match.cars[other], { s: 83.03 + gap, u: 1.335, v: 48.25, side: -0.76 })
          }
          a.match.tick = 442
          a.last = [
            [1, 441, 23],
            [1, 441, 23],
          ]
          p.receive(frame(a))
          let buffered = false,
            touched = false
          for (let n = 443; n <= 567; n += stride) {
            const previous = p.rival.s
            while (a.match.tick < n - 20) {
              const t = a.match.tick + 1
              a.accept(seat, [[t - 440, t, 23]])
              a.accept(other, [[t - 440, t, t >= 448 && t < 503 ? 39 : 23]])
              a.advance(t)
            }
            if (n >= arrive) p.receive(frame(a))
            const m = p.drive(at(n), gas, 18)
            const actual = m.cars[other].s - m.cars[seat].s
            if (n < arrive && p.buffer > 1) buffered = true
            if (m.touch) touched = true
            assert(p.rival.s >= previous - (during && stride === 1 ? 0.08 : 0))
            if (actual <= 6 || m.rub) {
              assert.equal(p.buffer, 0)
              assert(Math.abs(p.rival.s - p.own.s - actual) < 1e-7)
              assert(Math.abs(p.rival.u - p.own.u - (m.cars[other].u - m.cars[seat].u)) < 1e-7)
            } else assert(p.rival.s - p.own.s >= (during ? 5.52 : 6))
          }
          assert(buffered && touched)
          if (during) assert(a.match.touch.tick < arrive)
          assert.equal(p.predicted.touch.tick, a.match.touch.tick)
        }
})

test('a sustained scrub requires known pressure, fades on silence and stops on a disconnect', () => {
  const a = new Authority(road, 0)
  advance(a, 40)
  for (const seat of [0, 1]) {
    const p = new Prediction(road, seat, 0)
    a.match.rub = 0
    p.receive(frame(a))
    p.drive(at(54), gas, 0)
    p.predicted.rub = 1
    assert.equal(p.rubbing, 0)
    a.match.rub = 0.75
    p.receive(frame(a))
    p.drive(at(55), gas, 0)
    assert.equal(p.rubbing, 0.75)
    p.drive(at(75), gas, 0)
    assert(p.rubbing > 0 && p.rubbing < 0.75)
    if (seat) p.loseControl()
    else p.drive(at(90), gas, 0)
    assert.equal(p.rubbing, 0)
  }
})

test('avoid alternating position calls when two noses are level on a jittery link', () => {
  const a = new Authority(road, 0)
  const views = [0, 1].map((seat) => new Prediction(road, seat, 0))
  for (const [gap, shown] of [
    [0.18, 0],
    [-0.24, 0],
    [0.48, 0],
    [0.51, 0.51],
    [0.29, 0.29],
    [0.23, 0],
    [-0.48, 0],
    [-0.51, -0.51],
    [-0.26, -0.26],
    [0.28, 0],
    [1.83, 1.83],
  ]) {
    a.match.cars[0].s = gap
    for (const view of views) {
      view.receive(frame(a))
      view.drive(0, idle, 12)
      assert.equal(view.lead, shown && (view.seat ? -shown : shown))
      assert.equal(view.predicted.cars[0].s - view.predicted.cars[1].s, gap)
    }
  }
})

test('a pedal change can leave right after a held packet without flooding the owner', () => {
  const p = new Prediction(road, 0, 0)
  p.drive(-200, gas, 0)
  const first = p.drain(0)
  assert(first)
  p.drive(at(2), () => ({ ...idle(), brake: true }), 0)
  const braking = p.drain(17)
  assert(braking)
  assert(braking.commands.at(-1)[2] & 32)
  const times = [0, 17]
  for (let i = 3; i <= 1100; i++) {
    if (i % 10 === 0) {
      const a = new Authority(road, 0)
      advance(a, i - 2)
      p.receive(frame(a))
    }
    p.drive(at(i), i % 2 ? gas : turn, 0)
    const batch = p.drain(at(i))
    if (batch) {
      assert(batch.commands.length <= 16)
      times.push(at(i))
    }
  }
  assert(times.length > 280)
  for (const t of times) assert(times.filter((u) => u >= t && u < t + 1000).length <= 35)
})

// Reconstruct the two separate lanes in a delayed, high-refresh brake
// test. Skip the first 26 ticks of downstream traffic, then resume at
// 150 ms of age. The other driver lifted before their frame arrived.
function* lateBrake(seat, stride, left, right) {
  const other = 1 - seat
  const a = new Authority(road, 0),
    p = new Prediction(road, seat, 0)
  Object.assign(a.match.cars[seat], { s: 96, ticks: 418, clean: 2, ...left })
  Object.assign(a.match.cars[other], { s: 96.37, ticks: 418, clean: 2, v: 49.5, ...right })
  a.match.tick = 418
  a.last = [
    [1, 417, 23],
    [1, 417, 23],
  ]
  p.receive(frame(a))
  for (let tick = 418; tick < 486; tick += stride) {
    const before = p.rival.s
    if (tick >= 444) {
      while (a.match.tick < tick - 18) {
        const n = a.match.tick + 1
        a.accept(other, [[n - 416, n, n < 439 ? 39 : 23]])
        a.accept(seat, [[n - 416, n, 23]])
        a.advance(n)
      }
      p.receive(frame(a))
    }
    const m = p.drive(at(tick), gas, 18)
    const driver = m.cars[seat],
      rival = m.cars[other]
    const error = Math.hypot(
      p.rival.s - p.own.s - (rival.s - driver.s),
      p.rival.u - p.own.u - (rival.u - driver.u),
    )
    yield { tick, before, m, p, driver, rival, error }
  }
}

test('a late brake in a separate lane keeps the rival rolling without calling a false pass', () => {
  for (const seat of [0, 1])
    for (const stride of [1, 2, 4]) {
      let corrected = false
      const stream = lateBrake(seat, stride, { u: -3.02, v: 49.1, side: -1.1 }, { u: 2.19, side: -0.9 })
      for (const { tick, before, m, p, error } of stream) {
        assert(p.rival.s >= before - 0.08)
        assert(p.lead * (p.own.s - p.rival.s) >= 0)
        assert.equal(m.touch, null)
        assert.equal(penetration(road, p.own, p.rival), 0)
        assert(error <= 1.55 + 1e-6)
        if (error > 1e-6) {
          assert(tick >= 444 && tick < 454)
          corrected = true
        }
      }
      if (stride === 1) assert(corrected)
    }
})

test('a late brake into a squeeze keeps both views on the exact collision footprints', () => {
  function span(car, side) {
    const yaw = bodyYaw(car)
    return Math.max(...outline.map(({ x, z }) => side * (x * Math.sin(yaw) + z * Math.cos(yaw))))
  }
  for (const seat of [0, 1])
    for (const width of [2.4, 2.85, 3.12, 3.59, 5.04]) {
      const stream = lateBrake(seat, 1, { u: -width / 2, v: 48, side: 1 }, { u: width / 2, side: -1 })
      for (const { m, p, driver, rival, error } of stream) {
        const air = rival.u - driver.u - span(driver, 1) - span(rival, -1)
        if ((Math.abs(rival.s - driver.s) <= 6 && air <= 1) || m.rub) assert(error < 1e-6)
        assert(penetration(road, p.own, p.rival) < 0.002)
      }
    }
})

test('release the first impact tick to the owner without predicting a knock', () => {
  for (const side of [0, 1]) {
    const owner = new Authority(road, 0)
    Object.assign(owner.match.cars[side], { s: 0, u: 0, v: 82 })
    Object.assign(owner.match.cars[1 - side], { s: 5.25, u: 0, v: 40 })
    const pair = [0, 1].map((i) => new Prediction(road, i, 0))
    for (const p of pair) {
      p.drive(-500, gas, 0)
      owner.accept(p.seat, p.drain(0).commands)
    }
    const start = frame(owner)
    for (const p of pair) {
      p.receive(start)
      const m = p.drive(at(2), gas, 0)
      assert.equal(m.touch?.tick, 1)
      assert.equal(p.strike, undefined)
      const batch = p.drain(500 + at(2))
      assert.deepEqual(batch?.commands, [[2, 2, 23]])
      owner.accept(p.seat, batch.commands)
    }
    // Both drivers held the same throttle on the following tick.
    // No extra server timeout is necessary to establish the hit.
    assert.equal(owner.target(at(2)), 1)
    owner.advance(1)
    assert.equal(owner.match.touch.tick, 1)
    for (const p of pair) {
      p.receive(frame(owner))
      p.drive(at(3), turn, 0)
      const cue = p.strike
      assert.equal(cue?.tick, 1)
      assert(p.drain(500 + at(3)).commands.at(-1)[2] !== 23)
      p.receive(frame(owner))
      p.drive(at(4), turn, 0)
      assert.equal(cue, p.strike)
    }
  }
})

test('an impact held up by a network stall plays one soft knock without a delayed visual kick', () => {
  const owner = new Authority(road, 0)
  advance(owner, 80)
  const atHit = 80
  owner.match.touch = { tick: atHit, s: 5, u: -1, strength: 6.97, side: -1, scrub: 1 }
  for (const lag of [90, 180, 300, 458, 576, 614, 1230])
    for (const seat of [0, 1]) {
      const p = new Prediction(road, seat, 0)
      p.receive(frame(owner))
      const time = at(atHit) + lag
      p.drive(time, gas, 0)
      const cue = p.strike
      if (lag > 600) assert.equal(cue, undefined)
      else {
        assert.equal(cue.tick, atHit)
        assert.equal(cue.audioOnly, lag > 250)
        assert(cue.power > 0 && cue.power <= 1)
        if (lag < 200) assert(cue.power > 0.99)
        if (lag > 300) assert(cue.power < 0.5)
      }
      p.receive(frame(owner))
      p.drive(time + 20, gas, 0)
      assert.equal(p.strike, cue)
    }
})

test('losing the link brakes from confirmed throttle, even with an unacknowledged packet in flight', () => {
  const a = new Authority(road, 0)
  a.match.tick = 750
  Object.assign(a.match.cars[1], { s: 338, v: 52, ticks: 750 })
  a.last[1] = [12, 748, 23]
  const p = new Prediction(road, 1, 0, 12)
  p.receive(frame(a))
  p.drive(at(766), gas, 0)
  assert(p.drain(at(766)).commands.length)
  p.loseControl()
  for (let n = 768; n <= 818; n += 2) {
    p.drive(at(n), turn, 4)
    advance(a, n)
    assert.equal(p.predicted.cars[1].s, a.match.cars[1].s)
    assert(!p.drain(at(n)))
    assert.equal(p.cover, 0)
  }
  const s = p.own.s
  p.resume(a.seq(1))
  p.receive(frame(a))
  p.drive(at(820), gas, 4)
  assert(p.own.s > s && p.own.s - s < 1)
  assert.equal(p.cover, 0)
  assert.equal(p.drain(at(820)).commands[0][0], 13)
})

test('a driver pushed down the road while offline returns to the actual pair before the picture comes back', () => {
  const a = new Authority(road, 0)
  // Drive into the first bend, then remove the front driver's controller
  // while the car behind keeps its foot down.
  for (let n = 1; n <= 630; n++) {
    if (n % 4 === 1) for (const i of [0, 1]) a.accept(i, [[n, n, 23]])
    advance(a, n)
  }
  const p = new Prediction(road, 0, 0, a.seq(0))
  p.receive(frame(a))
  p.drive(at(630), gas, 0)
  p.loseControl()
  for (let n = 632; n <= 1034; n += 2) {
    if (n % 4 === 0) a.accept(1, [[n, n, 23]])
    advance(a, n)
    p.drive(at(n), turn, 5)
    assert(!p.drain(at(n)))
  }
  assert(a.match.cars[0].s - p.own.s > 20)
  assert.equal(p.cover, 1)
  p.resume(a.seq(0))
  p.drive(at(1036), gas, 5)
  assert.equal(p.cover, 1)
  p.receive(frame(a))
  p.drive(at(1038), gas, 5)
  assert(!p.coasting)
  assert.equal(p.cover, 1)
  assert(Math.abs(p.own.s - a.match.cars[0].s) < 1)
  assert(!p.strike)
  for (let n = 1040; n <= 1074; n += 2) {
    const s = p.own.s
    a.accept(1, [[n, n, 23]])
    const batch = p.drain(at(n))
    if (batch) a.accept(0, batch.commands)
    advance(a, n - 2)
    p.receive(frame(a))
    p.drive(at(n), gas, 5)
    assert(Math.abs(p.own.s - s) < 1)
    assert(Math.abs(p.own.s - p.predicted.cars[0].s) < 0.1)
  }
  assert.equal(p.cover, 0)
})

test('a sleeping browser can miss both the loss and the recovery without driving from its stale state', () => {
  const a = new Authority(road, 2)
  a.match.tick = 1060
  Object.assign(a.match.cars[1], { s: 852, ticks: 1060, v: 52 })
  const p = new Prediction(road, 1, 2)
  p.receive(frame(a))
  p.drive(at(1060), gas, 0)
  p.loseControl()
  advance(a, 1740)
  p.resume(a.seq(1))
  p.receive(frame(a))
  p.drive(at(1740), gas, 0)
  assert.equal(p.cover, 1)
  assert.equal(p.own.s, a.match.cars[1].s)
  for (let n = 1742; n <= 1770; n += 2) p.drive(at(n), gas, 0)
  assert.equal(p.cover, 0)
})

test('a batched rear axle update cannot move the strike to a later tick on just one screen', () => {
  const a = new Authority(road, 0)
  const p = new Prediction(road, 0, 0)
  const q = new Prediction(road, 1, 0)
  // Same spacing as the delayed 5,334, 5,356, 5,369 tick sequence.
  const event = { tick: 14, s: 3, u: 1, strength: 2.685, side: 1, scrub: 2 }
  advance(a, 14)
  a.match.touch = event
  for (const driver of [p, q]) {
    driver.receive(frame(a))
    driver.drive(at(35), gas, 1)
    assert.equal(driver.strike.tick, 14)
  }
  advance(a, 36)
  a.match.touch = { ...event, tick: 36, strength: 0.257 }
  p.receive(frame(a))
  q.receive(frame(a))
  q.drive(at(74), gas, 1)
  advance(a, 49)
  a.match.touch = { ...event, tick: 49, strength: 0.555 }
  for (const driver of [p, q]) {
    driver.receive(frame(a))
    driver.drive(at(75), gas, 1)
    const strike = driver.strike
    assert.equal(strike.tick, 36)
    assert.equal(strike.strength, 0.257)
    assert.equal(strike.audioOnly, true)
    driver.receive(frame(a))
    driver.drive(at(78), gas, 1)
    assert.equal(driver.strike, strike)
  }
})

test('a stalled socket preserves two different knocks while grouping the trailing axle', () => {
  const a = new Authority(road, 0)
  const p = new Prediction(road, 0, 0)
  const q = new Prediction(road, 1, 0)
  // Same offsets as the 3,116 / 3,139 / 3,162 / 3,179 burst at 30 Hz.
  function send(tick, strength) {
    advance(a, tick)
    a.match.touch = { tick, s: 3, u: 1, strength, side: -1, scrub: 1 }
    for (const d of [p, q]) {
      d.receive(frame(a))
      d.receive(frame(a))
    }
  }
  send(16, 2.84)
  for (const d of [p, q]) {
    d.drive(at(37), gas, 0)
    assert.equal(d.strike.tick, 16)
  }
  send(39, 3.69)
  p.drive(at(50), gas, 0)
  assert.equal(p.strike.tick, 39)
  send(62, 1)
  p.drive(at(72), gas, 0)
  assert.equal(p.strike.tick, 62)
  // The guest got both confirmations in a single frame.
  q.drive(at(93), gas, 0)
  const hard = q.strike
  assert.equal(hard.tick, 39)
  assert.equal(hard.strength, 3.69)
  assert(hard.audioOnly)
  send(79, 0.96)
  q.drive(at(100), gas, 0)
  assert.equal(q.strike, hard)
  q.drive(at(101), gas, 0)
  const soft = q.strike
  assert.equal(soft.tick, 62)
  assert.equal(soft.pan, -p.strike.pan)
  assert(soft.audioOnly)
  for (const d of [p, q]) {
    const last = d.strike
    d.drive(at(114), gas, 0)
    assert.equal(d.strike, last)
    d.drive(at(170), gas, 0)
    assert.equal(d.strike, undefined)
  }
})

test('delayed contact never drains old sounds after an outage', () => {
  const a = new Authority(road, 0)
  for (const seat of [0, 1]) {
    const p = new Prediction(road, seat, 0)
    const start = a.match.tick
    for (let i = 1; i <= 12; i++) {
      const tick = start + i * 21
      advance(a, tick)
      a.match.touch = { tick, s: 3, u: -1, strength: 2, side: 1, scrub: 1 }
      p.receive(frame(a))
    }
    const now = a.match.tick + 45
    p.drive(at(now), gas, 0)
    const last = p.strike
    assert.equal(last.tick, a.match.tick - 21)
    assert(last.audioOnly)
    if (seat === 0) p.loseControl()
    p.drive(at(now + (seat === 0 ? 10 : 29)), gas, 0)
    assert.equal(p.strike, last)
  }
})

// One ordered stall delayed the touch driver's release until tick 288.
// Recreate the two steering sweeps and the two command batches on the demo.
function* sideRelease(seat, stride) {
  const a = new Authority(road, 0)
  const other = 1 - seat
  const p = new Prediction(road, seat, 0, 231)
  const wheel = [0, 0]
  for (let t = 1; t <= 231; t++) {
    for (const s of [0, 1]) {
      const n = t - (s ? 145 : 143)
      const demand = n < 0 || n >= 88 ? 0 : n < 60 ? 1 : -1
      wheel[s] = steeringStep(wheel[s], s ? -demand : demand, a.match.cars[s].v)
      a.last[s] = [t, t, code({ ...gas(), turn: wheel[s] })]
    }
    a.advance(t)
  }
  // Rack positions after the driver releases steering, with throttle held.
  const post = (t, s) => (s ? (t < 234 ? 30 : t === 234 ? 25 : 23) : t === 232 ? 21 : 23)
  p.receive(frame(a))
  p.drive(at(231), gas, 0)
  let self = 231
  for (let tick = 232; tick <= 340; tick += stride) {
    if (tick >= 288 && tick < 288 + stride) {
      p.receive({
        t: 'input',
        r: 0,
        seat: other,
        commands: [232, 233, 234, 235, 260, 280].map((t) => [t, t, post(t, other)]),
      })
    } else if (tick > 288) {
      while (a.match.tick < tick - 20) {
        const t = a.match.tick + 1
        for (const s of [0, 1]) a.last[s] = [t, t, post(t, s)]
        a.advance(t)
      }
      p.receive(frame(a))
    }
    const before = p.rival.u
    const m = p.drive(at(tick), () => keys(post(++self, seat)), 0)
    const d = m.cars[seat],
      r = m.cars[other]
    yield { tick, before, m, p, d, r }
  }
}

test('a stalled steering release returns across an empty lane without a sideways jump', () => {
  for (const seat of [0, 1])
    for (const stride of [1, 2, 4]) {
      let caught = false
      for (const { tick, before, m, p, r, d } of sideRelease(seat, stride)) {
        if (tick < 246) continue
        // The 60 Hz capture moved the blue car 1.33 m in one draw.
        if (seat === 0 && stride === 2) {
          if (tick === 286) assert(Math.abs(r.u - 3.59841) < 0.001)
          if (tick === 288) assert(Math.abs(r.u - 2.26568) < 0.001)
        }
        const correction = p.rival.u - before - (r.side * stride) / 120
        assert(Math.abs(correction) < 0.12 * stride)
        assert.equal(penetration(road, p.own, p.rival), 0)
        assert.equal(m.touch.tick, 195)
        assert(Math.abs(p.own.u - d.u) < 1e-6)
        const offset = Math.abs(p.rival.u - r.u)
        if (offset > 1e-6) {
          assert(tick >= 256 && tick < 301 && offset < 1)
          const clearance =
            Math.abs(p.own.u - p.rival.u) - reach(bodyYaw(p.own), 1) - reach(bodyYaw(p.rival), -1)
          assert(clearance > 1)
          caught = true
        }
      }
      assert(caught)
    }
})
