import assert from 'node:assert/strict'
import test from 'node:test'
import { DAY, demo, iso, lastYear, raceDay, sameYear } from '../src/calendar.ts'
import { check, course, dailyTrack } from '../src/course.ts'
import { championship, Championship } from '../src/records.ts'
import { event, id, pack, unpack } from '../src/replay.ts'
import { drive } from '../tools/challenge.mjs'

const date = Date.parse('2028-02-29T00:00:00Z')
const grid = (when, counts = demo().counts) => ({
  handle: 'city',
  origin: 'github',
  counts,
  start: lastYear(when),
})
const today = dailyTrack(grid(date))
const run = drive(course(today))
const winner = { track: today, run, driver: 'Racer' }
const standings = (time, record = null) =>
  Response.json(
    { day: iso(time), record, clientId: 'test' },
    { headers: { Date: new Date(time).toUTCString() } },
  )

test('a new UTC date changes the streets even when the interior weeks are identical', () => {
  assert.equal(raceDay(grid(date - 1)), '2028-02-28')
  assert.equal(raceDay(grid(date)), '2028-02-29')
  assert.equal(raceDay(grid(date + DAY)), '2028-03-01')
  for (const counts of [demo().counts, Array(365).fill(0), Array(365).fill(1)]) {
    const a = course(dailyTrack(grid(date - 1, counts)))
    const b = course(dailyTrack(grid(date, counts.slice(1).concat(counts[0]))))
    const copy = course({ ...b.cal.data, handle: 'same-grid' })
    assert(check(a).valid && check(b).valid)
    assert.deepEqual(b.knots, copy.knots)
    assert(a.knots.some((p, i) => Math.abs(p.z - b.knots[i].z) > 15))
  }
})

test('daily replays round trip with the original layout and local best key', () => {
  const cup = { ...event([today]), a: [run] }
  const saved = unpack(pack(cup))
  assert(sameYear(saved.tracks[0], today))
  assert.deepEqual(saved.a[0], run)
  assert.equal(id(saved.tracks[0]), id(today))
  assert.notEqual(id(saved.tracks[0]), id(grid(date)))
  assert.notEqual(id(saved.tracks[0]), id(dailyTrack(grid(date + DAY))))
})

test('a split midnight lookup retries without importing the previous ghost or trusting the device clock', async (t) => {
  let n = 0
  t.mock.method(globalThis, 'fetch', async () =>
    ++n === 1 ? standings(date + DAY - 1000, winner) : standings(date + DAY),
  )
  const series = await championship('city', async () => grid(date + DAY))
  assert.equal(n, 2)
  assert.equal(series.best, undefined)
  assert.equal(series.driver, undefined)
  assert.equal(raceDay(series.cup.tracks[0]), '2028-03-01')
  assert(Math.abs(series.resetAt - Date.now() - DAY) < 2000)
})

test('a same-day winner supplies the actual track when counts change after the lap', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => standings(date, winner))
  const series = await championship('city', async () => grid(date, demo(1).counts))
  assert(sameYear(series.cup.tracks[0], today))
  assert.equal(series.leader, '@Racer')
  series.restore({ ...event([today]), a: [run] })
  assert.equal(series.result, "Today's record")
  assert.equal(series.eligible, false)
})

test('a late finish or GitHub return preserves the local lap and cannot claim a new day', async (t) => {
  const series = new Championship(today, { clientId: 'test' })
  const cup = { ...event([today]), a: [run] }
  series.restore(cup)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (options.method !== 'POST') return standings(date + DAY)
    assert.equal(JSON.parse(options.body).day, raceDay(today))
    return new Response(null, { status: 409 })
  })
  await series.finish(run)
  assert(series.expired && !series.eligible)
  assert.match(series.detail, /closed/)
  const callback = new Championship(today, { clientId: 'test', resetAt: Infinity })
  callback.restore(cup)
  await callback.finish(run, { code: 'test', verifier: 'fixture' })
  assert(callback.expired && !callback.eligible)
  assert.match(callback.detail, /closed/)
  assert.equal(callback.cup.a[0], run)
})
