// Exercise real GET, POST and disk persistence in a throwaway local
// championship. No test drives are ever sent to a public leaderboard.
import { browser, base } from './browser.mjs'
import { createServer } from 'node:http'
import { githubOAuth } from '../server/github.mjs'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { makeRecordAPI } from '../server/records.mjs'
import { localStore } from '../server/record-store.mjs'
import { DAY, demo, lastYear, raceDay } from '../src/calendar.ts'
import { time } from '../src/drive.ts'

if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw Error('Run against local npm run dev only.')
const dir = await mkdtemp(join(tmpdir(), 'gp-world-'))
let current = { ...demo(), origin: 'github', handle: 'pilot' }
let clock = Date.parse(raceDay(current)) + DAY / 2
const codes = new Map()
let authorizing = 'FirstRacer'
const server = createServer((req, res) => api(req, res)).listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const oauth = githubOAuth({ origin, clientId: 'gitgp-test', secret: 'test-only' }, async (url, options) => {
  if (url.endsWith('/access_token')) {
    const { code, code_verifier } = JSON.parse(options.body)
    assert(codes.has(code))
    assert.equal(createHash('sha256').update(code_verifier).digest('base64url'), codes.get(code))
    codes.delete(code)
    return Response.json({ access_token: 'fixture', scope: '' })
  }
  assert.equal(url, 'https://api.github.com/user')
  return Response.json({ login: authorizing, id: 12 })
})
const api = makeRecordAPI(
  localStore(dir),
  async (handle) => ({ ...current, handle }),
  oauth,
  () => clock,
)
const b = await browser(),
  errors = []
const root = process.env.OUT || '.work/records-check'
await mkdir(root, { recursive: true })
let posts = 0
async function open(user, phone = false, offline = false, direct = false) {
  const p = await b.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: phone,
    isMobile: phone,
  })
  p.setDefaultTimeout(12500)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/api/calendar?*', (r) =>
    r.fulfill({
      json: {
        ...current,
        ...(offline ? { start: lastYear() } : {}),
        handle: new URL(r.request().url()).searchParams.get('user').toLowerCase(),
      },
    }),
  )
  await p.route('**/api/record?*', async (r) => {
    if (offline) return r.abort()
    const req = r.request()
    if (req.method() === 'POST') posts++
    const response = await fetch(origin + '/api/record' + new URL(req.url()).search, {
      method: req.method(),
      body: req.postData() || undefined,
      headers: { origin, 'Content-Type': 'application/json' },
    })
    await r.fulfill({
      status: response.status,
      headers: { Date: new Date(clock).toUTCString() },
      json: await response.json(),
    })
  })
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        async writeText(s) {
          window.copy = s
        },
      },
    })
  })
  await p.route('https://github.com/login/oauth/authorize*', async (r) => {
    const q = new URL(r.request().url()).searchParams
    assert.equal(q.get('client_id'), 'gitgp-test')
    assert.equal(q.get('redirect_uri'), base + '/')
    assert.equal(q.has('scope'), false)
    assert.equal(q.get('code_challenge_method'), 'S256')
    const code = 'test-code-' + posts
    codes.set(code, q.get('code_challenge'))
    const params = new URLSearchParams({ state: q.get('state') })
    if (authorizing === 'cancel') params.set('error', 'access_denied')
    else params.set('code', code)
    await r.fulfill({ status: 302, headers: { location: base + '/?' + params } })
  })
  await p.goto(direct ? base + '/' + user : base)
  if (!direct) {
    await p.waitForFunction(() => window.gp?.view === 'home')
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
    })
    await p.fill('#user', user)
    await p.click('#solo button')
  }
  await p.waitForFunction(() => window.gp?.view === 'race')
  assert.equal(p.url(), base + '/' + user.toLowerCase())
  await p.evaluate(() => gp.freeze())
  const state = () => p.evaluate(() => gp.standing)
  const snap = async (name) =>
    p.screenshot({ path: root + '/' + name + '.jpg', quality: 94, animations: 'disabled' })
  const drive = async (delay) => {
    await p.evaluate((delay) => {
      gp.advance(gp.gridTicks)
      if (delay) gp.advance(delay, null)
      gp.advance(20000)
    }, delay)
    await p.waitForFunction(
      () => gp.view === 'podium' && gp.standing.status && !gp.standing.status.includes('Verifying'),
    )
    const result = await p.evaluate(() => ({
      finish: gp.car.finish,
      ...gp.standing,
      copy: document.querySelector('.lap').innerText,
    }))
    assert(!result.copy.includes('Verifying'))
    console.log(result)
    return result
  }
  const publish = async (login) => {
    authorizing = login
    await p.click('[data-do=signIn]')
    await p.waitForFunction(
      (login) =>
        window.gp?.view === 'podium' &&
        (login === 'cancel'
          ? document.querySelector('#toast')?.innerText.includes('not published')
          : gp.standing.driver === login),
      login,
    )
    assert.equal(new URL(p.url()).search, '')
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
      gp.advance(0)
    })
  }
  return { p, state, snap, drive, publish }
}
try {
  const first = await open('Pilot')
  assert.equal((await first.state()).ghost, undefined)
  assert.equal((await first.state()).time, undefined)
  await first.p.keyboard.press('Escape')
  assert.equal(await first.p.locator('[data-do=ghost]').count(), 0)
  await first.p.click('[data-do=resume]')
  await first.p.evaluate(() => gp.advance(104))
  await first.snap('opening')
  const one = await first.drive(120)
  assert.equal(one.status, 'New record')
  assert.equal(await first.p.innerText('.record-badge'), 'New record')
  assert(await first.p.locator('.record-badge .icon').isVisible())
  assert.equal(await first.p.innerText('.claim p'), "Sign in with GitHub to claim today's record.")
  assert.equal(posts, 0)
  await first.snap('offer')
  assert.match(one.copy, /@pilot/)
  await first.p.keyboard.press('Enter')
  assert(await first.p.locator('[data-do=signIn]').isVisible())
  await first.p.click('[data-do=decline]')
  assert.match(await first.p.innerText('.lap'), /Saved locally/)
  assert(await first.p.locator('[data-do=share]').isVisible())
  assert.equal((await first.state()).record, undefined)
  await first.p.click('.finish .toggle')
  await first.p.click('[data-do=claim]')
  await first.publish('cancel')
  assert.equal(posts, 0)
  assert.equal(await first.p.innerText('.lap h1'), time(one.finish))
  await first.p.click('.finish .toggle')
  await first.p.click('[data-do=claim]')
  await first.publish('FirstRacer')
  assert.equal((await first.state()).status, 'New record')
  assert.equal(await first.p.innerText('.record-badge'), 'New record')
  assert.match(await first.p.innerText('.lap'), /@FirstRacer/)
  assert.match(await first.p.innerText('.lap'), /Today's record/)
  await first.snap('first')
  await first.p.click('[data-do=rematch]')
  assert.equal((await first.state()).ghost, '@FirstRacer')
  assert.equal((await first.state()).time, one.finish)
  await first.p.close()
  const second = await open('PILOT', false, false, true)
  assert.equal((await second.state()).time, one.finish)
  await second.p.evaluate(() => gp.advance(100))
  await second.snap('world')
  await second.p.evaluate(() => gp.advance(gp.gridTicks + 590))
  await second.snap('chase')
  // This ghost is behind the player. Check the mirror pass itself since
  // its visibility is restored to the chase camera's value after drawing.
  const rearGhost = () =>
    second.p.evaluate(() => {
      const { renderer, scene, cars } = gp.world
      const draw = renderer.render
      let seen
      renderer.render = function (world, camera) {
        if (world === scene && !cars.vehicle.visible) seen = cars.ghost.visible
        draw.call(this, world, camera)
      }
      try {
        gp.advance(0)
        return seen
      } finally {
        renderer.render = draw
      }
    })
  await second.p.keyboard.down('b')
  assert.equal(await rearGhost(), true)
  await second.snap('mirror-on')
  await second.p.keyboard.press('Escape')
  await second.p.click('[data-do=ghost]')
  await second.p.click('[data-do=resume]')
  assert.equal(await rearGhost(), false)
  await second.snap('mirror-off')
  await second.p.keyboard.up('b')
  const two = await second.drive(0)
  assert(two.finish < one.finish)
  assert.match(two.copy, /New record/)
  assert.equal(posts, 1)
  await second.publish('FastPilot')
  assert.equal(await second.p.innerText('.record-badge'), 'New record')
  assert.match(await second.p.innerText('.lap'), /@FastPilot/)
  await second.snap('improved')
  assert.match(second.p.url(), /#record=a0[.]/)
  await second.p.reload()
  await second.p.waitForFunction(() => window.gp?.view === 'podium')
  assert.equal((await second.state()).record, two.finish)
  assert.equal(await second.p.innerText('.lap-status'), "Today's record")
  assert.equal(await second.p.locator('.record-badge').count(), 0)
  assert.equal(posts, 2)
  await second.p.click('[data-do=share]')
  await second.p.click('[data-share=link]')
  const world = await second.p.inputValue('#link')
  assert.equal(world, base + '/pilot')
  await second.p.waitForSelector('.share-print img:visible')
  await second.snap('share')
  assert.equal(await second.p.evaluate(() => window.copy), world)
  await second.p.close()
  // Later same-day GitHub edits must not move the track under a ghost.
  current = { ...current, counts: demo(1).counts }
  const fourth = await open('pilot')
  await fourth.p.evaluate(() => {
    gp.advance(gp.gridTicks)
    gp.advance(21, null)
    gp.advance(612)
  })
  await fourth.snap('trailing')
  const showGhost = fourth.p.getByRole('switch', { name: 'Show ghost car' })
  const visible = () => fourth.p.evaluate(() => gp.world.cars.ghost.visible)
  const original = await fourth.p.evaluate(() => [gp.car, gp.standing])
  assert(await visible())
  await fourth.p.keyboard.press('Escape')
  assert(await showGhost.isChecked())
  await fourth.snap('ghost-on')
  await showGhost.click()
  assert(!(await showGhost.isChecked()))
  await fourth.snap('ghost-off')
  await fourth.p.click('[data-do=resume]')
  assert(!(await visible()))
  await fourth.snap('clear-track')
  await fourth.p.keyboard.press('m')
  assert(!(await visible()))
  await fourth.p.click('[data-do=resume]')
  await fourth.p.keyboard.press('f')
  assert(!(await visible()))
  await fourth.p.click('[data-do=resume]')
  assert.deepEqual(await fourth.p.evaluate(() => [gp.car, gp.standing]), original)
  await fourth.p.keyboard.press('Escape')
  await showGhost.press('Space')
  assert(await showGhost.isChecked())
  await fourth.p.click('[data-do=resume]')
  assert(await visible())
  assert.deepEqual(await fourth.p.evaluate(() => [gp.car, gp.standing]), original)
  console.log('Record ghost is optional. Timing and position survive hiding, map, photo and restoring.')
  const slower = await fourth.drive(0)
  assert.equal(slower.finish - two.finish, 175)
  assert(slower.copy.includes('+0.175 s'))
  assert(slower.copy.includes("Today's record"))
  assert.equal(slower.record, two.finish)
  assert.equal(await fourth.p.locator('.record-badge').count(), 0)
  await fourth.snap('behind')
  await fourth.p.click('.finish .toggle')
  await fourth.p.click('[data-do=timing]')
  assert.equal(await fourth.p.innerText('.slip-key .peer'), '@FastPilot')
  await fourth.snap('named-timing')
  await fourth.p.close()
  const third = await open('pilot', true)
  const info = await third.state()
  assert.equal(info.start, current.start)
  assert.equal(info.time, two.finish)
  assert.equal(info.ghost, '@FastPilot')
  await third.p.evaluate(() => gp.advance(105))
  await third.snap('portrait')
  await third.p.evaluate(() => gp.advance(gp.gridTicks))
  await third.p.click('[data-do=pause]')
  const toggle = third.p.getByRole('switch', { name: 'Show ghost car' })
  assert(await toggle.isChecked())
  await third.snap('portrait-pause')
  await toggle.tap()
  assert(!(await toggle.isChecked()))
  await third.p.reload()
  await third.p.waitForFunction(() => window.gp?.view === 'race')
  assert.equal((await third.state()).time, two.finish)
  await third.p.evaluate(() => {
    gp.freeze()
    gp.advance(gp.gridTicks)
  })
  await third.p.click('[data-do=pause]')
  assert(!(await toggle.isChecked()))
  await toggle.tap()
  await third.p.click('[data-do=resume]')
  await third.p.evaluate(() => {
    gp.freeze()
    gp.advance(gp.gridTicks + 590)
  })
  await third.snap('portrait-race')
  const three = await third.drive(0)
  assert(three.finish >= two.finish)
  assert.equal(await third.p.locator('.record-badge').count(), 0)
  assert.match(three.copy, /@FastPilot/)
  assert.equal(posts, 2)
  await third.snap('slower')
  await third.p.click('[data-do=share]')
  await third.p.click('[data-share=link]')
  assert.equal(await third.p.inputValue('#link'), world)
  await third.p.waitForSelector('.share-print img:visible')
  await third.snap('portrait-share')
  await third.p.click('article [data-do=close]')
  assert.equal(await third.p.locator('[data-do=latest]').count(), 0)
  const late = await open('pilot')
  const originalRoad = await late.p.evaluate(() => gp.track.knots.map((k) => k.z))
  clock += DAY
  current = { ...current, start: lastYear(clock), counts: demo().counts.slice(1).concat(0) }
  const closed = await late.drive(0)
  assert.match(closed.status, /closed/)
  assert.equal(await late.p.locator('[data-do=signIn]:visible').count(), 0)
  await late.p.close()
  await third.p.reload()
  await third.p.waitForFunction(() => window.gp?.view === 'podium')
  assert.match(await third.p.innerText('.lap-note'), /closed/)
  await third.p.click('[data-do=rematch]')
  await third.p.waitForFunction(
    (start) => window.gp?.view === 'race' && gp.standing.start === start,
    current.start,
  )
  assert.equal(third.p.url(), world)
  assert.equal((await third.state()).record, undefined)
  assert.equal((await third.state()).ghost, undefined)
  assert.equal((await third.state()).time, undefined)
  assert.notDeepEqual(await third.p.evaluate(() => gp.track.knots.map((k) => k.z)), originalRoad)
  await third.p.evaluate(() => {
    gp.freeze()
    gp.advance(gp.gridTicks)
  })
  await third.p.click('[data-do=pause]')
  assert.equal(await toggle.count(), 0)
  await third.p.click('[data-do=resume]')
  // A phone auto-accelerates while idle. Hold the brake to intentionally
  // post a slower first lap and prove yesterday's time cannot block it.
  await third.p.keyboard.down('s')
  const tomorrow = await third.drive(1200)
  await third.p.keyboard.up('s')
  assert(tomorrow.finish > two.finish)
  assert.equal(tomorrow.status, 'New record')
  assert.equal(posts, 2)
  await third.publish('MorningRacer')
  await third.p.close()
  const morning = await open('PILOT', false, false, true)
  assert.equal((await morning.state()).ghost, '@MorningRacer')
  assert.equal((await morning.state()).time, tomorrow.finish)
  assert.equal(posts, 3)
  await morning.p.close()
  const other = await open('copilot')
  assert.equal((await other.state()).ghost, undefined)
  await other.p.close()
  const offline = await open('offline', false, true)
  assert.equal((await offline.state()).ghost, undefined)
  const unavailable = await offline.drive(0)
  assert.match(unavailable.status, /locally/)
  await offline.p.close()
  assert.deepEqual(errors, [])
  console.log(
    'Daily rollover, 3 verified writes, archived results, refresh, backfills, offline and ties OK',
    time(two.finish),
  )
} finally {
  await b.close()
  server.close()
  await rm(dir, { force: true, recursive: true })
}
