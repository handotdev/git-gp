import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Prediction, RaceClock } from '../src/prediction.ts'
import { Authority, TICK_MS, controls, NEUTRAL } from '../src/race.ts'
import { course } from '../src/course.ts'
import { demo } from '../src/calendar.ts'
import { idle } from '../src/drive.ts'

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
