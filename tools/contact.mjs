// Deterministic two-seat stress run, including opposite starting lanes.
// All courses and inputs are synthetic. No public calendar is fetched.
import assert from 'node:assert/strict'
import { demo, DAY, iso, rnd } from '../src/calendar.ts'
import { course, dailyTrack } from '../src/course.ts'
import { code, keys } from '../src/replay.ts'
import { bodyYaw, GRID_BACK, pilot } from '../src/drive.ts'
import { grid, pairRail, penetration, stepPair } from '../src/contact.ts'
const count = Number(process.argv[2] ?? 32)
const stats = {
  courses: count,
  ticks: 0,
  touches: 0,
  passes: 0,
  resets: 0,
  maxOverlap: 0,
  outside: 0,
  speed: 0,
  reverse: 0,
  minMargin: Infinity,
  slowest: 0,
}
const t0 = performance.now()
for (let i = 0; i < count; i++) {
  const t = course(
    i === 0
      ? demo()
      : dailyTrack({
          ...demo(),
          start: iso(Date.UTC(2025, 3, 9) + i * DAY),
          counts: Array.from({ length: 365 }, (_, j) =>
            rnd(i * 491 + j * 71) < (i % 17) / 16 ? Math.round(65 * rnd(i * 539 + j * 123) ** 2) : 0,
          ),
          levels: undefined,
        }),
  )
  const m = grid(i),
    twin = grid(i)
  let leader = 0
  const lane = i % 5 === 0 ? 1.9 : i % 5 === 1 ? -1.72 : i % 5 === 2 ? 0.2 : 0.8
  for (let k = 0; k < 27000 && !m.cars.every((c) => c.finish); k++) {
    const inputs = m.cars.map((c, j) => {
      const x = pilot(
        c,
        t,
        lane * (j ? 1 : -1) + (rnd(i * 30171 + j * 51 + Math.floor(k / 377)) - 0.5) * 2.2,
      )
      if (k > 400 && k < 625 && j === 0 && i % 11 === 0) {
        x.brake = true
        x.gas = false
      }
      if (k > 2300 && k < 2431 && j === 1 && i % 6 === 0) x.turn = i % 4 === 0 ? 1 : -1
      if (i % 13 === 0 && k === 3071) x.reset = true
      return keys(code(x))
    })
    stepPair(m, t, inputs)
    stepPair(twin, t, inputs)
    stats.ticks++
    if (m.touch?.tick === m.tick) stats.touches++
    const [a, b] = m.cars
    const diff = a.s - b.s
    if (Math.abs(diff) > 5.4) {
      if (leader && leader !== Math.sign(diff)) stats.passes++
      leader = Math.sign(diff)
    }
    if (!a.finish && !b.finish) {
      const depth = penetration(t, a, b)
      if (depth > 0.001) throw Error('Overlap ' + JSON.stringify({ i, k, depth, a, b }))
      stats.maxOverlap = Math.max(stats.maxOverlap, depth)
    }
    for (const c of m.cars) {
      const edge = Math.abs(c.u) - pairRail(bodyYaw(c), Math.sign(c.u))
      stats.outside = Math.max(stats.outside, edge)
      stats.reverse = Math.min(stats.reverse, c.v)
      stats.speed = Math.max(stats.speed, c.v)
      if (
        !Number.isFinite(c.v + c.s + c.spin + edge + c.side) ||
        edge > 1e-6 ||
        c.v > 87.00001 ||
        c.v < -11.50001 ||
        c.s < GRID_BACK ||
        c.s > t.length
      )
        throw Error('Limits ' + JSON.stringify({ i, k, edge, c }))
    }
  }
  assert.deepEqual(twin, m)
  assert(
    m.cars.every((c) => c.finish),
    'Unfinished ' + i,
  )
  stats.minMargin = Math.min(stats.minMargin, Math.abs(m.cars[0].finish - m.cars[1].finish))
  for (const c of m.cars) {
    stats.slowest = Math.max(stats.slowest, c.finish)
    stats.resets += c.resets
  }
}
console.log(JSON.stringify({ ...stats, seconds: (performance.now() - t0) / 1000 }))
