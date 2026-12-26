// Exercise the actual browser SDK against an isolated, in-memory collector.
// No production token, GitHub traffic, clipboard writes or leaderboard submissions.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { gunzipSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer as viteServer } from 'vite'
import { demo, raceDay } from '../src/calendar.ts'
import { dailyTrack } from '../src/course.ts'
import { installRaces } from '../server/races.mjs'
import { browser } from './browser.mjs'

const events = []
const errors = []
const token = 'phc_local_analytics_fixture'
const track = { ...demo(), handle: 'private-racer', origin: 'github' }
const day = raceDay(track)
const clientId = 'oauth-fixture-client'
const secrets = [track.handle, 'private-code', 'private-query', 'private-input', 'private-winner', clientId]
const server = createServer(async (req, res) => {
  if (req.url === '/done') return res.end('done')
  if (!req.url.startsWith('/_gp-pitwall/')) return vite.middlewares(req, res)
  try {
    assert.equal(req.method, 'POST')
    assert.equal(new URL(req.url, base).pathname, '/_gp-pitwall/e/')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const raw = Buffer.concat(chunks)
    const body = JSON.parse((raw[0] === 31 ? gunzipSync(raw) : raw).toString())
    assert.equal(body.api_key, token)
    events.push(...body.batch)
  } catch (error) {
    errors.push(error.message)
  }
  res.setHeader('Content-Type', 'application/json')
  res.end('{"status":1}')
}).listen(0, '127.0.0.1')
await once(server, 'listening')
const rooms = installRaces(server)
server.on('upgrade', (req, socket, head) => {
  if (req.url === '/api/race') rooms.upgrade(req, socket, head)
})
const base = 'http://127.0.0.1:' + server.address().port
// Exercise the Vercel branch with the existing direct host still configured.
process.env.VERCEL = '1'
const vite = await viteServer({
  mode: 'test',
  server: { middlewareMode: true, hmr: { server } },
  define: {
    'import.meta.env.VITE_POSTHOG_TOKEN': JSON.stringify(token),
    'import.meta.env.VITE_POSTHOG_HOST': JSON.stringify('https://us.i.posthog.com'),
    'import.meta.env.VITE_ROOM_URL': "''",
    'import.meta.env.GP_MANAGED_ROOMS': false,
  },
})
const b = await browser()
const named = (name) => events.filter((e) => e.event === name)
async function received(name, count = 1) {
  for (let i = 0; i < 100 && named(name).length < count && !errors.length; i++) await delay(75)
  assert.deepEqual(errors, [])
  assert.equal(named(name).length, count, name + ' in ' + events.map((e) => e.event).join(', '))
  return named(name).at(-1).properties
}

async function page() {
  const p = await b.newPage({ viewport: { width: 1120, height: 760 } })
  p.setDefaultTimeout(15000)
  p.on('pageerror', (error) => errors.push(error.message))
  await p.context().route(/^https?:\/\/(?!127\.0\.0\.1:)/, (r) => {
    const url = new URL(r.request().url())
    if (url.origin === 'https://github.com' && url.pathname === '/login/oauth/authorize') {
      const state = url.searchParams.get('state')
      secrets.push(state)
      return r.fulfill({ status: 302, headers: { location: base + '/?code=private-code&state=' + state } })
    }
    errors.push('Unexpected outgoing request to ' + url.hostname)
    return r.abort()
  })
  await p.route('**/api/calendar?*', (r) =>
    r.request().url().includes('private-input')
      ? r.fulfill({ status: 404, json: { error: 'No calendar for private-input.' } })
      : r.fulfill({ json: track }),
  )
  await p.route('**/api/record?*', (r) => {
    const data = r.request().postDataJSON()
    if (data) secrets.push(data.proof.verifier, data.run.keys.slice(0, 50))
    return r.fulfill({
      headers: { Date: new Date(day).toUTCString() },
      json: data
        ? { day, won: true, record: { track: dailyTrack(track), run: data.run, driver: 'private-winner' } }
        : { day, clientId, record: null },
    })
  })
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } })
  })
  return p
}

async function multiplayer() {
  const host = await page()
  const guest = await page()
  const initial = named('multiplayer_invite_opened').length
  const starts = named('race_started').length
  const finishes = named('race_finished').length
  await host.route('**/api/calendar', (r) => r.fulfill({ json: track }))
  await host.goto(base)
  await host.locator('.player-choice label').nth(1).click()
  await host.fill('#user', track.handle)
  await host.click('#solo button')
  const invite = await host.locator('dialog input').inputValue()
  assert.equal(new URL(invite).pathname, '/race/join')
  await host.click('[data-pit=copy]')
  await guest.goto(invite)
  await guest.waitForSelector('[data-pit=join]')
  assert.equal((await received('multiplayer_room_created')).track_type, 'github')
  assert.equal((await received('multiplayer_invite_copied')).player_role, 'host')
  assert.equal((await received('multiplayer_invite_opened', initial + 1)).$pathname, '/room')
  assert.equal(named('multiplayer_joined').length, 0)
  await guest.click('[data-pit=join]')
  await host.waitForSelector('[data-pit=ready]:enabled')
  const [room] = rooms.pool.values()
  secrets.push(room.id, ...room.keys)
  assert.equal((await received('multiplayer_joined')).player_role, 'guest')
  // Interrupt the first grid. Even though the packet epoch changes, the
  // next launch still counts as a first race and only one start per seat.
  await host.click('[data-pit=ready]:enabled')
  await guest.waitForFunction(() => gp.friend.state.phase === 'grid')
  await guest.reload()
  await guest.waitForFunction(() => window.gp?.friend?.state?.ready[1])
  await host.click('[data-pit=ready]:enabled')
  for (const round of ['first', 'rematch']) {
    const second = round === 'rematch'
    if (second) await Promise.all([host, guest].map((p) => p.click('[data-pit=again]:enabled')))
    await host.waitForFunction(() => gp.friend.state.phase === 'race' && gp.friend.sim.base?.tick > 8)
    const n = second ? 4 : 2
    await received('race_started', starts + n)
    // On this isolated server only, drive the last few centimetres. Both
    // browsers still see real frames and the official finish from the room.
    for (const [i, car] of room.a.match.cars.entries()) {
      Object.assign(car, { s: room.a.track.length - 0.1, v: 35, u: i ? 3 : -3 })
      await received('race_finished', finishes + n - 1 + i)
      const finish = named('race_finished').at(-1).properties
      assert.equal(finish.player_role, i ? 'guest' : 'host')
      assert.equal(finish.lap_time_ms, car.finish)
    }
    const end = await received('multiplayer_round_ended', n / 2)
    assert.equal(end.player_role, 'host')
    assert.equal(end.end_reason, 'finish')
    assert.equal(end.round_type, round)
    for (const event of ['race_started', 'race_finished']) {
      const pair = named(event)
        .slice(-2)
        .map((e) => e.properties)
      assert.deepEqual(pair.map((p) => p.player_role).sort(), ['guest', 'host'])
      for (const props of pair) {
        assert.equal(props.race_mode, 'multiplayer')
        assert.equal(props.track_type, 'github')
        assert.equal(props.round_type, round)
      }
    }
  }
  // A restored result is not another finish or another invite open.
  await host.reload()
  await host.waitForSelector('dialog[data-page=result]')
  await Promise.all(
    [host, guest].map(async (p) => {
      await p.unrouteAll()
      await p.context().unrouteAll()
      await p.goto(base + '/done')
      await p.close()
    }),
  )
  assert.equal(named('multiplayer_room_created').length, 1)
  assert.equal(named('multiplayer_invite_opened').length, initial + 1)
  assert.equal(named('multiplayer_joined').length, 1)
  assert.equal(named('multiplayer_round_ended').length, 2)
  assert.equal(named('race_started').length, starts + 4)
  assert.equal(named('race_finished').length, finishes + 4)
}

try {
  const p = await page()
  await p.goto(base + '/?source=private-query')
  await p.waitForFunction(() => window.gp)
  await p.fill('#user', 'private-input')
  await p.hover('[data-do=example]')
  assert.equal((await received('$pageview')).$pathname, '/')
  assert.equal(named('track_requested').length, 0)
  await p.click('#solo button')
  assert.equal((await received('track_load_failed')).track_type, 'github')
  assert.equal(named('race_started').length, 0)
  await p.click('[data-do=example]')
  await p.waitForFunction(() => gp.view === 'race')
  await p.evaluate(() => gp.advance(gp.gridTicks))
  assert.equal((await received('track_requested', 2)).track_type, 'demo')
  assert.equal(named('race_started').length, 0)
  await p.evaluate(() => gp.advance(10))
  assert.equal((await received('race_started')).restart, false)
  await p.keyboard.press('r')
  await p.evaluate(() => gp.advance(20000))
  assert.equal((await received('race_started', 2)).restart, true)
  const finish = await received('race_finished')
  assert.equal(finish.track_type, 'demo')
  assert.equal(finish.lap_time_ms, await p.evaluate(() => gp.car.finish))
  await p.click('[data-do=share]')
  await p.click('[data-share=link]')
  assert.equal((await received('share_action')).method, 'link_copied')
  assert.equal(named('share_opened').length, 1)
  assert.equal(named('$pageview').length, 1)
  await p.keyboard.press('Escape')
  await p.click('.finish .toggle')
  await p.click('[data-do=watch]')
  await p.waitForFunction(() => gp.view === 'watch')
  await p.evaluate(() => gp.advance(20000))
  await p.goto(base + '/' + track.handle + '?source=private-query')
  await p.waitForFunction(() => window.gp?.view === 'race')
  assert.equal((await received('$pageview', 2)).$pathname, '/:username')
  await p.evaluate(() => gp.advance(20000))
  assert.equal((await received('race_finished', 2)).race_mode, 'daily')
  assert.equal(named('race_started').length, 3)
  assert.equal(named('record_claimed').length, 0)
  await p.click('[data-do=signIn]')
  await p.waitForFunction(() => window.gp?.standing.driver === 'private-winner')
  await received('record_claim_started')
  await received('record_claimed')
  assert.equal((await received('$pageview', 3)).$pathname, '/results')
  assert.equal(named('race_finished').length, 2)
  await p.evaluate(() => gp.assets)
  // Let Chrome finish the final unload beacon without Playwright intercepting it.
  await p.unrouteAll()
  await p.context().unrouteAll()
  await p.goto(base + '/done')
  await received('$pageleave', 3)
  await p.close()

  const guest = await page()
  const privateInvite = 'abcdef' + 'private-invite'.padEnd(26, 'x')
  secrets.push(privateInvite)
  await guest.goto(base + '/#race=' + privateInvite)
  await guest.waitForSelector('[data-pit=join]')
  assert.equal((await received('$pageview', 4)).$pathname, '/room')
  await guest.click('[data-pit=join]')
  assert.equal((await received('multiplayer_room_failed')).failure_reason, 'expired')
  await guest.unrouteAll()
  await guest.context().unrouteAll()
  await guest.goto(base + '/done')
  await received('$pageleave', 4)
  await guest.close()

  await multiplayer()

  const blocked = await page()
  await blocked.route('**/src/posthog.ts*', (r) => r.abort())
  await blocked.goto(base)
  await blocked.click('[data-do=example]')
  await blocked.waitForFunction(() => window.gp?.view === 'race')
  await blocked.evaluate(() => gp.advance(20000))
  assert.equal(await blocked.evaluate(() => gp.view), 'podium')
  await blocked.close()
  assert(named('$web_vitals').some((e) => typeof e.properties.$web_vitals_FCP_value === 'number'))
  const total = events.length
  for (const key of ['globalPrivacyControl', 'doNotTrack']) {
    const optedOut = await page()
    await optedOut.addInitScript((key) => {
      Object.defineProperty(navigator, key, { value: key === 'doNotTrack' ? '1' : true })
    }, key)
    await optedOut.goto(base)
    await optedOut.waitForFunction(() => window.gp)
    await optedOut.goto(base + '/race/join#race=' + privateInvite)
    await optedOut.click('[data-pit=join]')
    await optedOut.waitForSelector('dialog[data-page=error]')
    await optedOut.close()
  }
  assert.equal(events.length, total)
  assert.deepEqual(errors, [])
  const payload = JSON.stringify(events)
  for (const secret of secrets) assert(!payload.includes(secret), 'Private data in analytics')
  for (const { event, properties } of events) {
    if (event.startsWith('multiplayer_')) {
      assert.equal(properties.race_mode, 'multiplayer')
      assert(['host', 'guest'].includes(properties.player_role))
    }
    assert.equal(properties.$process_person_profile, false)
    assert.equal(properties.$current_url, base + properties.$pathname)
    assert(['/', '/:username', '/results', '/room'].includes(properties.$pathname))
  }
  console.log('Local analytics verified', events.map((e) => e.event).join(', '))
} finally {
  await b.close()
  await vite.close()
  server.close()
}
