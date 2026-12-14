import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo, rnd, iso, DAY } from '../src/calendar.ts'
import { course, check, offset, HALF, LIMIT } from '../src/course.ts'
import { start, tick, idle, pilot, DT, MAX_TICKS } from '../src/drive.ts'
import { Recorder, keys, code, pack, unpack, event, Replay, battle, totals } from '../src/replay.ts'
import { drive } from '../tools/challenge.mjs'
function variation(n) {
  const start = iso(Date.UTC(2025, 0, 1) + n * DAY)
  const counts = Array.from({ length: 365 }, (_, i) => {
    const p = rnd(n * 31337 + i * 193),
      q = rnd(n * 773 + i * 1557)
    const w = Math.floor(i / 7),
      d = new Date(Date.parse(start) + i * DAY).getUTCDay()
    switch (n % 16) {
      case 0:
        return 0
      case 1:
        return i === (37 * n) % 365 ? 1 : 0
      case 2:
        return 1
      case 3:
        return d === 0 || d === 6 ? 15 : 0
      case 4:
        return i === 70 ? 2147483647 : 1
      case 5:
        return i > 54 && i < 304 ? 0 : Math.round(54 * p)
      case 6:
        return p < 0.54 ? 0 : Math.floor(q * 2147483647)
      case 7:
        return w % 2 ? 2147483647 : 0
      case 8:
        return w % 2 ? (d > 3 ? 50 : 0) : d < 2 ? 8 : 0
      case 9:
        return i % 2
      case 10:
        return p > 0.04 ? 0 : 1
      case 11:
        return p > 0.9 ? 0 : 100
      default:
        return p > rnd(n) ? Math.round(q * q * 150) : 0
    }
  })
  return { ...demo(), counts, start }
}
test('256 calendars: geometry, agent, checkpoint recovery, replay at 30 / 60 / 144 Hz', () => {
  let min = Infinity,
    max = 0,
    hits = 0,
    curvature = 0,
    grade = 0,
    clearance = Infinity,
    repaired = 0
  for (let i = 0; i < 256; i++) {
    const t = course(variation(i)),
      audit = check(t)
    assert.ok(audit.valid, 'case ' + i + ' ' + JSON.stringify(audit))
    assert.equal(t.towers.length, t.cal.active)
    assert.equal(new Set(t.towers.map((b) => b.d.id)).size, t.cal.active)
    curvature = Math.max(curvature, audit.curvature)
    grade = Math.max(grade, audit.grade)
    clearance = Math.min(clearance, audit.clearance)
    repaired += t.repairs
    let r = new Recorder(t),
      c = r.car,
      last = 0
    while (!c.finish && c.ticks < 20000) {
      r.step(pilot(c, t))
      assert.ok(
        c.s >= last &&
          c.s <= t.length &&
          Math.abs(c.u) <= LIMIT &&
          c.safe <= c.s &&
          c.safe < t.length &&
          c.v <= 87,
        'case ' + i + ' ' + JSON.stringify(c),
      )
      assert.ok(!c.finish || c.s === t.length)
      // The inside tyre path is shorter than the centreline. Derive the
      // step bound from the measured curvature and the actual lane width.
      assert.ok(c.s - last <= (87 * DT) / (1 - LIMIT * audit.curvature) + 1e-9)
      // A terminal step is immutable, even when it happens to fall exactly
      // on a recovery probe. Only a running car can return to a checkpoint.
      if (!c.finish && c.safe > 0 && c.ticks % 512 === 1) {
        const copy = { ...c }
        tick(copy, t, { ...idle(), reset: true })
        assert.equal(copy.ticks, c.ticks + 1)
        assert.equal(copy.u, 0)
        assert.ok(Math.abs(copy.s - c.safe) < 0.13 && copy.s < c.s + 0.13)
        assert.ok(!copy.finish && Number.isFinite(t.at(copy.s).y))
      }
      last = c.s
    }
    const replay = r.save()
    for (const fps of [30, 60, 144]) {
      const b = start()
      let frames = 0,
        phase = 0
      while (!b.finish && frames < fps * 110) {
        phase += 1 / fps
        while (phase >= DT && !b.finish) {
          tick(b, t, keys(r.inputs[b.ticks]))
          phase -= DT
        }
        frames++
      }
      assert.deepEqual(b, c)
    }
    assert.ok(replay.ms >= 60000 && replay.ms < 90000)
    min = Math.min(min, c.finish)
    max = Math.max(max, c.finish)
    hits += c.hits
  }
  console.log(JSON.stringify({ min, max, hits, curvature, grade, clearance, repaired }))
  assert.equal(hits, 0)
})
test('same calendar yields identical geometry, changes remain local', () => {
  const y = demo(),
    a = course(y),
    b = course({ ...y, handle: 'somebody-else' })
  assert.deepEqual(a.knots, b.knots)
  assert.deepEqual(a.towers, b.towers)
  const c = course({ ...y, counts: y.counts.map((d, i) => (i > 103 && i < 134 ? 0 : d)) })
  assert.notDeepEqual(a.knots[800], c.knots[800])
  assert.deepEqual(a.knots[120], c.knots[120])
  assert.ok(a.crossings[0].end - a.crossings[0].s > 350)
})
test('rail riding, repeated recovery and stopped launch cannot advance a finish', () => {
  const t = course(demo())
  for (const input of [
    idle(),
    { ...idle(), reset: true, gas: true },
    { ...idle(), brake: true, turn: 1 },
  ]) {
    const c = start()
    for (let i = 0; i < 2000; i++) tick(c, t, input)
    assert.equal(c.finish, 0)
    assert.ok(c.s < 0.1)
  }
  const c = start()
  for (let i = 0; !c.finish && i < 20000; i++) tick(c, t, { ...idle(), turn: 1, gas: true, drift: true })
  assert.ok(c.hits > 0 && c.finish > drive(t).ms)
  const frozen = { ...c }
  tick(c, t, { ...idle(), reset: true })
  assert.deepEqual(c, frozen)
})
test('valid replays, first-passage split times, schema limits and invalid results', () => {
  const t = course(demo()),
    r = drive(t),
    rw = new Replay(t, r)
  assert.equal(rw.timeAt(0), 0)
  assert.equal(rw.timeAt(t.length), r.ms)
  for (let j = 1; j < t.length; j += 5) assert.ok(rw.timeAt(j) > rw.timeAt(j - 1))
  const c = { ...event([demo()]), a: [r] },
    txt = pack(c)
  assert.equal(pack(unpack(txt)), txt)
  assert.throws(() => unpack('bad'))
  assert.throws(() => unpack(txt + 'R'))
  assert.throws(() => unpack('g'.repeat(65537)))
  assert.throws(() => unpack(pack({ ...c, a: [{ ...r, ms: r.ms - 1 }] })))
  assert.throws(() => unpack(pack({ ...c, version: 0 })))
  assert.throws(() => unpack(pack({ ...c, tracks: [] })))
  assert.throws(() => unpack(pack({ ...c, a: [{ ms: 54321, keys: 'nonsense' }] })))
})
test('two legs round trip and lead changes reported to the metre', () => {
  const tracks = [demo(), demo(1)],
    cup = event(tracks)
  cup.a = [drive(course(tracks[0]), -1), drive(course(tracks[1]), 0.73)]
  cup.b = [drive(course(tracks[0]), 0.1), drive(course(tracks[1]), -1)]
  const final = unpack(pack(cup))
  assert.deepEqual(totals(final), totals(cup))
  const change = battle(final)
  assert.ok(change && change.s > 0 && change.day)
  assert.deepEqual(change, battle(cup))
  assert.equal(battle({ ...cup, b: cup.a }), undefined)
})
test('included film and example share a frozen verified ghost and a seven ms finish', async () => {
  const { readFile } = await import('node:fs/promises')
  const { photoFinish } = await import('../tools/challenge.mjs')
  const get = async (id) =>
    unpack((await readFile(new URL('../public/' + id + '.gp', import.meta.url), 'utf8')).trim())
  const challenge = await get('sundaze'),
    duel = await get('sundaze-race')
  assert.deepEqual(duel, unpack(pack(photoFinish())))
  assert.equal(challenge.demo, true)
  assert.equal(duel.demo, true)
  assert.deepEqual(challenge, { ...duel, b: [] })
  const t = course(duel.tracks[0]),
    r = new Replay(t, duel.a[0]),
    p = new Replay(t, duel.b[0])
  assert.equal(t.cal.gaps[0].length, 37)
  assert.equal(totals(duel).margin, -7)
  const atBeam = r.frame(p.result.finish)
  assert.ok(atBeam.s < t.length - 0.49 && atBeam.s > t.length - 0.55)
  assert.equal(r.frame(duel.a[0].ms).s, t.length)
  assert.equal(r.frame(duel.a[0].ms).finish, 75329)
  for (const [s, sign] of [
    [2210, 1],
    [2600, -1],
    [5220, 1],
    [t.length, -1],
  ]) {
    assert.equal(Math.sign(p.timeAt(s) - r.timeAt(s)), sign)
  }
  assert.equal(r.result.hits + p.result.hits, 0)
  assert.ok(Math.abs(t.length - battle(duel).s - 34.368) < 0.01)
})
