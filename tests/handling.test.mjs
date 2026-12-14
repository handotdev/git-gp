import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo, importYear } from '../src/calendar.ts'
import { BLOCK, course, check, X, Z } from '../src/course.ts'
import { brakeMargin, idle, pilot, start, tick } from '../src/drive.ts'
import { id, event, pack, unpack, Recorder, Replay } from '../src/replay.ts'
import { pace } from '../src/pace.ts'
import { featuredRace, proofGrid } from '../src/feature.ts'
import { photoFinish } from '../tools/challenge.mjs'

test('uncut capture and replay clocks agree at every full physics tick, including boost releases', () => {
  const cup = photoFinish()
  const replay = new Replay(course(cup.tracks[0]), cup.b[0])
  for (const fps of [30, 60, 120]) {
    let n = 0
    const step = 120 / fps
    for (let i = 0; i * step < replay.result.ticks; i++) {
      const now = (Math.round(proofGrid * fps) + i) / fps
      const ms = (now - proofGrid) * 1000
      const car = replay.frame(ms)
      assert.equal(car, replay.samples[i * step])
      if (car.boost === 1.61) n++
      if (i > 0) assert.equal(replay.at(ms - 0.001).ticks, i * step - 1)
    }
    if (fps === 120) assert.equal(n, replay.result.boosts)
  }
})

test('a sent v1 challenge keeps the exact road, driver, split and storage key', async () => {
  const fixture = (await readFile(new URL('fixtures/sundaze-v1.gp', import.meta.url), 'utf8')).trim()
  const challenge = unpack(fixture)
  const old = challenge.tracks[0]
  const t = course(old)
  assert.equal(pack(challenge), fixture)
  assert.equal(id(old), 'gp.1.1ykhcn7')
  assert.equal(event([old]).version, 1)
  assert.equal(Math.round(t.length * 1000), 4854863)
  assert.equal(new Replay(t, challenge.a[0]).result.finish, 68091)
  assert.equal(featuredRace(challenge, challenge.a[0]), false)
  assert.throws(() => pack(event([old, demo()])), /Mixed course/)
  const imported = importYear(old)
  assert.equal(imported.generator, undefined)
  assert.equal(id(imported), id(demo()))
  assert.notEqual(id(imported), id(old))
  assert.throws(() => new Replay(course(imported), challenge.a[0]))
})

test('the street planner goes around occupied cells and preserves a flat-out bay', () => {
  const t = course(demo())
  assert(check(t).valid)
  const old = course({ ...demo(), generator: 1 })
  const winding = (track) =>
    track.knots.slice(1).reduce((a, p, i) => a + Math.abs(p.yaw - track.knots[i].yaw), 0)
  assert(winding(t) > winding(old) * 1.5)
  assert.equal(t.turns.length, 23)
  const sharp = t.turns.filter((c) => Math.abs(t.at(c.end).yaw - t.at(c.start).yaw) > Math.PI / 2)
  assert(sharp.length >= 2 && sharp[0].k * sharp[1].k < 0)
  for (const { d } of t.towers) {
    const x = X(d.w),
      z = Z(d.r)
    for (const p of t.knots) {
      if (Math.abs(p.x - x) < BLOCK / 4) assert(Math.hypot(p.x - x, p.z - z) > BLOCK / 4)
    }
  }
  const bay = t.crossings[0]
  assert.equal(Math.round(bay.end - bay.s), 445)
  assert(t.knots.filter((p) => p.s > bay.s + 65 && p.s < bay.end - 65).every((p) => Math.abs(p.k) < 0.002))
})

test('braking into the apex beats flat throttle, and the HUD cue precedes the brake point', () => {
  const t = course(demo())
  const race = (kind) => {
    const r = new Recorder(t)
    while (!r.car.finish && r.car.ticks < 16000) {
      const input = pilot(r.car, t)
      if (kind === 'flat') {
        input.brake = false
        input.gas = true
      }
      r.step(kind === 'straight' ? { ...idle(), gas: true } : input)
    }
    assert(r.car.finish)
    return r.car
  }
  const clean = race('brake'),
    flat = race('flat'),
    handsOff = race('straight')
  assert.equal(clean.hits, 0)
  assert(clean.boosts > 15)
  assert(flat.hits >= 5 && flat.finish > clean.finish + 5000)
  assert(handsOff.hits > 15 && handsOff.finish > clean.finish + 20000)
  const apex = t.turns[12]
  const c = { ...start(), s: apex.s - 78, v: 76 }
  assert(brakeMargin(c, apex, 0.46) > 0 && brakeMargin(c, apex) < 0)
  const held = { ...c }
  const eased = { ...c }
  tick(held, t, { ...idle(), gas: true, brake: true })
  tick(eased, t, { ...idle(), brake: true })
  assert.deepEqual(held, eased)
  assert(held.v < c.v)
})

test('qualifying targets follow the actual year and advance on an exact tie', () => {
  const t = course(demo())
  const bronze = pace(t).next
  const silver = pace(t, bronze.ms).next
  const gold = pace(t, silver.ms).next
  assert.equal(pace(t, bronze.ms + 1).earned, undefined)
  assert.equal(pace(t, bronze.ms).earned.name, 'Bronze')
  assert.equal(pace(t, silver.ms).earned.name, 'Silver')
  assert.equal(pace(t, gold.ms).earned.name, 'Gold')
  assert.equal(pace(t, gold.ms).next, undefined)
  assert.notEqual(benchmark(demo()), benchmark(demo(2)))
  function benchmark(y) {
    return pace(course(y)).next.ms
  }
  const cup = photoFinish()
  assert(featuredRace(cup, cup.a[0], cup.b[0]))
  assert(!featuredRace(cup, cup.a[0], { ...cup.b[0], keys: cup.a[0].keys }))
})
