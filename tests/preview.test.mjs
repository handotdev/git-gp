import { test } from 'node:test'
import assert from 'node:assert/strict'
import { routingWindow, provision } from '../server/preview.mjs'
import { invite } from '../server/invite.mjs'
import { acceptsDiscovery, acceptsSocket, arenaOrigins } from '../server/hosting.mjs'
import { fixture } from './socket-pair.mjs'

const interval = 40 * 60_000
const wall = 100000 * interval
const window = routingWindow(undefined, wall)
const options = {
  origin: 'https://preview.example',
  deployment: 'sample-test',
  archive: 'YQ==',
  token: 'test',
  window,
}

const production = { VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'www.git.gp' }
const sites = ['https://www.git.gp', 'https://git-gp.vercel.app']

test('only the production project and opted-in previews bundle a managed arena', () => {
  for (const primary of ['www.git.gp', 'git.gp', 'git-gp.vercel.app'])
    assert.deepEqual(arenaOrigins({ ...production, VERCEL_PROJECT_PRODUCTION_URL: primary }), sites)
  const preview = { ...production, VERCEL_ENV: 'preview', VERCEL_URL: 'sample.vercel.app' }
  assert.deepEqual(arenaOrigins({ ...preview, GP_PREVIEW_RACES: '1' }), ['https://sample.vercel.app'])
  for (const env of [
    {},
    preview,
    { ...production, VITE_ROOM_URL: 'wss://my-server.example/api/room' },
    { ...production, VERCEL_PROJECT_PRODUCTION_URL: 'www.git.gp.example', GP_PREVIEW_RACES: '1' },
    { ...production, VERCEL_ENV: 'development' },
  ])
    assert.deepEqual(arenaOrigins(env), [])
})

test('room discovery only accepts explicit same-origin requests on a configured site', () => {
  const origins = arenaOrigins(production)
  for (const origin of sites) {
    const headers = {
      host: new URL(origin).host,
      origin,
      'x-gp-rooms': '1',
      'sec-fetch-site': 'same-origin',
    }
    const discover = (patch, method = 'POST') =>
      acceptsDiscovery({ headers: { ...headers, ...patch }, method }, origins)
    assert(discover({}))
    assert(discover({ 'sec-fetch-site': undefined }))
    assert(!discover({}, 'GET'))
    assert(!discover({ 'x-gp-rooms': undefined }))
    assert(!discover({ 'sec-fetch-site': 'cross-site' }))
    assert(!discover({ origin: sites.find((s) => s !== origin) }))
    assert(!discover({ host: 'other.example', 'x-forwarded-host': headers.host }))
    assert(!discover({ host: 'other.example', origin: 'https://other.example' }))
    assert(!discover({ origin: 'http://' + headers.host }))
  }
  assert(acceptsSocket({ host: 'localhost:4321', origin: 'http://localhost:4321' }, ''))
  assert(!acceptsSocket({ host: 'localhost:4321', origin: 'http://localhost:1234' }, ''))
  assert(!acceptsSocket({ host: 'localhost:4321' }, ''))
})

test('production aliases share an owner and exact socket allowlist, isolated from preview', async (t) => {
  const { wire, calls, registry } = hosted()
  const origin = arenaOrigins(production).join(',')
  const live = { ...options, origin, deployment: 'prod-test' }
  const owner = await provision(live, wire)
  assert.equal(await provision({ ...live, join: true }, wire), owner)
  assert.equal(registry.size, 1)
  const allowed = calls.find((m) => m.path.endsWith('/cmd')).payload.env.GP_ALLOWED_ORIGIN
  assert.equal(allowed, sites.join(','))
  assert.notEqual(await provision(options, wire), owner)
  assert.equal(registry.size, 2)
  const old = process.env.GP_ALLOWED_ORIGIN
  t.after(() => {
    if (old === undefined) delete process.env.GP_ALLOWED_ORIGIN
    else process.env.GP_ALLOWED_ORIGIN = old
  })
  process.env.GP_ALLOWED_ORIGIN = allowed
  const { open } = await fixture(t)
  for (const bad of ['http://www.git.gp', 'https://www.git.gp.example', options.origin, 'null'])
    await assert.rejects(open(null, bad))
  const host = await open({ t: 'create', date: null }, sites[0])
  const red = await host.get('seat')
  const guest = await open({ t: 'join', id: red.id }, sites[1])
  const blue = await guest.get('seat')
  assert.equal(red.seat, 0)
  assert.equal(blue.seat, 1)
  assert.equal(red.id, blue.id)
})

function hosted() {
  const calls = [],
    registry = new Map()
  const response = (status, value) => new Response(value ? JSON.stringify(value) : null, { status })
  const wire = async (url, init) => {
    const dest = new URL(url)
    if (dest.pathname === '/health') {
      assert(dest.hostname.endsWith('.vercel.run'))
      assert(!init.headers?.authorization)
      return new Response('git.gp')
    }
    assert.equal(dest.origin, 'https://api.vercel.com')
    assert(!dest.searchParams.has('resume'))
    const payload = typeof init.body === 'string' ? JSON.parse(init.body) : null
    calls.push({ path: dest.pathname, method: init.method, payload })
    if (init.method === 'GET') {
      const found = registry.get(dest.pathname.split('/').at(-1))
      return found ? response(200, found) : response(404)
    }
    if (dest.pathname === '/v4/sandboxes') {
      if (registry.has(payload.name)) return response(409)
      const sandbox = {
        session: { id: 'sess', startedAt: Date.now(), timeout: payload.timeout, status: 'running' },
        routes: [{ port: 4267, url: 'https://example-' + registry.size + '.vercel.run' }],
      }
      registry.set(payload.name, sandbox)
      return response(200, sandbox)
    }
    assert.match(dest.pathname, /\/v2\/sandboxes\/sessions\/sess\/(fs\/write|cmd|extend-timeout)$/)
    return response(204)
  }
  return { wire, calls, registry }
}

test('preview invites keep their owner through the window boundary with only a coarse public routing hint', async () => {
  const hint = invite('x'.repeat(32), window)
  assert.equal(hint.length, 32)
  assert.equal(hint.slice(6).length, 26)
  assert.equal(invite('a'.repeat(36), window).length, 36)
  assert.equal(routingWindow(hint.slice(0, 6), wall + interval + 1), window)
  assert.notEqual(routingWindow(undefined, wall + interval), window)
  assert.equal(routingWindow(window, wall + 2 * interval), null)
  for (const invalid of [
    hint,
    'x?',
    '00000.',
    [],
    0,
    window + '1',
    routingWindow(undefined, wall + interval),
  ])
    assert.equal(routingWindow(invalid, wall), null)
  const { wire, calls } = hosted()
  assert.equal(await provision({ ...options, join: true }, wire), null)
  assert(calls.every((v) => v.method === 'GET'))
  const a = await provision(options, wire)
  const late = await provision({ ...options, window: routingWindow(undefined, wall + interval) }, wire)
  const b = await provision({ ...options, join: true }, wire)
  assert.equal(a, b)
  assert.notEqual(a, late)
  assert.equal(calls.filter((m) => m.path === '/v4/sandboxes').length, 2)
  const creation = calls.find((m) => m.path === '/v4/sandboxes').payload
  assert.equal(creation.persistent, false)
  assert.equal(creation.resources.vcpus, 1)
  assert.deepEqual(creation.networkPolicy, { mode: 'deny-all' })
  assert.deepEqual(calls.find((m) => m.path.endsWith('/cmd')).payload.env, {
    GP_ALLOWED_ORIGIN: options.origin,
    GP_ROOM_WINDOW: window,
  })
})

test('concurrent cold starts converge and only a new host can extend a warm window', async () => {
  const { wire, calls, registry } = hosted()
  const endpoints = await Promise.all([provision(options, wire), provision(options, wire)])
  assert.equal(endpoints[0], endpoints[1])
  assert.equal(calls.filter((c) => c.path.endsWith('/cmd')).length, 1)
  assert.equal(registry.size, 1)
  const session = [...registry.values()][0].session
  session.startedAt -= 20 * 60000
  await provision({ ...options, join: true }, wire)
  assert(!calls.some((c) => c.path.endsWith('/extend-timeout')))
  await provision(options, wire)
  assert(calls.at(-1).path.endsWith('/extend-timeout'))
  session.status = 'stopped'
  assert.equal(await provision({ ...options, join: true }, wire), null)
  assert.equal(calls.at(-1).method, 'GET')
})
