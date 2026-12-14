import { test } from 'node:test'
import assert from 'node:assert/strict'
import { describe, demo, importYear, sameYear, year, iso, DAY } from '../src/calendar.ts'
import { calendarAPI, lookup, normalize, profileDays } from '../server/calendar.mjs'
const today = Date.UTC(2026, 11, 13, 17)
const start = Date.UTC(2025, 11, 13)
const all = Array.from({ length: 365 }, (_, i) => ({
  date: iso(start + i * DAY),
  contributionCount: i % 5,
  contributionLevel: ['NONE', 'FIRST_QUARTILE', 'SECOND_QUARTILE', 'THIRD_QUARTILE', 'FOURTH_QUARTILE'][
    i % 5
  ],
}))
const graph = {
  data: {
    user: {
      login: 'unit',
      contributionsCollection: { contributionCalendar: { weeks: [{ contributionDays: all }] } },
    },
  },
}
test('a prepared world can be reused only with matching data, version and labels', () => {
  const a = demo()
  assert(sameYear(a, year(a)))
  assert(sameYear(a, demo()))
  const counts = a.counts.slice()
  counts[364]++
  const levels = a.counts.map((n) => (n ? 1 : 0))
  for (const key of [
    { counts },
    { levels },
    { origin: 'import' },
    { generator: 1 },
    { handle: 'friend' },
    { start: '2023-12-14' },
  ])
    assert(!sameYear(a, { ...a, ...key }))
  const b = { ...a, levels }
  assert(sameYear(b, year(b)))
  const darker = year(b)
  darker.levels[0] = 4
  assert(!sameYear(b, darker))
})

test('UTC day boundaries and padded seven-day columns', () => {
  for (let i = 0; i < 7; i++) {
    const y = year({ ...demo(), start: iso(Date.UTC(2024, 0, 1) + i * DAY) })
    const cal = describe(y)
    assert.equal(cal.days.length, 365)
    assert.equal(cal.days[364].w, 52)
    assert.equal(cal.days[0].r, new Date(y.start).getUTCDay())
    for (const d of cal.days) {
      assert.equal(d.r, new Date(d.date).getUTCDay())
      assert.equal(d.w * 7 + d.r, d.id + cal.pad)
    }
  }
})
test('ties choose the first event and a single day has a crown', () => {
  let c = describe({
    ...demo(2),
    counts: Array.from({ length: 365 }, (_, i) => ([0, 1, 2, 50, 51, 52].includes(i) ? 8 : 0)),
  })
  assert.equal(c.peak, 0)
  assert.deepEqual(c.streak, { start: 0, length: 3 })
  const empty = describe(demo(2))
  assert.equal(empty.peak, -1)
  assert.equal(empty.streak, undefined)
  assert.equal(empty.gaps[0].length, 365)
})
test('import plain and GraphQL, reject malformed calendars', () => {
  const a = importYear({ ...demo(), origin: 'github' })
  assert.equal(a.origin, 'import')
  assert.equal(importYear(graph).counts[2], 2)
  assert.equal(importYear({ handle: 'zzz', contributions: all }).start, iso(start))
  for (const data of [
    { handle: 'javascript:1' },
    { handle: '@name' },
    { handle: 'a--b' },
    { start: '2026-02-29' },
    { counts: [] },
    { counts: Array(365) },
    { counts: Array(365).fill(-1) },
    { counts: Array(365).fill(2 ** 32) },
    { levels: [4] },
    { levels: Array(365).fill(0) },
  ])
    assert.throws(() => importYear({ ...demo(), ...data }))
  assert.throws(() =>
    importYear({ handle: 'bad', contributions: all.map((d, i) => (i === 1 ? all[2] : d)) }),
  )
})
test('GraphQL adapter uses variables, 365 completed UTC days and strips auth', async () => {
  let count = 0
  const y = await lookup('Unit', {
    now: today,
    token: 'unit-test-placeholder',
    request: async (url, q) => {
      assert.equal(url, 'https://api.github.com/graphql')
      const { query, variables } = JSON.parse(q.body)
      assert.equal(variables.start, '2025-12-13T00:00:00Z')
      assert.equal(variables.end, '2026-12-12T23:59:59Z')
      assert.equal(variables.login, 'Unit')
      assert.ok(!query.includes('Unit'))
      count++
      return Response.json(graph)
    },
  })
  assert.equal(count, 1)
  assert.equal(y.counts.length, 365)
  assert.equal(y.source, 'graphql')
  assert.ok(!JSON.stringify(y).includes('placeholder'))
})
test('profile parser needs every tooltip and every date', async () => {
  function html(y) {
    return Array.from({ length: 365 }, (_, i) => {
      const date = iso(Date.UTC(y, 0, 1) + i * DAY)
      return (
        '<td id="day-' +
        i +
        '" data-date="' +
        date +
        '" data-level="' +
        (i === 0 ? 4 : 0) +
        '"></td><tool-tip for="day-' +
        i +
        '">' +
        (i === 0 ? '1,432' : 'No') +
        ' contributions on January 1st.</tool-tip>'
      )
    }).join('')
  }
  const y = await lookup('sample', {
    now: today,
    token: null,
    profile: true,
    request: async (url, opts) => {
      assert.ok(!opts.headers.Authorization)
      return new Response(html(Number(new URL(url).searchParams.get('from').slice(0, 4))))
    },
  })
  assert.equal(
    y.counts.reduce((a, b) => a + b),
    1432,
  )
  assert.equal(y.start, iso(start))
  assert.equal(y.source, 'profile')
  const missing = profileDays(html(2025).replace('1,432 contributions', 'unknown'))
  assert.throws(() => normalize(missing, 'sample', Date.UTC(2025, 0, 1), 'profile'))
  assert.throws(() => profileDays('unavailable'))
})
test('missing, limits, outages and incomplete calendars never become empty courses', async () => {
  for (const [body, status, code] of [
    [{ data: { user: null } }, 200, 404],
    [{ errors: [{ type: 'RATE_LIMITED' }] }, 200, 429],
    [{ errors: [{ type: 'NOT_FOUND' }] }, 200, 404],
    [{}, 401, 503],
    [{}, 403, 503],
    [{}, 429, 429],
    [{}, 500, 503],
    [{ data: { user: {} } }, 200, 502],
  ]) {
    await assert.rejects(
      lookup('valid', { token: 'fixture', request: async () => Response.json(body, { status }) }),
      (e) => e.code === code,
    )
  }
  await assert.rejects(lookup('x/y'), (e) => e.code === 400)
  await assert.rejects(lookup('test', { token: null, profile: false }), (e) => e.code === 503)
  await assert.rejects(
    lookup('test', {
      token: 'a',
      request: async () => {
        throw Error('secret')
      },
    }),
    (e) => e.code === 503 && !e.message.includes('secret'),
  )
})
test('cache coalesces duplicates and never caches a slow lookup beyond midnight UTC', async (t) => {
  const prev = global.fetch,
    access = process.env.GP_PUBLIC_TOKEN
  let clock = Date.parse('2028-03-01T23:59:56Z')
  t.mock.method(Date, 'now', () => clock)
  let delay = 0
  let policy
  let first
  let n = 0
  try {
    global.fetch = async (url, o) => {
      n++
      clock += delay
      const day = Date.parse(JSON.parse(o.body).variables.start)
      const contributionDays = all.map((c, i) => ({ ...c, date: iso(day + i * DAY) }))
      return Response.json({
        data: {
          user: { contributionsCollection: { contributionCalendar: { weeks: [{ contributionDays }] } } },
        },
      })
    }
    process.env.GP_PUBLIC_TOKEN = 'test-placeholder'
    const run = (user = 'TEST') =>
      calendarAPI(
        {
          url: '/api/calendar?user=' + user,
          method: 'GET',
          headers: {},
          socket: { remoteAddress: 'fixture' },
        },
        {
          setHeader(name, value) {
            if (name === 'Cache-Control') policy = value
          },
          end(text) {
            assert.equal(JSON.parse(text).counts.length, 365)
            first = JSON.parse(text).start
            assert.ok(!text.includes('placeholder'))
          },
        },
      )
    await Promise.all([run(), run()])
    await run()
    assert.equal(n, 1)
    assert.match(policy, /s-maxage=4$/)
    clock += 3500
    await run()
    assert.equal(policy, 'no-store')
    const previous = first
    delay = 1000
    await run('MIDNIGHT')
    assert.equal(first, previous)
    assert.equal(policy, 'no-store')
    await run('MIDNIGHT')
    assert.notEqual(first, previous)
    assert.match(policy, /s-maxage=1200$/)
    assert.equal(n, 3)
  } finally {
    global.fetch = prev
    if (access === undefined) delete process.env.GP_PUBLIC_TOKEN
    else process.env.GP_PUBLIC_TOKEN = access
  }
})
