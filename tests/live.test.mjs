import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validFrame } from '../server/rooms.mjs'
import { remoteCar } from '../src/live.ts'
import { iso, DAY, demo, rnd } from '../src/calendar.ts'
import { course, LIMIT } from '../src/course.ts'
import { Recorder } from '../src/replay.ts'
import { HZ, pilot } from '../src/drive.ts'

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
    const f = [c.s, c.u, c.side, c.v, c.slip, c.turn, c.dist, ms].map((n) => Math.round(n * 1000) / 1000)
    assert(validFrame(f))
    const car = remoteCar(previous ?? f, f, ms + 145, t)
    assert(Math.abs(car.u) <= LIMIT)
    assert(car.s >= 0 && car.s <= t.length)
    if (c.ticks % 6 === 0) previous = f
  }
  assert(peak > 55 && c.finish > 0)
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
    [...last, 1],
    [0, 0, Infinity, 0, 0, 0, 0, 0],
    [0, 0, 90, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 600001],
  ]) {
    assert.equal(validFrame(packet), false)
  }
})
