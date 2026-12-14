import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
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

test('tires hold a stopped car on a bank after braking in either direction', () => {
  const bank = t.knots.reduce((a, b) => (Math.abs(a.bank) > Math.abs(b.bank) ? a : b))
  assert(Math.abs(bank.bank) > 0.1)
  for (const v of [0, 8, -7]) {
    const c = { ...start(), v, s: bank.s, u: 1.5, side: 0.45 }
    if (v > 0) while (c.v > 0 && c.ticks < HZ) tick(c, t, brake)
    else steps(c, idle(), HZ)
    assert.equal(c.v, 0)
    const { s, u } = c
    steps(c, { ...idle(), turn: -1 }, HZ * 18)
    assert.deepEqual([c.s, c.u, c.side, c.v, c.hits], [s, u, 0, 0, 0])
  }
})

test('braking and backing up beside either kerb never pull the car into the middle of the road', () => {
  for (const u of [-7.3, -5.9, 0, 5.9, 7.3]) {
    const c = { ...start(), v: 28, u }
    const straight = { ...t, at: () => ({ k: 0, bank: 0, grade: 0 }) }
    for (let i = 0; i < HZ * 10; i++) {
      tick(c, straight, brake)
      assert.equal(c.u, u)
      assert.equal(c.side, 0)
      assert.equal(c.resets, 0)
    }
    assert.equal(c.s, GRID_BACK)
    assert.equal(c.v, 0)
    assert.equal(c.hits, 0)
  }
})

test('a straight reverse holds the chosen line on a bank and steering still works', () => {
  const bank = t.knots.reduce((a, b) => (Math.abs(a.bank) > Math.abs(b.bank) ? a : b))
  for (const turn of [-1, 1]) {
    const c = { ...start(), s: bank.s, u: -6.8 * turn }
    steps(c, brake, HZ * 6)
    assert(c.s < bank.s - 50)
    assert.equal(c.u, -6.8 * turn)
    steps(c, { ...brake, turn }, HZ)
    assert(c.u * turn > -5)
  }
})

test('braking at an angle keeps the nose still in neutral, then backs along the same line', () => {
  for (const turn of [-1, 1]) {
    const c = { ...start(), v: 20, side: 4 * turn, turn }
    while (c.v > 0 && c.ticks < HZ) {
      const angle = bodyYaw(c)
      tick(c, t, { ...brake, turn })
      assert(Math.abs(bodyYaw(c) - angle) < 0.025)
    }
    assert.equal(c.v, 0)
    const angle = bodyYaw(c)
    const { s, u } = c
    assert(angle * turn > 0.2)
    steps(c, brake, 20)
    assert.deepEqual([c.s, c.u, bodyYaw(c)], [s, u, angle])
    steps(c, brake, 30)
    assert(c.v < 0 && c.s < s && (c.u - u) * turn < 0)
    assert(bodyYaw(c) * turn > 0.2)
  }
})

test('turning into the end of the grid keeps the parked pose, including in a replay', () => {
  const driver = new Recorder(t)
  const c = driver.car
  for (let i = 0; i < 760; i++) driver.step({ ...brake, turn: i >= 410 ? 1 : 0 })
  assert.equal(c.s, GRID_BACK)
  assert.equal(c.v, 0)
  assert(c.u > 0.5 && bodyYaw(c) < -0.2)
  const parked = { ...c }
  for (let i = 0; i < HZ; i++) driver.step({ ...brake, turn: -1 })
  assert.deepEqual([c.s, c.u, bodyYaw(c)], [parked.s, parked.u, bodyYaw(parked)])
  while (!c.finish && c.ticks < 18000) driver.step(pilot(c, t))
  const replay = new Replay(t, driver.save())
  assert.deepEqual(replay.samples[parked.ticks], parked)
  assert.deepEqual(replay.result, c)
})

test('a v4 ghost retains the exact old kerb response and recorded finish', async () => {
  const saved = await readFile(new URL('fixtures/reverse-v4.gp', import.meta.url), 'utf8')
  const cup = unpack(saved)
  const race = cup.a[0]
  assert.equal(race.handling, 4)
  const replay = new Replay(course(cup.tracks[0]), race)
  assert(Math.abs(replay.samples[870].u - 5.41769444) < 1e-6)
  assert.equal(replay.result.finish, 82671)
  assert.equal(pack(cup), saved)
})

test('the first reverse recording still verifies both stops and the finish', async () => {
  const saved = await readFile(new URL('fixtures/reverse-v2.gp', import.meta.url), 'utf8')
  const cup = unpack(saved)
  assert.equal(pack(cup), saved)
  const race = cup.a[0]
  assert.equal(race.reverse, true)
  assert.equal(race.handling, undefined)
  const replay = new Replay(course(cup.tracks[0]), race)
  assert.equal(replay.result.finish, 87420)
  assert(replay.samples.some((c) => c.s === GRID_BACK))
  assert(replay.samples.some((c) => c.v < 0 && c.s > 145))
  assert.throws(() => new Replay(t, { ...race, handling: 999 }), /Unsupported handling/)
})

test('a reversing ghost has a neutral gap on the apron and shows the current pass through a turn', async () => {
  const cup = unpack(await readFile(new URL('fixtures/reverse-v2.gp', import.meta.url), 'utf8'))
  const replay = new Replay(course(cup.tracks[0]), cup.a[0])
  const waiting = { ...start(), ticks: HZ * 1.75 }
  assert(replay.at(1750).s < 0)
  assert.equal(replay.gap(waiting), 0)
  assert.equal(replay.gap({ ...waiting, s: GRID_BACK }), 0)
  assert(replay.gap({ ...waiting, s: 1 }) < 0)
  assert.equal(replay.gap({ ...waiting, ticks: HZ * 12 }), 12000)
  for (const c of replay.samples) assert.equal(replay.gap(c), 0)
  const retreat = replay.samples.find((c) => c.s > 100 && c.v < -10)
  const station = retreat.s + 2
  const first = replay.timeAt(station)
  const now = (retreat.ticks * 1000) / HZ
  const delta = replay.gap({ ...retreat, s: station })
  assert(first < now && delta < 0)
  assert(Math.abs(replay.frame(now - delta).s - station) < 1e-7)
  const after = now - delta + 600
  assert(Math.abs(replay.gap({ ...retreat, s: station }, after) - 600) < 1e-6)
  assert.equal(replay.timeAt(station), first)
})

test('first passage timing stays exact a fraction of a metre after backing up', async () => {
  const cup = unpack(await readFile(new URL('fixtures/reverse-v2.gp', import.meta.url), 'utf8'))
  const replay = new Replay(course(cup.tracks[0]), cup.a[0])
  let returns = 0
  for (let i = 1; i < replay.splits.length; i++) {
    const a = replay.splits[i - 1],
      b = replay.splits[i]
    if (b.ticks === a.ticks + 1) continue
    returns++
    assert.equal(replay.timeAt(a.s), (a.ticks * 1000) / HZ)
    const s = (a.s + b.s) / 2
    const ms = replay.timeAt(s)
    assert(ms > ((b.ticks - 1) * 1000) / HZ && ms <= (b.ticks * 1000) / HZ)
    assert(Math.abs(replay.frame(ms).s - s) < 1e-8)
  }
  assert.equal(returns, 2)
})

test('all five lamps hold at full power until the start tick and go dark together', () => {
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
    for (const hz of [30, 60, 120, 144]) {
      const start = Math.ceil(seconds * hz - 1e-7)
      for (let tick = Math.ceil(7.64 * hz); tick <= start + 1; tick++) {
        startLights(gridPhase(tick / hz, seconds), signal)
        assert(signal.every((value) => value === Number(tick < start)))
      }
    }
    startLights(gridPhase(seconds - 0.000001, seconds), signal)
    assert(signal.every((v) => v === 1))
    startLights(gridPhase(seconds, seconds), signal)
    assert(signal.every((v) => v === 0))
  }
  startLights(GO - 0.000001, signal)
  assert(signal.every((v) => v === 1))
  startLights(GO, signal)
  assert(signal.every((v) => v === 0))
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
