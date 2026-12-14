import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readPad } from '../src/gamepad.ts'
import { idle } from '../src/drive.ts'
import { code, keys } from '../src/replay.ts'
const make = (x = 0, held = []) => ({
  axes: [x],
  buttons: Array.from({ length: 16 }, (_, n) => ({ value: +held.includes(n), pressed: held.includes(n) })),
})
test('the standard gamepad has a centre dead zone and one-shot buttons', () => {
  assert.deepEqual(readPad(make(0.08), 0).controls, idle())
  const pad = make(-1, [0, 1, 2, 3, 7, 9])
  const first = readPad(pad, 0)
  assert.deepEqual(first.controls, { turn: -1, gas: true, brake: false, drift: true, reset: true })
  assert(first.restart && first.camera && first.pause)
  const continued = readPad(pad, first.mask)
  assert(!continued.controls.reset && !continued.camera && !continued.pause && !continued.restart)
  assert(continued.controls.gas && continued.controls.drift)
  assert.equal(readPad(make(-0.3, [15]), 0).controls.turn, 1)
})
test('gamepad steering is monotone and round-trips at every recorded level', () => {
  let prev = -1
  const levels = new Set()
  for (let i = -500; i <= 500; i++) {
    const v = readPad(make(i / 500), 0)
    const control = keys(code(v.controls))
    assert(control.turn >= prev)
    prev = control.turn
    levels.add(prev)
    assert.equal(code(v.controls), code(control))
  }
  assert.equal(levels.size, 15)
})
