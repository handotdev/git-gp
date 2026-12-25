import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { bodyYaw, GRID_BACK, idle, railLimit } from '../src/drive.ts'
import { energy, grid, stepPair, penetration, pairRail } from '../src/contact.ts'
const road = course(demo())
const gas = { ...idle(), gas: true },
  free = [idle(), idle()]
const set = (a, b) => {
  const m = grid()
  Object.assign(m.cars[0], { u: 0 }, a)
  Object.assign(m.cars[1], { u: 0 }, b)
  return m
}
function legal(m) {
  const [a, b] = m.cars
  if (!a.finish && !b.finish) assert(penetration(road, a, b) < 0.0002)
  for (const c of m.cars) {
    assert(Number.isFinite(c.s + c.v + c.u + bodyYaw(c) + c.spin))
    assert(Math.abs(c.u) <= railLimit(bodyYaw(c)) + 0.00001)
    assert(c.s >= GRID_BACK)
    assert(Math.abs(c.u) <= pairRail(bodyYaw(c), Math.sign(c.u)) + 1e-6)
    assert(c.v <= 87 && c.v >= -11.5)
  }
}
function forward(m, steps = 1, inputs = free) {
  for (let i = 0; i < steps; i++) {
    stepPair(m, road, inputs)
    legal(m)
  }
}
test('a pass with two centimetres of air is identical to two uncoupled lines', () => {
  const m = set({ s: 0, v: 72, u: -1.16 }, { s: 8, v: 50, u: 1.16 })
  const clean = structuredClone(m)
  for (let i = 0; i < 88; i++) {
    forward(m)
    stepPair(clean, road, free, false)
  }
  assert.deepEqual(m, clean)
  assert(m.cars[0].s > m.cars[1].s + 5)
  assert.equal(m.touch, null)
})
test('a brush changes both lateral velocities without a rail hit or lost boost', () => {
  const m = set({ s: 0, v: 61, side: 2, boost: 0.6 }, { s: 0, u: 2.35, v: 60 })
  const solo = structuredClone(m)
  stepPair(solo, road, free, false)
  forward(m)
  assert(m.touch?.strength > 0 && m.touch.strength < 2)
  assert(m.cars[0].side < solo.cars[0].side)
  assert(m.cars[1].side > solo.cars[1].side)
  assert(m.cars[0].boost > 0.5)
  assert(m.cars.every((c) => !c.hits && !c.hit))
  forward(m, 50, [
    { ...gas, turn: -1 },
    { ...gas, turn: 1 },
  ])
  assert(m.cars[1].u - m.cars[0].u > 3)
})
test('rear contact removes closing speed and moves both paths, invariant to seat order', () => {
  for (const [v1, v2, gap] of [
    [82, 40, 5.25],
    [87, -11, 5.32],
    [87, 0, 5.83],
    [0, -11.5, 5.26],
  ]) {
    const m = set({ v: v1 }, { v: v2, s: gap })
    const flip = structuredClone(m)
    flip.cars.reverse()
    const solo = structuredClone(m)
    stepPair(solo, road, free, false)
    forward(m)
    forward(flip)
    assert(m.touch?.strength > 2)
    const [a, b] = m.cars
    assert(a.v < b.v && a.v < solo.cars[0].v && b.v > solo.cars[1].v)
    assert(energy(a) + energy(b) < energy(solo.cars[0]) + energy(solo.cars[1]))
    for (let i = 0; i < 2; i++)
      for (const k of ['s', 'v', 'side', 'spin', 'u'])
        assert(Math.abs(flip.cars[1 - i][k] - m.cars[i][k]) < 1e-7)
    forward(m, 55)
    assert(a.s < b.s - 5)
  }
})
test('off-axis blows turn the cars, with mirrored spin and no heading snap', () => {
  const hits = [-1, 1].map((sign) => {
    const m = set({ v: 70 }, { s: 5.23, v: 55, u: 1.35 * sign })
    forward(m)
    assert(Math.abs(m.cars[1].spin) > 1)
    assert(Math.abs(bodyYaw(m.cars[1])) < 0.01)
    const steer = structuredClone(m)
    forward(m, 30, [gas, gas])
    forward(steer, 30, [gas, { ...gas, turn: -sign }])
    assert(sign * bodyYaw(m.cars[1]) > 0.03)
    assert(sign * bodyYaw(steer.cars[1]) < sign * bodyYaw(m.cars[1]))
    return m
  })
  assert(Math.abs(hits[0].cars[1].spin + hits[1].cars[1].spin) < 0.02)
})
test('continuous side load against the barrier stays legal and can be released', () => {
  for (const sign of [-1, 1]) {
    const m = set({ v: 62, u: sign * 5.26, side: sign * 3 }, { v: 62, u: sign * 7.65 })
    forward(m, 240, [
      { ...gas, turn: sign },
      { ...gas, turn: sign },
    ])
    assert(m.touch)
    assert(m.cars.every((c) => c.v < 72 && c.v > 10))
    forward(m, 96, [{ ...gas, turn: -sign }, gas])
    assert(m.cars.every((c) => c.s > 60))
    assert(Math.abs(m.cars[0].u - m.cars[1].u) > 2.4)
  }
})
test('two recoveries cannot share a checkpoint or jump ahead in reverse', () => {
  for (const both of [true, false]) {
    const m = set({ s: 126, v: 51, safe: 90 }, { s: 90, v: 0, safe: 90 })
    forward(m, 1, [
      { ...idle(), reset: true },
      { ...idle(), reset: both },
    ])
    assert(!m.touch)
    assert(m.cars[0].s <= 90)
    assert(Math.abs(m.cars[0].u - m.cars[1].u) > 3)
    forward(m, 60, [gas, gas])
  }
})
test('a nudge counts once, a 37 ms photo finish and a dead heat use sub-tick times', () => {
  const s = road.length
  const nudge = set({ s: s - 5.32, v: 71 }, { s: s - 0.035, v: 0 })
  forward(nudge)
  assert(nudge.touch && nudge.cars[1].finish)
  const first = nudge.cars[1].finish
  forward(nudge, 80)
  assert.equal(nudge.cars[1].finish, first)
  assert(nudge.cars[0].finish > first)
  for (const gap of [0, 0.037]) {
    const m = set({ s: s - 1.3, v: 62, u: -2 }, { s: s - 1.3 - gap * 62, v: 62, u: 2 })
    m.tick = 9000
    m.cars.forEach((c) => {
      c.ticks = m.tick
    })
    forward(m, 18)
    assert.equal(m.cars[1].finish - m.cars[0].finish, Math.round(gap * 1000))
  }
})

test('a front wing can tuck past the rear wing before touching a tyre', () => {
  for (const sign of [-1, 1]) {
    const m = set({ v: 63 }, { s: 5.34, v: 60, u: sign * 2.18 })
    const freeRun = structuredClone(m)
    forward(m, 23)
    for (let i = 0; i < 23; i++) stepPair(freeRun, road, free, false)
    // Bounding boxes already overlap. The tapered wings still clear.
    assert(m.cars[1].s - m.cars[0].s < 4.8)
    assert.deepEqual(m, freeRun)
    forward(m, 16)
    assert(m.touch && sign * m.touch.side > 0.8)
    assert(m.touch.strength < 0.6)
    assert(m.cars[1].side * sign > 0 && m.cars[0].side * sign < 0)
  }
})

test('a backwards shove into the apron corner cannot pivot the tail through the rail', () => {
  for (const s of [-1, 1]) {
    const m = set(
      {
        s: GRID_BACK,
        u: s * 7.46,
        v: -1.38,
        turn: s * 0.55,
        side: s * 0.124,
        slip: -s * 0.067,
        spin: -s * 0.25,
      },
      {
        s: GRID_BACK + 2,
        u: s * 4.67,
        v: 39.52,
        turn: -s * 0.081,
        side: s * 18.53,
        slip: -s * 0.474,
        spin: -s * 1.11,
      },
    )
    assert.equal(penetration(road, ...m.cars), 0)
    forward(m, 4)
    const angle = bodyYaw(m.cars[0])
    forward(m)
    assert.equal(m.touch?.tick, 5)
    assert(Math.abs(bodyYaw(m.cars[0]) - angle) < 0.001)
    forward(m, 75)
    forward(m, 150, [{ ...gas, turn: -s }, gas])
    assert(m.cars[0].s > GRID_BACK + 8)
  }
})
