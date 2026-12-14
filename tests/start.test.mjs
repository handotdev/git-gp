import assert from 'node:assert/strict'
import { test } from 'node:test'
import { demo } from '../src/calendar.ts'
import { course, LIMIT } from '../src/course.ts'
import { bodyYaw, GRID_BACK, HZ, idle, pilot, REVERSE_SPEED, start, tick } from '../src/drive.ts'
import { gridPhase, GO, startLights } from '../src/grid.ts'
import { binary, code, event, pack, Recorder, Replay, unpack } from '../src/replay.ts'
import { sectors } from '../src/splits.ts'
import { remoteCar } from '../src/live.ts'
import { validFrame } from '../server/rooms.mjs'

const t = course(demo())
const brake = { ...idle(), brake: true }
const gas = { ...idle(), gas: true }
function steps(c, input, n) {
  for (let i = 0; i < n; i++) tick(c, t, input)
}
test('all five lamps build individually, hold for a variable time and dim together to zero', () => {
  const signal = new Float32Array(5)
  for (const seconds of [9.3, 10.187, 11.1]) {
    let previous = 0
    for (let i = 0; i < 1400; i++) {
      const phase = gridPhase(i / HZ, seconds)
      assert(phase >= previous)
      assert.equal(phase === GO, i / HZ >= seconds)
      previous = phase
    }
    for (let n = 0; n <= 5; n++) {
      startLights(gridPhase(5.25 + 0.49 * n, seconds), signal)
      assert.deepEqual(
        Array.from(signal),
        Array.from({ length: 5 }, (_, i) => Number(i < n)),
      )
    }
    let old = 1
    for (let i = 0; i <= 72; i++) {
      startLights(gridPhase(seconds - 0.72 + i / 100, seconds), signal)
      assert(signal.every((v) => v === signal[0]))
      if (i === 0) assert.equal(signal[0], 1)
      else assert(signal[0] < old)
      if (i === 36) assert.equal(signal[0], 0.5)
      old = signal[0]
    }
    assert.equal(old, 0)
  }
})

test('braking from speed stops the car before engaging reverse. Gas takes it forward again', () => {
  const c = start()
  steps(c, gas, HZ * 3)
  assert(c.v > 40)
  const before = c.s
  while (c.v > 0 && c.ticks < 1200) tick(c, t, brake)
  assert.equal(c.v, 0)
  assert(c.s > before)
  const stop = c.s
  steps(c, brake, 20)
  assert.equal(c.s, stop)
  steps(c, brake, HZ * 2)
  assert(c.s < stop - 10 && c.v === -REVERSE_SPEED)
  const reverse = c.s
  steps(c, gas, HZ)
  assert(c.v > 6)
  steps(c, gas, HZ)
  assert(c.s > reverse)
  assert.equal(c.boosts, 0)
})

test('backing off the grid is bounded, steers with the rear axle and cannot flip the camera', () => {
  for (const turn of [-1, 1]) {
    const c = start()
    steps(c, { ...brake, turn }, HZ + 15)
    assert(c.v < -4 && c.s < -1 && c.dist < 0)
    assert(c.u * turn > 0 && bodyYaw(c) * turn < 0)
    steps(c, idle(), HZ * 2)
    assert.equal(c.v, 0)
    for (let i = 0; i < 10 * HZ; i++) {
      tick(c, t, { ...brake, turn })
      assert(Math.abs(c.u) <= LIMIT && c.s >= GRID_BACK && c.v >= -REVERSE_SPEED)
      assert(Math.abs(bodyYaw(c)) < Math.PI / 2)
    }
    assert.equal(c.s, GRID_BACK)
    assert.equal(c.v, 0)
    assert.equal(c.finish, 0)
    steps(c, gas, 4 * HZ)
    assert(c.s > 0)
  }
})

test('reversing over a checkpoint cannot make recovery a shortcut. Splits still count the whole race', () => {
  const rec = new Recorder(t)
  const car = rec.car
  while (car.s < 205 && car.ticks < 2000) rec.step(gas)
  while (car.v > 0 && car.ticks < 3000) rec.step(brake)
  const beam = car.safe
  assert(beam > 90)
  while (car.s >= beam && car.ticks < 5000) rec.step(brake)
  assert(car.safe < car.s && car.s < beam)
  const before = { ...car }
  rec.step({ ...idle(), reset: true })
  assert.equal(car.s, before.safe)
  assert.equal(car.v, 0)
  while (!car.finish && car.ticks < 18000) rec.step(pilot(car, t))
  const cup = event([t.cal.data])
  cup.a.push(rec.save())
  const [race] = unpack(pack(cup)).a
  assert.equal(race.reverse, true)
  const replay = new Replay(t, race)
  assert.deepEqual(replay.result, car)
  assert.deepEqual(replay.samples[before.ticks], before)
  assert(replay.timeAt(beam) < (before.ticks * 1000) / HZ)
  assert.equal(
    sectors(replay).parts.reduce((sum, part) => sum + part.own, 0),
    car.finish,
  )
})

test('pre-reverse .gp replays can still hold the brake for seconds without rolling back', () => {
  const rec = new Recorder(t)
  const delay = 3 * HZ
  for (let i = 0; i < delay; i++) rec.step(idle())
  while (!rec.car.finish && rec.car.ticks < 16000) rec.step(pilot(rec.car, t))
  const oldInputs = rec.inputs.slice(0, rec.car.ticks)
  oldInputs.fill(code(brake), 0, delay)
  const old = new Replay(t, { ms: rec.car.finish, keys: binary(oldInputs) })
  assert.equal(old.at(2500).s, 0)
  assert.equal(old.result.finish, rec.car.finish)
})

test('the live relay interpolates reverse motion and limits extrapolation at the back of the grid', () => {
  const a = [-5, 0, 0, -10, 0, 0, -5, 1350]
  const b = [-5.5, 0, 0, -10, 0, 0, -5.5, 1400]
  assert(validFrame(a) && validFrame(b))
  assert.equal(remoteCar(a, b, 1375, t).s, -5.25)
  assert.equal(remoteCar(a, b, 1500, t).s, -6.5)
  const last = [GRID_BACK, 0, 0, -REVERSE_SPEED, 0, 0, -36, 4900]
  assert(validFrame(last))
  assert.equal(remoteCar(last, last, 5300, t).s, GRID_BACK)
  assert(!validFrame([GRID_BACK - 1, ...last.slice(1)]))
  assert(!validFrame([...last.slice(0, 3), -REVERSE_SPEED - 1, ...last.slice(4)]))
})
