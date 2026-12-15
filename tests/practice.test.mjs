import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { idle, pilot } from '../src/drive.ts'
import { Recorder, Replay } from '../src/replay.ts'
import { Practice } from '../src/practice.ts'
import { drive } from '../tools/challenge.mjs'

const t = course(demo()),
  r = new Recorder(t)
while (!r.car.finish) r.step(pilot(r.car, t))
const original = new Replay(t, r.save())
test('a practice run forks the exact car, then times the original line to the millisecond', () => {
  const reference = structuredClone(original.samples)
  for (const s of [0, 34, ...t.turns.map((b) => b.s), ...t.crossings.map((b) => b.s), t.length]) {
    const p = new Practice(original, s)
    assert(p.entry <= s && p.exit >= s)
    assert(p.exit - p.entry >= 419.99 && p.exit - p.entry < 421)
    assert.deepEqual(p.driver.car, original.samples[p.tick])
    assert.notEqual(p.driver.car, original.samples[p.tick])
    const snap = { ...p.driver.car }
    while (p.countdown) p.advance(idle())
    assert.deepEqual(p.driver.car, snap)
    for (let i = 0; i < 3000 && p.result === undefined; i++) p.advance(pilot(p.driver.car, t))
    assert.equal(p.result, p.goal)
    assert.equal(p.gap, 0)
    assert.equal(p.progress, 1)
    assert.equal(p.best, p.goal)
    p.reset()
    assert.equal(p.result, undefined)
    assert.deepEqual(p.driver.car, snap)
  }
  assert.deepEqual(original.samples, reference)
})
test('practice can resume a charged drift from a pre-update lap without losing the boost', () => {
  const brakeOnly = (c) => ({ ...pilot(c, t), drift: false })
  const source = new Replay(t, drive(t, 0, brakeOnly, 5))
  const full = source.samples.find((c) => c.charge > 0.56)
  const p = new Practice(source, full.s + 211)
  assert(p.driver.car.charge > 0.56)
  while (p.countdown) p.advance(idle())
  for (let i = 0; i < 200 && !p.driver.car.boost; i++) p.advance(brakeOnly(p.driver.car))
  assert(p.driver.car.boost > 0)
  assert.deepEqual(p.driver.car, source.samples[p.driver.car.ticks])
})

test('a stationary practice attempt expires and recovery restarts only the section', () => {
  const p = new Practice(original, 0)
  for (let i = 0; i < 5000; i++) p.advance(idle())
  assert(p.timedOut)
  assert.equal(p.result, undefined)
  p.reset()
  for (let i = 0; i < 400; i++) p.advance({ ...idle(), gas: true })
  assert(p.driver.car.s > 0)
  p.advance({ ...idle(), reset: true })
  assert.equal(p.driver.car.s, 0)
  assert.equal(p.attempts, 3)
  assert.equal(p.progress, 0)
})
