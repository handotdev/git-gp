import { idle, pilot, bodyYaw, REVERSE_SPEED, GRID_BACK, HZ, HANDLING } from '../src/drive.ts'
import { demo, rnd, DAY, iso } from '../src/calendar.ts'
import { course, LIMIT } from '../src/course.ts'
import { Recorder, Replay, pack, event, unpack } from '../src/replay.ts'
import { validFrame } from '../server/rooms.mjs'
import assert from 'node:assert/strict'
const count = Number(process.argv[2] ?? 256)
assert(Number.isSafeInteger(count) && count > 0)
let maxLateral = 0,
  reverseMeters = 0,
  returns = 0,
  maxSplitError = 0,
  maxYaw = 0,
  stationaryTicks = 0,
  ticks = 0,
  packets = 0,
  comparisons = 0,
  recoveries = 0
for (let seed = 1; seed <= count; seed++) {
  const y = {
    ...demo(),
    start: iso(Date.UTC(2018, 1, 1) + DAY * seed),
    counts: Array.from({ length: 365 }, (_, j) =>
      rnd(seed * 177 + j * 231) < rnd(seed * 29) ? Math.floor(10000 * rnd(seed * 417 + j * 31) ** 3) : 0,
    ),
  }
  const t = course(y)
  const r = new Recorder(t),
    c = r.car
  const push = (input, n = 1) => {
    for (let i = 0; i < n; i++) {
      const prior = c.s
      r.step(input)
      ticks++
      if (c.s < prior && c.v < 0) reverseMeters += prior - c.s
      if (c.v < 0) maxLateral = Math.max(maxLateral, Math.abs(c.side))
      maxYaw = Math.max(maxYaw, Math.abs(bodyYaw(c)))
      if (c.v === 0) stationaryTicks++
      if (!(
        Math.abs(c.u) <= LIMIT &&
        c.v <= 87 &&
        c.v >= -REVERSE_SPEED &&
        c.s >= GRID_BACK &&
        c.s <= t.length &&
        c.safe <= Math.max(0, c.s)
      ))
        throw Error(seed + ' failed ' + JSON.stringify(c))
      if (c.ticks % 6 === 0) {
        packets++
        assert(
          validFrame(
            [c.s, c.u, c.side, c.v, c.slip, c.turn, c.dist, (c.ticks * 1000) / HZ].map(
              (n) => Math.round(n * 1000) / 1000,
            ),
          ),
        )
      }
    }
  }
  // Back off the line, drive to a seeded point, and brake to a full stop.
  // Wait eight seconds to expose lateral creep before reversing again.
  const reverse = { ...idle(), brake: true }
  push({ ...reverse, turn: (seed % 3) - 1 }, 128 + (seed % 145))
  push(idle(), HZ * 2)
  assert(c.v === 0)
  const target = (0.15 + rnd(seed * 71) * 0.7) * t.length
  while (c.s < target && c.ticks < 19000) push(pilot(c, t))
  while (c.v > 0 && c.ticks < 20500) push(reverse)
  const stop = c.s,
    lateral = c.u
  push(idle(), HZ * 8)
  assert.equal(c.s, stop)
  assert.equal(c.u, lateral)
  push({ ...reverse, turn: seed % 2 ? 1 : -1, drift: !!(seed % 3) }, HZ * (1 + (seed % 2)))
  push(reverse, HZ * (2 + (seed % 7)))
  assert(c.s < stop - 3)
  if (seed % 4 === 0) {
    const prior = c.s
    push({ ...idle(), reset: true })
    assert(c.s <= prior)
    recoveries++
  }
  while (!c.finish && c.ticks < 30000) push(pilot(c, t))
  const session = event([y])
  session.a = [r.save()]
  const text = pack(session)
  const restored = unpack(text)
  const replay = new Replay(t, restored.a[0])
  assert.equal(restored.a[0].handling, HANDLING)
  assert.equal(replay.result.finish, c.finish)
  assert.equal(pack(restored), text)
  // A driver two metres either side of the ghost must get a gap with
  // the right sign, including while the ghost is returning to a bend.
  for (let i = 0; i < replay.samples.length; i += 23) {
    const other = replay.samples[i]
    assert.equal(replay.gap(other), 0)
    for (const offset of [-2, 2]) {
      const s = other.s + offset
      if (s <= 0 || s >= t.length || other.finish) continue
      const delta = replay.gap({ ...other, s })
      assert.equal(Math.sign(delta), -Math.sign(offset))
      const ms = (other.ticks * 1000) / HZ - delta
      assert(Math.abs(replay.frame(ms).s - s) < 1e-6)
      comparisons++
    }
  }
  for (let i = 1; i < replay.splits.length; i++) {
    const a = replay.splits[i - 1],
      b = replay.splits[i]
    if (b.ticks === a.ticks + 1) continue
    returns++
    for (const f of [0.01, 0.25, 0.5, 0.75, 0.99]) {
      const s = a.s + (b.s - a.s) * f
      const ms = replay.timeAt(s)
      assert(ms > ((b.ticks - 1) * 1000) / HZ && ms <= (b.ticks * 1000) / HZ)
      const error = Math.abs(replay.frame(ms).s - s)
      assert(error < 1e-6)
      maxSplitError = Math.max(maxSplitError, error)
    }
  }
}
console.log({
  count,
  reverseMeters,
  maxLateral,
  maxYaw,
  stationaryTicks,
  ticks,
  packets,
  comparisons,
  recoveries,
  returns,
  maxSplitError,
})
