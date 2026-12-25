// Close-range fixtures that pilots rarely visit. Start with non-overlapping
// cars, invert the seats and integrate the same turn with and without contact.
import assert from 'node:assert/strict'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { bodyYaw, railLimit, GRID_BACK, idle } from '../src/drive.ts'
import { energy, grid, pairRail, penetration, stepPair } from '../src/contact.ts'

const t = course(demo())
const count = Number(process.argv[2] ?? 150000)
let seed = 23293
const draw = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
const sign = () => (draw() > 0.5 ? -1 : 1)
const rand = (a, b) => a + draw() * (b - a)
const stats = {
  attempts: count,
  accepted: 0,
  states: 0,
  hits: 0,
  maxPenetration: 0,
  maxOutside: 0,
  maxExcessEnergy: 0,
  swapError: 0,
}

for (let i = 0; i < count; i++) {
  const m = grid(),
    [a, b] = m.cars
  const s =
    i % 9 === 0 ? GRID_BACK : i % 9 === 1 ? 0 : i % 9 === 2 ? t.length - 12 : rand(80, t.length - 20)
  const direction = sign()
  for (const c of m.cars) {
    c.v = draw() < 0.22 ? rand(-11.5, 0) : rand(1, 87)
    c.s = s + (c === a ? 0 : rand(0, 7))
    c.side = sign() * Math.min(Math.abs(c.v) * 0.65, rand(0, 23))
    c.spin = sign() * rand(0, 2)
    c.turn = rand(-1, 1)
    c.clean = 1.051
    c.slip = rand(-0.5, 0.5)
    const edge = railLimit(bodyYaw(c))
    c.u = direction * rand(0, edge)
    if (i % 4 === 0) c.u = direction * (edge - (c === a ? rand(2.6, 4.5) : rand(0, 0.05)))
  }
  if (penetration(t, a, b) > 0) continue
  stats.accepted++
  const input = [idle(), idle()]
  if (i % 3)
    for (const x of input) {
      x.turn = sign()
      x.gas = true
    }
  const twin = structuredClone(m)
  twin.cars.reverse()
  for (let k = 0; k < 14; k++) {
    // Only this tick's impulse may differ. The projected tyre and motor
    // work on a later path would make total energy comparisons meaningless.
    const free = { ...m, cars: [{ ...a }, { ...b }] }
    stepPair(free, t, input, false)
    stepPair(m, t, input)
    stepPair(twin, t, [input[1], input[0]])
    stats.states++
    if (m.touch?.tick === m.tick) stats.hits++
    if (a.finish || b.finish) break
    stats.maxExcessEnergy = Math.max(
      stats.maxExcessEnergy,
      energy(a) + energy(b) - energy(free.cars[0]) - energy(free.cars[1]),
    )
    stats.maxPenetration = Math.max(stats.maxPenetration, penetration(t, a, b))
    for (const [seat, c] of m.cars.entries()) {
      const mirror = twin.cars[1 - seat]
      stats.swapError = Math.max(stats.swapError, Math.hypot(c.s - mirror.s, c.u - mirror.u))
      stats.maxOutside = Math.max(stats.maxOutside, Math.abs(c.u) - pairRail(bodyYaw(c), Math.sign(c.u)))
      assert(
        c.s >= GRID_BACK &&
          Number.isFinite(c.s + c.u + c.v + c.spin) &&
          c.v >= -11.50001 &&
          c.v <= 87.00001,
        'invalid state at ' + i,
      )
    }
    assert(
      stats.maxPenetration < 0.0002 &&
        stats.maxOutside < 1e-6 &&
        stats.swapError < 1e-5 &&
        stats.maxExcessEnergy < 1e-7,
      'constraint failed at ' + i + ' tick ' + k + ': ' + JSON.stringify(stats),
    )
  }
}
console.log(JSON.stringify(stats))
