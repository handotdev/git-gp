import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validFrame } from '../server/rooms.mjs'
import { remoteCar, LiveTiming } from '../src/live.ts'
import { iso, DAY, demo, rnd } from '../src/calendar.ts'
import { course, LIMIT } from '../src/course.ts'
import { Recorder } from '../src/replay.ts'
import { HZ, pilot } from '../src/drive.ts'

test('both drivers see opposite splits at the same position, even after braking or recovery', () => {
  const a = new LiveTiming(),
    b = new LiveTiming()
  const add = (seat, s, time) => {
    a.record(seat, s, time)
    b.record(1 - seat, s, time)
  }
  const check = (x, y, ms, delta) => {
    assert.equal(a.gap(x, y, ms), delta)
    assert.equal(Math.abs(a.gap(x, y, ms) + b.gap(y, x, ms)), 0)
  }
  check(0, 0, 0, 0)
  check(-2, -5, 1000, 0)
  add(1, 19, 1500)
  add(1, 75, 3000)
  check(-24, 75, 3000, 3000)
  add(1, 110, 3600)
  add(1, 135, 4500)
  check(92.5, 135, 4500, 1200)
  // The opponent recovers to 90 m. Passing 110 m again cannot rewrite
  // its first crossing, or change which driver is ahead.
  add(1, 90, 4800)
  add(1, 110, 6200)
  check(110, 120, 6500, 2900)
  add(0, 125, 6800)
  add(0, 155, 7300)
  check(155, 140, 7300, -250)
  // A close pass between two 20 Hz packets.
  check(158, 156.5, 7350, -25)
  check(158, 158, 7350, 0)
})

test('live gaps use the actual recrossing after a pause, recovery or reverse', () => {
  const timing = new LiveTiming()
  for (const point of [
    [-10, 3200],
    [-1, 4600],
    [1, 4700],
    [100, 8300],
    [100, 9000],
    [102, 9100],
    [91, 10300],
    [101, 11000],
  ])
    timing.record(0, ...point)
  // An exact record retains its first passage. One metre further
  // includes the pause, even when we are between network packets.
  assert.equal(timing.gap(104, -1, 11150), -11150)
  assert.equal(timing.gap(104, 0.5, 11150), 4675 - 11150)
  assert.equal(timing.gap(104, 100, 11150), 8300 - 11150)
  assert.equal(timing.gap(104, 101, 11150), 9050 - 11150)
  assert.equal(timing.gap(104, 102, 11150), 9100 - 11150)
  assert.equal(timing.gap(104, 103, 11150), -50)
  timing.record(0, 104, 11150)
  timing.record(0, 700, 11149)
  assert.equal(timing.gap(105, 103, 11200), -100)
})

test('live packets stay valid during a high-speed slide into the outside rail', () => {
  // A full race from a standing start. The driver deliberately turns
  // away from the apex at high speed in the tightest bends.
  const i = 9
  const t = course({
    ...demo(),
    start: iso(Date.UTC(2022, 4, 1) + DAY * i),
    counts: Array.from({ length: 365 }, (_, j) =>
      rnd(i * 1196 + j * 211) < rnd(i * 491) ? Math.floor(100 * rnd(i * 471 + j * 8) ** 3) : 0,
    ),
  })
  const r = new Recorder(t),
    c = r.car
  let previous,
    peak = 0
  while (!c.finish && c.ticks < 18000) {
    const input = pilot(c, t)
    input.gas = true
    input.brake = false
    const k = t.at(c.s + c.v * 0.25).k
    if (Math.abs(k) > 0.011) {
      input.turn = -Math.sign(k)
      input.drift = true
    }
    r.step(input)
    peak = Math.max(peak, Math.abs(c.side))
    const ms = (c.ticks * 1000) / HZ
    const f = [c.s, c.u, c.side, c.v, c.slip, c.turn, c.dist, ms, c.yawOffset].map(
      (n) => Math.round(n * 1000) / 1000,
    )
    assert(validFrame(f))
    const car = remoteCar(previous ?? f, f, ms + 145, t)
    assert(Math.abs(car.u) <= LIMIT)
    assert(car.s >= 0 && car.s <= t.length)
    if (c.ticks % 6 === 0) previous = f
  }
  // The projected front wing now contacts the wall before the centre
  // reaches the old limit. This test still exceeds 180 km/h sideways.
  assert(peak > 50 && c.hits >= 5 && c.finish > 0)
  assert(validFrame([600, 7, 62, 78, 0.9, 1, 608, 11000, -0.7]))
})

test('a delayed opponent stays inside the rails and snaps back on recovery', () => {
  const t = course(demo())
  const a = [625, 0, 0, 68, 0, 0, 629, 13000]
  const b = [628, 1, 20, 66, 0.5, 1, 632, 13050]
  const mid = remoteCar(a, b, 13025, t)
  assert.equal(mid.s, 626.5)
  assert.equal(mid.u, 0.5)
  const recovered = [540, 0, 0, 14, 0, 0, 632, 13058]
  assert.equal(remoteCar(b, recovered, 13054, t).s, 540)
  const reversing = [622, 1, 2, -10, 0, 1, 626, 15300]
  const stopped = [540, 0, 0, 0, 0, 0, 626, 15350]
  assert.equal(remoteCar(reversing, stopped, 15325, t).s, 540)
  const behind = [-28, 1, 0, -11, 0, 0, -28, 3300]
  const grid = [0, 0, 0, 0, 0, 0, -28, 3350]
  assert.equal(remoteCar(behind, grid, 3325, t).s, 0)
  const last = [t.length - 1, -7, -62, 78, -0.9, -1, t.length, 74500]
  const end = remoteCar(last, last, 74900, t)
  assert.equal(end.s, t.length)
  assert.equal(end.u, -LIMIT)
  assert(validFrame(last))
  for (const packet of [
    null,
    [],
    last.slice(1),
    [...last, 3],
    [...last, 1, 0],
    [0, 0, Infinity, 0, 0, 0, 0, 0],
    [0, 0, 90, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 600001],
  ]) {
    assert.equal(validFrame(packet), false)
  }
})
