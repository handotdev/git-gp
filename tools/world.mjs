// Exercise real GET, POST and disk persistence in a throwaway local
// championship. No test drives are ever sent to a public leaderboard.
import { browser, base } from './browser.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { makeRecordAPI } from '../server/records.mjs'
import { localStore } from '../server/record-store.mjs'
import { demo } from '../src/calendar.ts'
import { time } from '../src/drive.ts'

if (!['localhost', '127.0.0.1'].includes(new URL(base).hostname))
  throw Error('Run against local npm run dev only.')
const dir = await mkdtemp(join(tmpdir(), 'gp-world-'))
let current = { ...demo(), origin: 'github', handle: 'pilot' }
const api = makeRecordAPI(localStore(dir), async (handle) => ({ ...current, handle }))
const server = createServer(api).listen(0, '127.0.0.1')
await once(server, 'listening')
const origin = 'http://127.0.0.1:' + server.address().port
const b = await browser(),
  errors = []
const root = process.env.OUT || '.work/records-check'
await mkdir(root, { recursive: true })
let posts = 0
async function open(user, phone = false, offline = false) {
  const p = await b.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: phone,
    isMobile: phone,
  })
  p.setDefaultTimeout(12500)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.route('**/api/calendar?*', (r) =>
    r.fulfill({
      json: { ...current, handle: new URL(r.request().url()).searchParams.get('user').toLowerCase() },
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
    await r.fulfill({ status: response.status, json: await response.json() })
  })
  await p.goto(base)
  await p.waitForFunction(() => window.gp?.view === 'home')
  await p.evaluate(async () => {
    await gp.assets
    gp.freeze()
  })
  await p.fill('#user', user)
  await p.click('#solo button')
  await p.waitForFunction(() => gp.view === 'race')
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
      copy: document.querySelector('.hero').innerText,
    }))
    assert(!result.copy.includes('Verifying'))
    console.log(result)
    return result
  }
  return { p, state, snap, drive }
}
try {
  const first = await open('Pilot')
  assert.equal((await first.state()).ghost, undefined)
  assert.equal((await first.state()).time, undefined)
  await first.p.evaluate(() => gp.advance(104))
  await first.snap('opening')
  const one = await first.drive(120)
  assert.equal(one.status, 'Fastest lap time')
  await first.snap('first')
  await first.p.click('[data-do=rematch]')
  assert.equal((await first.state()).ghost, 'Fastest lap time')
  assert.equal((await first.state()).time, one.finish)
  await first.p.close()
  const second = await open('PILOT')
  assert.equal((await second.state()).time, one.finish)
  await second.p.evaluate(() => gp.advance(100))
  await second.snap('world')
  await second.p.evaluate(() => gp.advance(gp.gridTicks + 590))
  await second.snap('chase')
  const two = await second.drive(0)
  assert(two.finish < one.finish)
  assert.match(two.copy, /fastest lap time/i)
  await second.snap('improved')
  assert.match(second.p.url(), /#record=a0[.]/)
  await second.p.reload()
  await second.p.waitForFunction(() => window.gp?.view === 'podium')
  assert.equal((await second.state()).record, two.finish)
  assert.equal(posts, 2)
  await second.p.click('[data-do=share]')
  const frozen = await second.p.inputValue('#link')
  assert.match(frozen, /#gp=/)
  await second.p.click('[data-do=worldLink]')
  const world = await second.p.inputValue('#link')
  assert.equal(world, base + '/#world=pilot')
  await second.snap('share')
  await second.p.click('article [data-do=share]')
  assert.equal(await second.p.inputValue('#link'), frozen)
  await second.p.close()
  current = { ...current, start: '2026-01-01' }
  const fourth = await open('pilot')
  await fourth.p.evaluate(() => {
    gp.advance(gp.gridTicks)
    gp.advance(21, null)
    gp.advance(612)
  })
  await fourth.snap('trailing')
  const slower = await fourth.drive(0)
  assert.equal(slower.finish - two.finish, 175)
  assert(slower.copy.includes('+0.175 s'))
  assert.equal(slower.record, two.finish)
  await fourth.snap('behind')
  await fourth.p.close()
  const third = await open('pilot', true)
  const info = await third.state()
  assert.equal(info.latest, current.start)
  assert.equal(info.time, two.finish)
  assert.equal(info.ghost, 'Fastest lap time')
  await third.p.evaluate(() => gp.advance(105))
  await third.snap('portrait')
  await third.p.reload()
  await third.p.waitForFunction(() => window.gp?.view === 'race')
  assert.equal((await third.state()).time, two.finish)
  await third.p.evaluate(() => {
    gp.freeze()
    gp.advance(gp.gridTicks + 590)
  })
  await third.snap('portrait-race')
  const three = await third.drive(0)
  assert(three.finish >= two.finish)
  assert(three.copy.toLowerCase().includes('fastest lap time'))
  assert.equal(posts, 2)
  await third.snap('slower')
  await third.p.click('[data-do=share]')
  await third.p.click('[data-do=worldLink]')
  assert.equal(await third.p.inputValue('#link'), world)
  await third.snap('portrait-share')
  await third.p.click('article [data-do=close]')
  await third.p.click('[data-do=latest]')
  await third.p.waitForFunction(() => gp.track.cal.data.start === '2026-01-01')
  assert.equal((await third.state()).record, undefined)
  await third.p.evaluate(() => gp.advance(20000))
  assert.equal(posts, 2)
  await third.p.close()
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
    '6 isolated sessions, 2 verified writes, refresh, old calendar, fresh year, offline and ties OK',
    time(two.finish),
  )
} finally {
  await b.close()
  server.close()
  await rm(dir, { force: true, recursive: true })
}
