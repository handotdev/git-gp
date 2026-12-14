import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { bodyYaw, railLimit, start, idle, tick } from '../src/drive.ts'
import { Replay, unpack } from '../src/replay.ts'
const flat = { at: () => ({ k: 0, bank: 0, grade: 0 }), cal: { data: demo() }, length: 8000 }
const degrees = 180 / Math.PI
function hit(side, v = 62) {
  const c = { ...start(), v, side, s: 200, clean: 0.1 }
  const initial = bodyYaw(c)
  c.u = Math.sign(side) * (railLimit(initial) - 0.0001)
  tick(c, flat, idle())
  assert.equal(c.hits, 1)
  assert(Math.abs(bodyYaw(c) - initial) * degrees < 1)
  assert(Math.abs(c.u) <= railLimit(bodyYaw(c)) + 1e-7)
  return c
}
test('a glancing brush conserves tangent speed. Impact point drives angular momentum without a heading snap', () => {
  const graze = hit(0.5)
  assert(graze.v > 61 && Math.abs(graze.side) < 0.1)
  const turn = hit(12),
    heavy = hit(32)
  assert(turn.v < graze.v && heavy.v < turn.v - 20)
  assert(turn.spin < 0 && turn.impact > graze.impact && turn.impact < heavy.impact)
  assert(turn.contact > 1.5)
  let prev = bodyYaw(turn)
  for (let i = 0; i < 160; i++) {
    tick(turn, flat, idle())
    assert(Math.abs(bodyYaw(turn) - prev) * degrees < 2.1)
    assert(Math.abs(turn.u) <= railLimit(bodyYaw(turn)) + 1e-7)
    prev = bodyYaw(turn)
  }
  assert(turn.u > 6 && Math.abs(turn.spin) < 0.01)
})

test('both walls respond symmetrically and a tail-first impact turns the opposite end', () => {
  const a = hit(12),
    b = hit(-12)
  const reverse = hit(3, -11)
  assert(reverse.spin > 0 && reverse.contact < 0 && reverse.v < 0)
  for (let i = 0; i < 200; i++) {
    assert(a.u === -b.u && a.side === -b.side && a.spin === -b.spin && a.v === b.v)
    tick(a, flat, idle())
    tick(b, flat, idle())
  }
})

test('leaning on a rail keeps scrubbing. Countersteering releases it without another kick', () => {
  const c = hit(3)
  for (let i = 0; i < 420; i++) tick(c, flat, { ...idle(), turn: 1, gas: true })
  assert.equal(c.hits, 1)
  assert(c.v < 48 && c.v > 16 && c.u > 7.5)
  for (let i = 0; i < 90; i++) tick(c, flat, { ...idle(), turn: -1, gas: true })
  assert(c.u < 4 && c.side < 0 && c.hit <= 0)
})

test('legacy v3 wall recording retains every correction and the original finish', () => {
  const tape = unpack(readFileSync('tests/fixtures/rail-v3.gp', 'utf8').trim())
  const replay = new Replay(course(tape.tracks[0]), tape.a[0])
  assert.equal(tape.a[0].handling, 3)
  assert.equal(replay.result.finish, 104859)
  assert(replay.result.hits > 10)
})
