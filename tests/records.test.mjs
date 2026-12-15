import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DAY, demo, iso, lastYear, raceDay } from '../src/calendar.ts'
import { course, dailyTrack } from '../src/course.ts'
import { HANDLING, idle } from '../src/drive.ts'
import { id, Replay, unpack } from '../src/replay.ts'
import { challenge as race, makeRecordAPI } from '../server/records.mjs'
import { githubOAuth } from '../server/github.mjs'
import { localStore, objectTag } from '../server/record-store.mjs'
import { drive } from '../tools/challenge.mjs'

const now = Date.parse('2026-12-14T23:59:59.999Z')
const calendar = (handle, options) => ({
  ...demo(),
  origin: 'github',
  handle,
  start: lastYear(options?.now ?? now),
})
const challenge = (handle, body, store, lookup = calendar, driver, when = now) =>
  race(handle, body, store, lookup, driver, when)
const track = course(dailyTrack(calendar('a')))
const slow = drive(track, 0, (c, input) => (c.ticks < 50 ? idle() : input))
const fast = drive(track)
const submit = (run) => ({ course: id(track.cal.data), run })
const disk = async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'git-gp-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return { store: localStore(dir), dir }
}

test('a verified record keeps its track for that UTC day, even if GitHub backfills contributions', async (t) => {
  const { store, dir } = await disk(t)
  assert.deepEqual(await challenge('A', undefined, store), { record: null })
  await assert.rejects(challenge('a', { ...submit(slow), driver: 'fake' }, store, calendar), {
    status: 401,
  })
  assert.deepEqual(await challenge('a', undefined, store), { record: null })
  const record = await challenge('A', submit({ ...slow, player: 'never shared' }), store, calendar, 'One')
  assert.equal(record.record.driver, 'One')
  assert.equal(record.won, true)
  assert.equal(record.previous, null)
  assert.deepEqual(record.record.run, slow)
  const fresh = localStore(dir)
  assert.deepEqual((await challenge('a', undefined, fresh)).record, record.record)
  const changed = () => ({ ...calendar('a'), counts: demo(1).counts })
  const improved = await challenge('a', submit(fast), fresh, changed, 'Two')
  assert.equal(improved.record.driver, 'Two')
  assert.equal(improved.won, true)
  assert.equal(improved.previous, slow.ms)
  assert.equal(improved.record.track.start, calendar('a').start)
  assert.deepEqual(improved.record.track.counts, calendar('a').counts)
  for (const r of [fast, slow]) {
    const res = await challenge('A', submit(r), store, changed, 'Other')
    assert.equal(res.record.driver, 'Two')
    assert.equal(res.won, false)
    assert.deepEqual(res.record.run, fast)
  }
  assert.equal((await challenge('b', undefined, store)).record, null)
  assert.equal((await challenge('b', submit(slow), store, calendar, 'One')).won, true)
  assert.deepEqual((await challenge('a', undefined, store)).record.run, fast)
})

test('midnight starts a clean track and standings without erasing the prior day', async (t) => {
  const { store, dir } = await disk(t)
  const yesterday = await challenge('a', submit(fast), store, calendar, 'Night')
  const midnight = now + 1
  const fresh = localStore(dir)
  const next = (body, driver) => challenge('A', body, fresh, calendar, driver, midnight)
  assert.equal((await next()).record, null)
  await assert.rejects(next(submit(fast), 'Late'), { status: 409 })
  assert.equal((await next()).record, null)
  const y = dailyTrack(calendar('a', { now: midnight }))
  assert.equal(raceDay(y), '2026-12-15')
  const today = course(y)
  const run = drive(today, 0, (c, input) => (c.ticks < 2400 ? idle() : input))
  assert(run.ms > fast.ms)
  const winner = await next({ course: id(y), run }, 'Morning')
  assert.equal(winner.won, true)
  assert.equal(winner.previous, null)
  assert.equal((await next()).record.driver, 'Morning')
  await assert.rejects(next(submit(fast), 'Late'), { status: 409 })
  assert.deepEqual((await challenge('a', undefined, fresh)).record, yesterday.record)
  assert.deepEqual(
    (await challenge('a', undefined, fresh, calendar, undefined, now + DAY)).record,
    winner.record,
  )
  assert.equal((await challenge('a', undefined, fresh, calendar, undefined, midnight + DAY)).record, null)
})

test('rollout honors a same-day legacy winner on the original road, then retires it', async (t) => {
  const { store } = await disk(t)
  const old = await readFile(new URL('fixtures/reverse-v4.gp', import.meta.url), 'utf8')
  const run = unpack(old).a[0]
  const entry = { track: calendar('a'), run, driver: 'Previous' }
  const path = 'gp-2-h4-a.json'
  assert(store.write(path, entry))
  const current = (await challenge('a', undefined, store)).record
  assert.deepEqual(current, entry)
  const original = course(entry.track)
  assert.equal(new Replay(original, current.run).result.finish, run.ms)
  const updated = await challenge(
    'a',
    { course: id(entry.track), run: drive(original) },
    store,
    () => assert.fail('changed road'),
    'Next',
  )
  assert.equal(updated.previous, run.ms)
  assert.equal(updated.won, true)
  assert.deepEqual(store.read(path).value, entry)
  assert.equal((await challenge('a', undefined, store)).record.driver, 'Next')
  assert.equal(updated.record.run.handling, HANDLING)
  assert.equal((await challenge('a', undefined, store, calendar, undefined, now + 1)).record, null)
  assert(store.write('gp-2-h4-b.json', { ...entry, track: calendar('b', { now: now - DAY }) }))
  assert.equal((await challenge('b', undefined, store)).record, null)
})

test('the v5 daily ghost keeps its original boosts until a quicker v6 lap replaces it', async (t) => {
  const { store } = await disk(t)
  // This driver earned boosts from the brake alone, which no longer charges Drift.
  const run = drive(track, 0, (_, input) => ({ ...input, drift: false }), 5)
  const entry = { track: track.cal.data, run, driver: 'First' }
  assert(store.write('gp-3-h4-2026-12-14-a.json', entry))
  const { record } = await challenge('a', undefined, store)
  assert.deepEqual(record, entry)
  const old = new Replay(track, record.run)
  assert.equal(old.result.boosts, 10)
  assert.equal(old.result.finish, 78871)
  assert.throws(() => new Replay(track, { ...run, handling: 6 }), /finish time/)
  const next = await challenge('a', submit(fast), store, () => assert.fail('changed road'), 'Next')
  assert.equal(next.won, true)
  assert.equal(next.previous, run.ms)
  assert.equal(next.record.run.handling, HANDLING)
  assert.deepEqual(next.record.track, entry.track)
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
    [fast, slow, fast, slow].map((r) =>
      challenge('a', submit(r), racing, calendar, r === fast ? 'Quick' : 'Slow'),
    ),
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
    await assert.rejects(challenge('a', submit(fake), store, calendar, 'Test'), (e) =>
      [400, 422].includes(e.status),
    )
  await assert.rejects(challenge('a', { ...submit(fast), course: 'gp.2.abc' }, store, calendar, 'Test'), {
    status: 409,
  })
  await assert.rejects(challenge('../a', submit(fast), store, calendar), { status: 400 })
  await assert.rejects(
    challenge('a', submit(fast), store, () => demo(), 'Test'),
    { status: 409 },
  )
  assert.equal((await challenge('a', undefined, store)).record, null)
})

test('conditional updates use the object version from compressed and plain responses', () => {
  assert.equal(objectTag('W/"a4"'), '"a4"')
  assert.equal(objectTag('"a4"'), '"a4"')
  assert.notEqual(objectTag('W/"a4"'), objectTag('"a5"'))
})
test('OAuth identity comes only from GitHub. No client name or login proof persists', async (t) => {
  const { store } = await disk(t)
  const origin = 'https://race.example'
  const config = { origin, clientId: 'local-app', secret: 'server-test-secret' }
  const proof = { code: 'code-for-test', verifier: 'v'.repeat(43) }
  const calls = []
  const auth = githubOAuth(config, async (url, options) => {
    calls.push(url)
    if (url === 'https://github.com/login/oauth/access_token') {
      const data = JSON.parse(options.body)
      assert.equal(data.client_secret, config.secret)
      assert.equal(data.client_id, config.clientId)
      assert.equal(data.redirect_uri, origin + '/')
      assert.equal(data.code_verifier, proof.verifier)
      assert.equal(options.redirect, 'error')
      if (data.code === 'denied-test') return Response.json({ error: 'bad_verification_code' })
      return Response.json({ access_token: 'example-only', scope: '' })
    }
    assert.equal(url, 'https://api.github.com/user')
    assert.equal(options.headers.Authorization, 'Bearer example-only')
    return Response.json({ id: 42, login: 'RaceDriver', email: 'unused@example.test' })
  })
  let clock = now
  const api = makeRecordAPI(store, calendar, auth, () => clock)
  const call = async (body, site = origin) => {
    let response
    const res = {
      setHeader() {},
      end(text) {
        response = { code: this.statusCode, data: JSON.parse(text) }
      },
    }
    await api(
      {
        method: body ? 'POST' : 'GET',
        body,
        url: '/api/record?user=a',
        socket: { remoteAddress: '127.0.0.1' },
        headers: { 'content-type': 'application/json', host: 'race.example', origin: site },
      },
      res,
    )
    return response
  }
  assert.deepEqual((await call()).data, { day: iso(now), record: null, clientId: 'local-app' })
  const lap = { ...submit(fast), day: iso(now), driver: 'fake', proof }
  assert.equal((await call({ ...lap, proof: null })).code, 401)
  assert.equal((await call(lap, 'https://other.example')).code, 403)
  assert.deepEqual(calls, [])
  assert.equal((await call({ ...lap, proof: { ...proof, code: 'denied-test' } })).code, 401)
  assert.equal((await call()).data.record, null)
  const posted = await call(lap)
  assert.equal(posted.code, 200)
  assert.deepEqual(posted.data.record, { track: track.cal.data, run: fast, driver: 'RaceDriver' })
  const saved = await call()
  assert.deepEqual(saved.data.record, posted.data.record)
  assert.equal(calls.length, 3)
  const key = Object.keys(saved.data).sort()
  assert.deepEqual(key, ['clientId', 'day', 'record'])
  clock++
  assert.equal((await call(lap)).code, 409)
  assert.equal(calls.length, 3, 'A stale submission must not redeem the OAuth code')
  assert.deepEqual((await call()).data, { day: iso(clock), record: null, clientId: 'local-app' })
  assert.equal((await call({ ...lap, day: iso(clock) })).code, 409)
  assert.equal((await call()).data.record, null)
})

test('old anonymous records remain playable until an authenticated driver beats them', async () => {
  let current = { track: track.cal.data, run: slow }
  const store = {
    read: () => ({ value: current, etag: 'old' }),
    write: (key, value) => {
      current = value
      return true
    },
  }
  assert.equal((await challenge('a', undefined, store)).record.driver, undefined)
  assert.equal((await challenge('a', submit(slow), store, calendar, 'Tied')).won, false)
  assert.equal(current.driver, undefined)
  assert.equal((await challenge('a', submit(fast), store, calendar, 'Faster')).won, true)
  assert.equal(current.driver, 'Faster')
})
