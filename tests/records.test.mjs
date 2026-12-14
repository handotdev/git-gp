import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { HANDLING, idle } from '../src/drive.ts'
import { id, Replay } from '../src/replay.ts'
import { paceCar } from '../src/pace.ts'
import { challenge } from '../server/records.mjs'
import { localStore, objectTag } from '../server/record-store.mjs'
import { drive } from '../tools/challenge.mjs'

const calendar = (handle) => ({ ...demo(), origin: 'github', handle })
const track = course(calendar('a'))
const slow = drive(track, 0, (c, input) => (c.ticks < 50 ? idle() : input))
const fast = drive(track)
const submit = (run) => ({ course: id(track.cal.data), run })
const disk = async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'git-gp-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return { store: localStore(dir), dir }
}

test('first finisher sets the anonymous record. New clients race that same frozen road after midnight', async (t) => {
  const { store, dir } = await disk(t)
  assert.deepEqual(await challenge('A', undefined, store), { record: null })
  const pace = paceCar(track)
  assert(pace.demo && new Replay(track, pace).result.finish === fast.ms)
  const record = await challenge('A', submit({ ...slow, player: 'never shared' }), store, calendar)
  assert.equal(record.won, true)
  assert.equal(record.previous, null)
  assert.deepEqual(record.record.run, slow)
  const fresh = localStore(dir)
  assert.deepEqual((await challenge('a', undefined, fresh)).record, record.record)
  const changed = () => ({ ...calendar('a'), start: '2030-02-01' })
  const improved = await challenge('a', submit(fast), fresh, changed)
  assert.equal(improved.won, true)
  assert.equal(improved.previous, slow.ms)
  assert.equal(improved.record.track.start, calendar('a').start)
  for (const r of [fast, slow]) {
    const res = await challenge('A', submit(r), store, changed)
    assert.equal(res.won, false)
    assert.deepEqual(res.record.run, fast)
  }
  assert.equal((await challenge('b', undefined, store)).record, null)
  assert.equal((await challenge('b', submit(slow), store, calendar)).won, true)
  assert.deepEqual((await challenge('a', undefined, store)).record.run, fast)
})

test('different simultaneous challengers cannot overwrite the quicker verified run', async (t) => {
  const { store } = await disk(t)
  let clashes = 0
  const racing = {
    read: store.read,
    write(...args) {
      const success = store.write(...args)
      if (!success) clashes++
      return success
    },
  }
  const result = await Promise.all(
    [fast, slow, fast, slow].map((r) => challenge('a', submit(r), racing, calendar)),
  )
  assert(clashes > 0)
  assert.equal(result.filter((r) => r.won).length, 1)
  assert.deepEqual((await challenge('A', undefined, store)).record.run, fast)
})

test('forged times, altered inputs, CPU and legacy tapes, wrong course and bad handles leave no record', async (t) => {
  const { store } = await disk(t)
  for (const fake of [
    { ...fast, ms: fast.ms - 1 },
    { ...fast, keys: 'A'.repeat(fast.keys.length) },
    { ...fast, keys: '_'.repeat(fast.keys.length) },
    { ...fast, keys: 'A'.repeat(96001) },
    { ...fast, handling: HANDLING - 1 },
    { ...fast, demo: true },
  ])
    await assert.rejects(challenge('a', submit(fake), store, calendar), (e) =>
      [400, 422].includes(e.status),
    )
  await assert.rejects(challenge('a', { ...submit(fast), course: 'gp.2.abc' }, store, calendar), {
    status: 409,
  })
  await assert.rejects(challenge('../a', submit(fast), store, calendar), { status: 400 })
  await assert.rejects(
    challenge('a', submit(fast), store, () => demo()),
    { status: 409 },
  )
  assert.equal((await challenge('a', undefined, store)).record, null)
})

test('conditional updates use the object version from compressed and plain responses', () => {
  assert.equal(objectTag('W/"a4"'), '"a4"')
  assert.equal(objectTag('"a4"'), '"a4"')
  assert.notEqual(objectTag('W/"a4"'), objectTag('"a5"'))
})
