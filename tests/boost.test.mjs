import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { BOOST_CHARGE, BOOST_DURATION, HZ, idle, pilot, start, tick } from '../src/drive.ts'
import { code, keys } from '../src/replay.ts'
import { steeringStep } from '../src/steering.ts'

const road = (k) => ({
  cal: { data: {} },
  length: 1000,
  at: (s) => ({ k: k(s), grade: 0, bank: 0 }),
})
const straight = road(() => 0)
const bend = road(() => 0.009)
const gas = { ...idle(), gas: true }
const drift = { ...gas, turn: 1, drift: true }
const rolling = () => ({ ...start(), clean: 2, v: 65 })
function run(c, track, input, ticks) {
  for (let i = 0; i < ticks; i++) tick(c, track, input)
  return c
}

test('turn-in earns a head start in either direction, but only the bend can finish the charge', () => {
  for (const sign of [-1, 1]) {
    const entry = road((s) => (s < 24 ? 0 : sign * 0.009))
    const input = { ...drift, turn: sign }
    const c = run(rolling(), entry, input, 20)
    assert.equal(c.charge, 0)
    run(c, entry, input, 20)
    assert(c.s < 24 && c.charge > 0 && c.charge < BOOST_CHARGE)
    const early = { ...c }
    tick(early, entry, gas)
    assert.equal(early.boosts, 0)
    assert.equal(early.charge, 0)
    const late = run(rolling(), entry, { ...input, drift: false }, 40)
    run(late, entry, input, 36)
    run(c, entry, input, 36)
    assert(late.charge < BOOST_CHARGE)
    assert.equal(c.charge, BOOST_CHARGE)
    assert.equal(c.boosts, 0)
    tick(c, entry, gas)
    assert.equal(c.boosts, 1)
  }
})

test('unwinding keeps a full meter for exactly 300 ms and only releasing Drift spends it', () => {
  const c = run(rolling(), bend, drift, 72)
  const hold = { ...gas, drift: true }
  const grace = 0.3 * HZ
  run(c, straight, hold, grace - 1)
  assert(c.turn < 0.05)
  assert.equal(c.charge, BOOST_CHARGE)
  assert.equal(c.boosts, 0)
  const late = { ...c }
  tick(c, straight, gas)
  assert.equal(c.charge, 0)
  assert.equal(c.boost, BOOST_DURATION)
  const coast = { ...c, boost: 0 }
  run(c, straight, gas, HZ)
  run(coast, straight, gas, HZ)
  assert(c.v > coast.v && c.s > coast.s)
  assert.equal(c.boosts, 1)
  tick(late, straight, hold)
  tick(late, straight, gas)
  assert.equal(late.boosts, 0)
  assert.equal(late.charge, 0)
})

test('braking, steering against the bend and linking opposite half-drifts cannot earn a boost', () => {
  const brake = run(rolling(), bend, { ...idle(), turn: 1, brake: true }, 66)
  assert(brake.slip > 0.5)
  assert.equal(brake.charge, 0)
  const wrong = run(rolling(), bend, { ...drift, turn: -1 }, 30)
  assert.equal(wrong.charge, 0)
  const c = run(rolling(), bend, drift, 42)
  assert(c.charge > BOOST_CHARGE / 2 && c.charge < BOOST_CHARGE)
  run(
    c,
    road(() => -0.009),
    { ...drift, turn: -1 },
    42,
  )
  assert.equal(c.hits, 0)
  assert(c.charge > 0 && c.charge < BOOST_CHARGE)
  tick(c, straight, gas)
  assert.equal(c.boosts, 0)
})

test('one continuous bend earns one boost and a switchback opens the next charge', () => {
  const c = run(rolling(), bend, drift, 72)
  tick(c, bend, gas)
  run(c, bend, drift, 160)
  assert(c.s - c.chargedAt > 90)
  assert.equal(c.charge, 0)
  tick(c, bend, gas)
  assert.equal(c.boosts, 1)
  run(
    c,
    road(() => -0.006),
    { ...drift, turn: -1 },
    80,
  )
  assert.equal(c.charge, BOOST_CHARGE)
  tick(c, straight, gas)
  assert.equal(c.boosts, 2)
  assert.equal(c.hits, 0)
})

test('wall contact cancels a held charge, a simultaneous release and an active boost', () => {
  const full = run(rolling(), bend, drift, 72)
  for (const input of [drift, gas]) {
    const c = { ...full, u: 7.6, side: 12 }
    tick(c, straight, input)
    assert.equal(c.hits, 1)
    assert.equal(c.boosts, 0)
    assert.equal(c.charge, 0)
    assert.equal(c.boost, 0)
  }
  tick(full, straight, gas)
  assert(full.boost > 0)
  Object.assign(full, { u: 7.6, side: 12 })
  tick(full, straight, gas)
  assert.equal(full.hits, 1)
  assert.equal(full.boost, 0)
})

test('weaving across the demo bridge costs time and earns no extra boosts', () => {
  const track = course(demo())
  const { s, end } = track.crossings[0]
  const approach = start()
  while (approach.s < s && approach.ticks < 12000) tick(approach, track, pilot(approach, track))
  assert(approach.s >= s)
  const bridge = { ...track, length: end }
  function cross(weave) {
    const c = { ...approach }
    let turn = 0
    for (let i = 0; !c.finish && i < 1200; i++) {
      const steer = weave && i % 180 < 60 ? (i % 360 < 60 ? 1 : -1) : 0
      turn = steeringStep(turn, steer, c.v)
      tick(c, bridge, keys(code({ ...gas, turn, drift: !!steer })))
    }
    assert(c.finish)
    assert.equal(c.hits, approach.hits)
    assert.equal(c.boosts, approach.boosts)
    return c.finish
  }
  assert(cross(false) < cross(true))
})
