import { fixture } from './socket-pair.mjs'
import { PROTOCOL, raceYear, Authority, HEADROOM, signature } from '../src/race.ts'
import { grid, stepPair } from '../src/contact.ts'
import { keys } from '../src/replay.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { validFrame } from '../server/rooms.mjs'
import { remoteCar, LiveTiming } from '../src/live.ts'
import { iso, DAY, demo, rnd } from '../src/calendar.ts'
import { course, LIMIT } from '../src/course.ts'
import { Recorder } from '../src/replay.ts'
import { HZ, pilot } from '../src/drive.ts'

test('both drivers see opposite splits at the same position, even after braking or recovery', () => {
  const a = new LiveTiming(),
    b = new LiveTiming()
  const add = (seat, s, time) => {
    a.record(seat, s, time)
    b.record(1 - seat, s, time)
  }
  const check = (x, y, ms, delta) => {
    assert.equal(a.gap(x, y, ms), delta)
    assert.equal(Math.abs(a.gap(x, y, ms) + b.gap(y, x, ms)), 0)
  }
  check(0, 0, 0, 0)
  check(-2, -5, 1000, 0)
  add(1, 19, 1500)
  add(1, 75, 3000)
  check(-24, 75, 3000, 3000)
  add(1, 110, 3600)
  add(1, 135, 4500)
  check(92.5, 135, 4500, 1200)
  // The opponent recovers to 90 m. Passing 110 m again cannot rewrite
  // its first crossing, or change which driver is ahead.
  add(1, 90, 4800)
  add(1, 110, 6200)
  check(110, 120, 6500, 2900)
  add(0, 125, 6800)
  add(0, 155, 7300)
  check(155, 140, 7300, -250)
  // A close pass between two 20 Hz packets.
  check(158, 156.5, 7350, -25)
  check(158, 158, 7350, 0)
})

test('live gaps use the actual recrossing after a pause, recovery or reverse', () => {
  const timing = new LiveTiming()
  for (const point of [
    [-10, 3200],
    [-1, 4600],
    [1, 4700],
    [100, 8300],
    [100, 9000],
    [102, 9100],
    [91, 10300],
    [101, 11000],
  ])
    timing.record(0, ...point)
  // An exact record retains its first passage. One metre further
  // includes the pause, even when we are between network packets.
  assert.equal(timing.gap(104, -1, 11150), -11150)
  assert.equal(timing.gap(104, 0.5, 11150), 4675 - 11150)
  assert.equal(timing.gap(104, 100, 11150), 8300 - 11150)
  assert.equal(timing.gap(104, 101, 11150), 9050 - 11150)
  assert.equal(timing.gap(104, 102, 11150), 9100 - 11150)
  assert.equal(timing.gap(104, 103, 11150), -50)
  timing.record(0, 104, 11150)
  timing.record(0, 700, 11149)
  assert.equal(timing.gap(105, 103, 11200), -100)
})

test('live packets stay valid during a high-speed slide into the outside rail', () => {
  // A full race from a standing start. The driver deliberately turns
  // away from the apex at high speed in the tightest bends.
  const i = 9
  const t = course({
    ...demo(),
    start: iso(Date.UTC(2022, 4, 1) + DAY * i),
    counts: Array.from({ length: 365 }, (_, j) =>
      rnd(i * 1196 + j * 211) < rnd(i * 491) ? Math.floor(100 * rnd(i * 471 + j * 8) ** 3) : 0,
    ),
  })
  const r = new Recorder(t),
    c = r.car
  let previous,
    peak = 0
  while (!c.finish && c.ticks < 18000) {
    const input = pilot(c, t)
    input.gas = true
    input.brake = false
    const k = t.at(c.s + c.v * 0.25).k
    if (Math.abs(k) > 0.011) {
      input.turn = -Math.sign(k)
      input.drift = true
    }
    r.step(input)
    peak = Math.max(peak, Math.abs(c.side))
    const ms = (c.ticks * 1000) / HZ
    const f = [c.s, c.u, c.side, c.v, c.slip, c.turn, c.dist, ms, c.yawOffset].map(
      (n) => Math.round(n * 1000) / 1000,
    )
    assert(validFrame(f))
    const car = remoteCar(previous ?? f, f, ms + 145, t)
    assert(Math.abs(car.u) <= LIMIT)
    assert(car.s >= 0 && car.s <= t.length)
    if (c.ticks % 6 === 0) previous = f
  }
  // The projected front wing now contacts the wall before the centre
  // reaches the old limit. This test still exceeds 180 km/h sideways.
  assert(peak > 50 && c.hits >= 5 && c.finish > 0)
  assert(validFrame([600, 7, 62, 78, 0.9, 1, 608, 11000, -0.7]))
})

test('a delayed opponent stays inside the rails and snaps back on recovery', () => {
  const t = course(demo())
  const a = [625, 0, 0, 68, 0, 0, 629, 13000]
  const b = [628, 1, 20, 66, 0.5, 1, 632, 13050]
  const mid = remoteCar(a, b, 13025, t)
  assert.equal(mid.s, 626.5)
  assert.equal(mid.u, 0.5)
  const recovered = [540, 0, 0, 14, 0, 0, 632, 13058]
  assert.equal(remoteCar(b, recovered, 13054, t).s, 540)
  const reversing = [622, 1, 2, -10, 0, 1, 626, 15300]
  const stopped = [540, 0, 0, 0, 0, 0, 626, 15350]
  assert.equal(remoteCar(reversing, stopped, 15325, t).s, 540)
  const behind = [-28, 1, 0, -11, 0, 0, -28, 3300]
  const grid = [0, 0, 0, 0, 0, 0, -28, 3350]
  assert.equal(remoteCar(behind, grid, 3325, t).s, 0)
  const last = [t.length - 1, -7, -62, 78, -0.9, -1, t.length, 74500]
  const end = remoteCar(last, last, 74900, t)
  assert.equal(end.s, t.length)
  assert.equal(end.u, -LIMIT)
  assert(validFrame(last))
  for (const packet of [
    null,
    [],
    last.slice(1),
    [...last, 3],
    [...last, 1, 0],
    [0, 0, Infinity, 0, 0, 0, 0, 0],
    [0, 0, 90, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 600001],
  ]) {
    assert.equal(validFrame(packet), false)
  }
})
test('an invite has one guest seat even with simultaneous joins and a duplicate tab', async (t) => {
  const f = await fixture(t)
  const a = await f.enter({ t: 'create', date: null })
  const hello = { t: 'join', id: a.seat.id }
  const [one, two] = await Promise.all([f.open(hello), f.open(hello)])
  const first = await Promise.race([one.get('seat').then(() => one), two.get('seat').then(() => two)])
  const second = first === one ? two : one
  assert.equal((await second.get('error')).why, 'full')
  const oldTicket = a.seat.ticket
  assert.notEqual(a.seat.id, oldTicket)
  const refreshed = await f.enter({ ...hello, ticket: oldTicket })
  assert.equal(refreshed.seat.seat, 0)
  assert.equal((await a.get('error')).why, 'replaced')
  const bad = await f.open({ ...hello, ticket: 'x'.repeat(32) })
  assert.equal((await bad.get('error')).why, 'seat')
  assert.equal(f.service.pool.size, 1)
  refreshed.send({ t: 'leave' })
  assert.equal((await first.get('error')).why, 'left')
  assert.equal(f.service.pool.size, 0)
})

test('origin, malformed input, version, late readiness, stale data and expiry', async (t) => {
  const f = await fixture(t, { lobby: 800 })
  await assert.rejects(f.open(null, 'https://invalid.example'))
  for (const [m, why] of [
    [{ v: PROTOCOL + 1, t: 'create' }, 'version'],
    [{ t: 'join', id: 'x' }, 'expired'],
    [{ t: 'create', date: {} }, 'calendar'],
  ]) {
    const p = await f.open(m)
    assert.equal((await p.get('error')).why, why)
  }
  const x = await f.open()
  x.send('{')
  assert.equal((await x.get('error')).why, 'bad')
  const [a, b] = await f.pair()
  await f.ready(a)
  b.send({ t: 'ready', r: 0, tag: a.seat.tag })
  await f.advance(550)
  assert.equal(f.service.pool.get(a.seat.id).phase, 'lobby')
  b.send({ t: 'prepared', r: 0, tag: 'old' })
  assert.equal((await b.get('error')).why, 'version')
  await f.advance(300)
  assert.equal((await a.get('error')).why, 'expired')
  assert.equal(f.service.pool.size, 0)
})

test('two simultaneous races stay isolated and reject a client claiming a finish', async (t) => {
  const f = await fixture(t)
  const race = await f.pair(),
    other = await f.pair()
  assert.notEqual(race[0].seat.id, other[0].seat.id)
  for (const pair of [race, other]) await Promise.all(pair.map((p) => f.ready(p)))
  const [a, b] = race
  const state = await a.get('status', (m) => m.phase === 'grid')
  assert.equal((await b.get('status', (m) => m.phase === 'grid')).launch, state.launch)
  a.send({ t: 'i', r: 0, commands: [[1, 1, 23]] })
  a.send({ t: 'i', r: -1, commands: [[2, 1, 24]] })
  await b.get('input')
  assert.equal(other[1].messages.filter((m) => m.t === 'input').length, 0)
  assert.equal(f.service.pool.get(a.seat.id).a.match.tick, 0)
  a.send({ t: 'finish', r: 0, ms: 12345 })
  assert.equal((await a.get('error')).why, 'bad')
  assert.equal(f.service.pool.get(a.seat.id).outcome, undefined)
  assert.equal(f.service.pool.get(other[1].seat.id).phase, 'grid')
})

test('frozen daily road survives midnight, changed activity, reconnect and input rejection', async (t) => {
  const f = await fixture(t)
  const inputYear = { ...demo(), origin: 'github', start: '2025-12-31' }
  const [a, b] = await f.pair(inputYear)
  const tag = a.seat.tag
  assert.equal(a.seat.date.generator, 3)
  assert.equal(tag, signature(course(raceYear(inputYear))))
  inputYear.counts = inputYear.counts.map((x) => x + 1)
  assert.notEqual(
    tag,
    signature(course(raceYear({ ...inputYear, levels: undefined, start: '2026-01-01' }))),
  )
  await f.start([a, b])
  await f.advance(HEADROOM - 1)
  assert.equal(f.service.pool.get(a.seat.id).a.match.tick, 0)
  await f.driveTo(96, [a, b])
  b.s.terminate()
  await a.get('status', (m) => !m.connected[1] && m.phase === 'race')
  await f.advance(310)
  const q = await f.enter({ t: 'join', id: b.seat.id, ticket: b.seat.ticket })
  assert.equal(q.seat.tag, tag)
  const live = await q.get('frame')
  assert(live.tick > 96)
  q.send({ t: 'i', r: 0, commands: [[35, live.tick + 1, 255]] })
  assert.equal((await q.get('error')).why, 'bad')
  a.send({ t: 'leave' })
  await f.advance(1)
  assert.equal(f.service.pool.size, 0)
})

test('authoritative clocks, finish through disconnection, trace replay and rematches', async (t) => {
  const f = await fixture(t)
  const players = await f.pair()
  const [a, b] = players
  await f.start(players)
  const r = f.service.pool.get(a.seat.id)
  await f.driveTo(800, players, 0, (k) => (k >= 144 && k < 218 ? [30, 16] : [23, 23]))
  assert(r.a.match.touch)
  while (!r.a.firstFinish && r.a.match.cars.every((c) => c.s < r.a.track.length - 22))
    await f.driveTo(r.a.match.tick + 1, players)
  const index = r.a.match.cars[0].s > r.a.match.cars[1].s ? 0 : 1
  const p = players[index],
    other = players[1 - index]
  p.s.terminate()
  await other.get('status', (s) => s.phase === 'race' && !s.connected[index])
  await f.driveTo(r.a.match.tick + 125, players)
  assert(r.a.match.cars[index].finish)
  players[index] = await f.enter({ t: 'join', id: p.seat.id, ticket: p.seat.ticket })
  players[index].send({ t: 'prepared', tag: p.seat.tag, r: 0 })
  await f.driveTo(19000, players)
  const outcomes = await Promise.all(players.map((p) => p.get('status', (m) => m.phase === 'result')))
  assert.deepEqual(outcomes[0].outcome, outcomes[1].outcome)
  assert(outcomes[0].outcome.times.every(Boolean))
  const [red, blue] = outcomes[0].outcome.times
  for (const player of players) {
    const final = await player.get('frame', (m) => m.tick === r.a.match.tick)
    assert.equal(final.gapMs, red - blue)
  }
  const trace = f.traces[0],
    m = grid(),
    uncoupled = grid()
  for (const packet of trace.inputs) {
    const inputs = [keys(packet & 255), keys(packet >> 8)]
    stepPair(m, r.a.track, inputs)
    stepPair(uncoupled, r.a.track, inputs, false)
  }
  assert.deepEqual(m, r.a.match)
  assert(m.touch)
  assert(m.cars.every((c, i) => c.finish !== uncoupled.cars[i].finish))
  for (let round = 1; round <= 2; round++) {
    const [a, b] = players
    a.send({ t: 'again', r: round - 1 })
    await b.get('status', (s) => s.again[0] && s.r === round - 1)
    b.send({ t: 'again', r: round - 1 })
    const status = await a.get('status', (s) => s.r === round && s.phase === 'grid')
    assert.equal(status.rematch, true)
    assert.equal((await a.get('frame', (m) => m.r === round && !m.tick)).gapMs, 0)
    assert.equal(r.a.match.tick, 0)
    assert.equal(status.duration - (status.launch - status.now), 4000)
    assert(status.launch - status.now >= 5230 && status.launch - status.now <= 7040)
    assert.equal(Math.sign(r.a.match.cars[0].u), round % 2 ? 1 : -1)
    for (let i = 0; i < 2; i++) {
      await f.advance((status.launch - f.time()) / 2)
      for (const p of players) {
        p.send({ t: 'ping', stamp: i })
        await p.get('pong', (s) => s.stamp === i)
      }
    }
    await f.light(players, status)
    a.send({ t: 'i', r: round - 1, commands: [[300, 1, 24]] })
    await f.driveTo(16000, players, round)
    const final = await b.get('status', (s) => s.r === round && s.phase === 'result')
    assert.equal(final.outcome.why, 'finish')
    assert.deepEqual(
      final.outcome,
      (await a.get('status', (s) => s.r === round && s.phase === 'result')).outcome,
    )
  }
  assert.equal(f.traces.length, 3)
  assert(f.service.stats.maxQueue < 20)
  assert.notEqual(b.seat.ticket, a.seat.ticket)
})
test('a lost controller coasts then stops, without reverse or an unbounded queue', () => {
  const a = new Authority(course(demo()), 1)
  assert.deepEqual(a.accept(0, [[1, 1, 23]]), [[1, 1, 23]])
  assert.deepEqual(a.accept(0, [[1, 1, 23]]), [])
  assert.equal(a.accept(0, [[2, 40, 23]]), undefined)
  assert.equal(a.accept(0, [[2, 1, -1]]), undefined)
  for (let t = 0; t < 1000; t += 40) a.advance(t)
  assert(a.match.cars[0].s > 0 && a.match.cars[0].v === 0)
  assert.deepEqual(a.accept(0, [[2, 1, 23]]), [])
  assert.equal(a.queue[0].length, 0)
})

test('hiding during the lights disarms the start and old controls cannot launch the next grid', async (t) => {
  const f = await fixture(t)
  const [a, b] = await f.pair()
  await Promise.all([f.ready(a), f.ready(b)])
  const first = await a.get('status', (m) => m.phase === 'grid')
  const r = f.service.pool.get(a.seat.id)
  a.send({ t: 'i', r: 0, commands: [[1, 1, 23]] })
  b.send({ t: 'wait', r: 0 })
  const pause = await a.get('status', (m) => m.r === 2 && m.phase === 'lobby')
  assert.deepEqual(pause.ready, [false, false])
  assert.equal(r.a.queue[0].length, 0)
  a.send({ t: 'ready', r: 0, tag: a.seat.tag })
  a.send({ t: 'i', r: 0, commands: [[2, 1, 23]] })
  await f.advance(275)
  const second = await f.start([a, b], pause.r)
  assert(!second.rematch, 'a cancelled countdown is still the first race')
  assert(second.launch > first.launch - 1900)
  await f.advance(275)
  assert(r.a.match.tick > 0)
  assert(r.a.match.cars.every((c) => c.s === 0))
  assert(r.a.match.cars[0].u < 0)
})
test('rate and size bounds reject excessive messages and a lost seat cannot leave a racing room running forever', async (t) => {
  const f = await fixture(t, { grace: 650 })
  const oversized = await f.enter({ t: 'create', date: null })
  oversized.send({ t: 'ping', stamp: 1, unknown: 'x'.repeat(1350) })
  assert.equal((await oversized.get('error')).why, 'bad')
  const noisy = await f.enter({ t: 'create', date: null })
  for (let i = 0; i < 51; i++) noisy.send({ t: 'ping', stamp: i })
  assert.equal((await noisy.get('error')).why, 'bad')
  const [a, b] = await f.pair()
  await f.start([a, b])
  b.s.terminate()
  await a.get('status', (m) => m.phase === 'race' && !m.connected[1])
  await f.advance(601)
  assert.equal(f.service.pool.get(a.seat.id).phase, 'race')
  await f.advance(70)
  const outcome = (await a.get('status', (m) => m.phase === 'result')).outcome
  assert.deepEqual(outcome, { winner: 0, margin: null, why: 'left', times: [0, 0] })
  assert.equal((await a.get('error')).why, 'left')
  assert(!f.service.pool.has(a.seat.id))
})
test('a stopped second car eventually scores a DNF and leaves the complete lap intact', () => {
  const race = new Authority(course(demo()), 0)
  const leader = race.match.cars[1]
  Object.assign(leader, { s: race.track.length - 0.2, v: 52 })
  const score = race.advance(1)
  assert.equal(score, undefined)
  const finish = leader.finish
  assert(finish)
  let result
  while (!result && race.match.tick < 5600) result = race.advance(race.match.tick + 40)
  assert.equal(race.match.tick, 5401)
  assert.deepEqual(result, { winner: 1, margin: null, times: [0, finish], why: 'timeout' })
})
test('an invalid command cannot partly append a packet or spend a duplicated recovery', () => {
  const race = new Authority(course(demo()), 0)
  for (const bad of [
    [1, 1, 15],
    [5, 1, 256],
    [-2, 1, 23],
    [4, 2.5, 23],
    [1, 2, 1, 3],
    [999999, 1, 23],
  ]) {
    assert.equal(race.accept(1, [[1, 1, 23], bad]), undefined)
    assert.equal(race.queue[1].length, 0)
  }
  race.accept(1, [
    [1, 1, 151],
    [2, 1, 23],
  ])
  race.advance(5)
  assert.equal(race.match.cars[1].resets, 1)
  race.accept(1, [
    [1, 1, 151],
    [2, 1, 23],
  ])
  race.advance(20)
  assert.equal(race.match.cars[1].resets, 1)
})

test('contact may resolve early only once both input histories are sealed', () => {
  const a = new Authority(course(demo()), 0)
  const tick = 1000 / 120
  // A client cannot advance the race by claiming to be in the future.
  a.accept(0, [
    [1, 1, 23],
    [2, 26, 30],
  ])
  assert(a.target(9.5 * tick) <= 0)
  a.accept(1, [
    [1, 1, 23],
    [2, 14, 16],
  ])
  assert.equal(a.target(-1), -1)
  assert.equal(a.target(9.5 * tick), 9)
  assert.equal(a.target(14.5 * tick), 13)
  a.advance(a.target(14.5 * tick))
  assert.equal(a.match.tick, 13)
  assert.equal(a.match.cars[0].v, a.match.cars[1].v)
  // A late replacement never reaches back before this frontier.
  assert.deepEqual(a.accept(1, [[3, 10, 23]]), [[3, 14, 23]])
  assert.equal(a.target(18 * tick), 13)
  // The unstamped tail gets a bounded extension but can never block a race.
  assert.equal(a.target(36 * tick), 14)
  assert.equal(a.target(118 * tick), Math.floor((118 * tick - HEADROOM) / tick))
  a.advance(a.target(36 * tick))
  assert.equal(a.match.cars[0].v, a.match.cars[1].v)
})

test('a stalled uplink preserves a steering tap without stalling the other controller', () => {
  const track = course(demo())
  for (const slow of [0, 1]) {
    const owner = new Authority(track, slow)
    const held = []
    const actual = []
    const expected = []
    const clean = grid(slow)
    const tick = 1000 / HZ
    let peak = 0
    for (let n = 1; n <= 340; n++) {
      const input = n >= 233 && n < 245 ? 30 : n >= 252 && n < 258 ? 16 : 23
      const fast = 23 + (n % 3)
      const pair = slow ? [fast, input] : [input, fast]
      expected.push(pair[0] | (pair[1] << 8))
      stepPair(clean, track, pair.map(keys))
      // Sample the fast seat every tick, as with a moving analogue stick.
      const ms = (n + 0.5) * tick
      assert(owner.accept(1 - slow, [[n, n, fast]], ms))
      held.push([n, n, input])
      // 75 ms travel each way, plus an ordered 250 ms stall on one uplink.
      if (n < 229 || n >= 259) {
        while (held.length > 9) assert(owner.accept(slow, held.splice(0, Math.min(5, held.length - 9)), ms))
      }
      peak = Math.max(peak, owner.queue[1 - slow].length)
      const next = owner.target(ms)
      assert(next <= n && n - next < 46)
      owner.advance(next, (p) => actual.push(p))
    }
    owner.advance(340, (p) => actual.push(p))
    assert(peak > 32 && peak <= 48)
    assert.deepEqual(actual, expected)
    assert.deepEqual(owner.match, clean)
    assert.equal(owner.accept(slow, [[341, 389, 23]], 382 * tick), undefined)
  }
})

test('a single catch-up publishes each axle contact in tick order', () => {
  const owner = new Authority(course(demo()), 0)
  for (let tick = 1; tick <= 160; tick++) {
    for (const seat of [0, 1]) owner.accept(seat, [[tick, tick, tick < 144 ? 23 : seat ? 16 : 30]])
    owner.advance(tick)
  }
  for (const seat of [0, 1]) owner.accept(seat, [[161, 184, seat ? 16 : 30]])
  const seen = []
  owner.advance(198, undefined, () => seen.push(owner.match.touch.tick))
  assert.deepEqual(seen, [176, 193])
  assert.equal(owner.match.tick, 198)
})

test('a live socket without a rendered red grid cannot forfeit the start', async (t) => {
  const f = await fixture(t)
  const [a, b] = await f.pair()
  await Promise.all([f.ready(a), f.ready(b)])
  const first = await a.get('status', (m) => m.phase === 'grid')
  assert(!first.armed)
  const r = f.service.pool.get(a.seat.id)
  b.send({ t: 'lit', r: 0 }) // A speculative early signal is useless.
  await f.advance(5300)
  for (const p of [a, b]) {
    p.send({ t: 'ping', stamp: 1 })
    await p.get('pong')
  }
  await f.advance(first.launch - f.time() - 1200)
  a.send({ t: 'lit', r: 0 })
  a.send({ t: 'lit', r: 0 })
  a.send({ t: 'i', r: 0, commands: [[1, 1, 23]] })
  b.send({ t: 'lit', r: 1 }) // stale or invented round
  a.send({ t: 'ping', stamp: 2 })
  await a.get('pong')
  assert.deepEqual(r.lit, [true, false])
  await f.advance(first.launch - f.time())
  const held = await a.get('status', (m) => m.r > 0 && m.phase === 'lobby')
  assert.deepEqual(held.ready, [false, false])
  assert.equal(r.a.match.tick, 0)
  assert.equal(r.a.queue[0].length, 0)
  assert(r.a.match.cars[0].u < 0)
  await f.start([a, b], held.r)
  assert.equal(r.phase, 'race')
})

test('the leader can leave after finishing without costing the second driver a time', async (t) => {
  for (const deliberate of [true, false]) {
    const f = await fixture(t, { grace: 650 })
    const seats = await f.pair()
    const index = deliberate ? 0 : 1,
      done = seats[index],
      chasing = seats[1 - index]
    await f.start(seats)
    const room = f.service.pool.get(done.seat.id)
    for (const [i, c] of room.a.match.cars.entries()) {
      c.s = room.a.track.length - (i === index ? 0.2 : 132)
      c.v = 48
    }
    await f.advance(180)
    const first = room.a.match.cars[index].finish
    assert(first)
    if (deliberate) done.send({ t: 'leave' })
    else done.s.terminate()
    await chasing.get('status', (s) => !s.connected[index] && s.phase === 'race')
    await f.advance(800)
    assert.equal(room.phase, 'race')
    const attempt = await f.open({ t: 'join', id: done.seat.id, ticket: done.seat.ticket })
    assert.equal((await attempt.get('error')).why, 'seat')
    await f.driveTo(800, seats)
    const { outcome } = await chasing.get('status', (m) => m.phase === 'result')
    assert.equal(outcome.winner, index)
    assert.equal(outcome.why, 'finish')
    assert.equal(outcome.times[index], first)
    assert.equal(outcome.margin, outcome.times[1 - index] - first)
    assert(outcome.margin > 650)
    assert.equal((await chasing.get('error')).why, 'left')
    assert(!f.service.pool.size)
  }
})
test('a reload on the result sheet clears the old vote and requires fresh preparation', async (t) => {
  const f = await fixture(t)
  const [a, b] = await f.pair()
  await f.start([a, b])
  const room = f.service.pool.get(a.seat.id)
  for (const c of room.a.match.cars) {
    c.s = room.a.track.length - 0.2
    c.v = 54
  }
  await f.advance(181)
  await b.get('status', (m) => m.phase === 'result')
  b.send({ t: 'again', r: 0 })
  await a.get('status', (m) => m.phase === 'result' && m.again[1])
  const replacement = await f.enter({ t: 'join', id: b.seat.id, ticket: b.seat.ticket })
  const status = await replacement.get('status', (m) => m.phase === 'result')
  assert.deepEqual(status.again, [false, false])
  assert.deepEqual(status.prepared, [true, false])
  a.send({ t: 'again', r: 0 })
  replacement.send({ t: 'again', r: 0 })
  replacement.send({ t: 'ping', stamp: 4 })
  await replacement.get('pong')
  assert.equal(room.phase, 'result')
  replacement.send({ t: 'prepared', tag: b.seat.tag, r: 0 })
  await replacement.get('status', (m) => m.prepared[1])
  assert.equal(room.phase, 'result')
  replacement.send({ t: 'again', r: 0 })
  await a.get('status', (m) => m.phase === 'grid' && m.r === 1)
})

test('the room owner never starts a rematch it cannot keep alive to the finish', async (t) => {
  const f = await fixture(t)
  const [a, b] = await f.pair()
  await f.start([a, b])
  const room = f.service.pool.get(a.seat.id)
  // Repeated rounds on the same host. Move just the lease, preserving
  // live connections and a fresh result on both sides.
  room.created = f.time() - 32 * 60_000
  room.expires = room.created + 35 * 60_000
  for (const c of room.a.match.cars) {
    c.s = room.a.track.length - 0.1
    c.v = 36
  }
  await f.advance(155)
  for (const p of [a, b]) {
    const status = await p.get('status', (m) => m.phase === 'result')
    assert(status.outcome.times.every(Boolean))
    if (p.s.readyState === 1) p.send({ t: 'again', r: status.r })
  }
  await f.advance(10)
  assert.equal(room.phase, 'result')
  for (const p of [a, b]) assert.equal((await p.get('error')).why, 'expired')
  assert.equal(f.service.pool.size, 0)
})

test('a shared invite survives a suspended host but expires on the original lobby clock', async (t) => {
  const f = await fixture(t)
  const a = await f.enter({ t: 'create', date: null })
  const msg = { t: 'join', id: a.seat.id }
  const room = f.service.pool.get(a.seat.id)
  const deadline = room.expires
  await f.ready(a)
  a.s.terminate()
  for (let i = 0; i < 20 && room.clients[0]; i++) await f.advance(10)
  assert(!room.clients[0])
  await f.advance(310000)
  assert.equal(f.service.pool.size, 1)
  const b = await f.enter(msg)
  await f.ready(b)
  assert.equal(room.phase, 'lobby')
  assert.equal(room.a.match.tick, 0)
  assert.equal(room.expires, deadline)
  const resumed = await f.enter({ ...msg, ticket: a.seat.ticket })
  assert.equal(resumed.seat.seat, 0)
  assert.deepEqual(room.ready, [false, true])
  assert.equal(room.phase, 'lobby')
  resumed.send({ t: 'prepared', r: 0, tag: a.seat.tag })
  await b.get('status', (s) => s.prepared.every(Boolean))
  assert.equal(room.phase, 'lobby')
  await f.advance(deadline - f.time() + 10)
  assert.equal((await b.get('error')).why, 'expired')
  assert.equal(f.service.pool.size, 0)
})

test('an abandoned host that never acknowledged its link is cleaned up promptly', async (t) => {
  const f = await fixture(t)
  const a = await f.enter({ t: 'create', date: null })
  const room = f.service.pool.get(a.seat.id)
  a.s.terminate()
  for (let i = 0; i < 20 && room.clients[0]; i++) await f.advance(10)
  assert(!room.clients[0])
  await f.advance(46000)
  assert(!f.service.pool.size)
})
