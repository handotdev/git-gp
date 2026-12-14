import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { HANDLING, idle } from '../src/drive.ts'
import { id, Replay, unpack } from '../src/replay.ts'
import { challenge, makeRecordAPI } from '../server/records.mjs'
import { githubOAuth } from '../server/github.mjs'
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

test('first verified driver sets a named record. New clients race that same frozen road after midnight', async (t) => {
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
  const changed = () => ({ ...calendar('a'), start: '2030-02-01' })
  const improved = await challenge('a', submit(fast), fresh, changed, 'Two')
  assert.equal(improved.record.driver, 'Two')
  assert.equal(improved.won, true)
  assert.equal(improved.previous, slow.ms)
  assert.equal(improved.record.track.start, calendar('a').start)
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

test('v4 records keep their driver, road and storage key until beaten under current handling', async (t) => {
  const { store } = await disk(t)
  const old = await readFile(new URL('fixtures/reverse-v4.gp', import.meta.url), 'utf8')
  const run = unpack(old).a[0]
  const entry = { track: calendar('a'), run, driver: 'Previous' }
  const path = 'gp-2-h4-a.json'
  assert(store.write(path, entry))
  const current = (await challenge('a', undefined, store)).record
  assert.deepEqual(current, entry)
  assert.equal(new Replay(track, current.run).result.finish, run.ms)
  const updated = await challenge('a', submit(fast), store, () => assert.fail('changed road'), 'Next')
  assert.equal(updated.previous, run.ms)
  assert.equal(updated.won, true)
  assert.equal(store.read(path).value.driver, 'Next')
  assert.equal(store.read(path).value.run.handling, HANDLING)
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
  const api = makeRecordAPI(store, calendar, auth)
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
  assert.deepEqual((await call()).data, { record: null, clientId: 'local-app' })
  const lap = { ...submit(fast), driver: 'fake', proof }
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
  assert.deepEqual(key, ['clientId', 'record'])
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
