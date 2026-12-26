import { setTimeout as wait } from 'node:timers/promises'
import { drivers } from './two-drivers.mjs'
import { demo } from '../src/calendar.ts'
import { homeCard, inviteCard, invitePath } from '../src/cards.ts'
import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
import { totals } from '../src/replay.ts'
import { HANDLING } from '../src/drive.ts'
const out = process.env.OUT || '.work/rooms'
await mkdir(out, { recursive: true })
const b = await browser(),
  errors = []
const real = process.argv.includes('real')
const reverse = process.argv.includes('reverse')
async function open(url, number) {
  const p = await b.newPage({ viewport: { width: 1160, height: 720 } })
  p.setDefaultTimeout(18000)
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('ERROR', number, e.message)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') console.log('ERROR', number, m.text().slice(0, 1024))
  })
  await p.goto(url)
  await p.waitForFunction(() => !!window.gp)
  await p.evaluate(async () => {
    await window.gp.assets
  })
  const click = async (a) =>
    await p
      .locator('[data-do="' + a + '"]:visible')
      .last()
      .click()
  const shot = async (name) =>
    await p.screenshot({
      path: out + '/' + number + name + '.png',
      animations: 'disabled',
      style: 'input[readonly],#link{visibility:hidden!important}',
    })
  const state = async () =>
    p.evaluate(() => {
      const g = window.gp
      return {
        view: g.view,
        leg: g.leg,
        slot: g.slot,
        dialog: g.dialog,
        elapsed: g.car.ticks,
        remaining: g.room?.launch - performance.now(),
        grid: g.room?.gridDuration,
        init: g.intro,
        remote: g.room?.frames.length,
        round: g.room?.round,
        times: [g.cup.a.map((r) => r.ms), g.cup.b.map((r) => r.ms)],
      }
    })
  const play = async (n, style) =>
    p.evaluate(
      ([n, style]) => {
        window.gp.advance(n, style)
        return window.gp.view
      },
      [n, style],
    )
  const see = async (d) => p.waitForFunction((d) => window.gp.dialog === d, d)
  return { p, click, shot, state, play, see }
}
async function connect() {
  const a = await open(base, 1)
  await a.p.click('.home .toggle')
  await a.click('cup')
  await a.p.locator('[value=live]').check()
  await a.click('demoCup')
  const link = await a.p.inputValue('#link')
  await a.shot('lobby')
  const q = await open(link, 2)
  await q.shot('lobby')
  console.log('Seat', await q.state())
  await a.p.waitForFunction(() => document.querySelector('#presence')?.textContent.includes('Both drivers'))
  await a.click('ready')
  await q.click('ready')
  return [a, q]
}
async function invitations() {
  const { a, c, opened, choose, host, close } = await drivers(b, {
    phone: true,
    async init(p, i) {
      if (i !== 0) return
      await p.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            writeText: async () => {
              throw new DOMException('denied', 'NotAllowedError')
            },
          },
        })
        // The invite row stays copy-only even on browsers with native sharing.
        Object.defineProperty(navigator, 'share', { value: async () => {} })
      })
    },
  })
  const tap = (k) => a.click('[data-pit=' + k + ']')
  await choose()
  await a.fill('#user', 'who???')
  await a.click('#solo button')
  assert(await a.locator('#user[aria-invalid=true]').count())
  assert.equal(await a.locator('dialog').count(), 0)
  let release
  const held = new Promise((r) => (release = r))
  await a.route('**/api/calendar', async (r) => {
    await held
    await r.fulfill({ json: { ...demo(), origin: 'github' } }).catch(() => {})
  })
  await a.fill('#user', 'sample')
  const req = a.waitForRequest('**/api/calendar')
  await a.press('#user', 'Enter')
  await req
  assert(await a.locator('dialog[data-page=busy] [role=status]').count())
  await a.goBack()
  await a.waitForSelector('.gp-room', { state: 'detached' })
  assert.equal(await a.inputValue('#user'), 'sample')
  assert(await a.locator('#solo button:focus').count())
  const link = await host()
  assert.equal(new URL(link).pathname, invitePath)
  assert.equal(await a.title(), inviteCard.title)
  release()
  await a.evaluate(() => document.querySelector('#solo').requestSubmit())
  assert.equal(await a.locator('[data-pit=audio]').getAttribute('aria-pressed'), 'false')
  await tap('audio')
  assert.equal(await a.locator('[data-pit=audio]').getAttribute('aria-pressed'), 'true')
  await tap('audio')
  assert.deepEqual(await a.locator('.pit-link button').allTextContents(), ['Copy link'])
  await tap('copy')
  await a.waitForSelector('dialog:has-text("Link selected")')
  assert(
    await a.evaluate(() => {
      const input = document.querySelector('dialog input')
      return (
        input === document.activeElement &&
        input.selectionStart === 0 &&
        input.selectionEnd === input.value.length
      )
    }),
  )
  for (let i = 0; i < 9; i++) {
    await a.keyboard.press(i < 5 ? 'Tab' : 'Shift+Tab')
    assert(await a.evaluate(() => !!document.activeElement.closest('dialog')))
  }
  await c.goto(link)
  await c.waitForSelector('[data-pit=join]')
  assert.equal(await c.title(), inviteCard.title)
  assert.equal(await c.locator('meta[name=description]').getAttribute('content'), inviteCard.description)
  assert.deepEqual(opened, [[0], []])
  assert.equal(await a.locator('.pit-state.online').count(), 1)
  await a.reload()
  await a.waitForSelector('[data-pit=copy]')
  assert.deepEqual(opened[0], [0, 0])
  let lift
  const loading = new Promise((r) => (lift = r))
  await c.route('**/mare.glb', async (r) => {
    await loading
    await r.continue()
  })
  const pending = c.waitForRequest('**/mare.glb')
  await c.tap('[data-pit=join]')
  await pending
  await a.waitForSelector('[data-pit=ready]:visible')
  assert(await a.isDisabled('[data-pit=ready]'))
  assert(await a.locator('.pit-state:has-text("Loading")').count())
  lift()
  await a.waitForSelector('[data-pit=ready]:enabled')
  assert.deepEqual(opened, [[0, 0], [1]])
  const original = a.viewportSize()
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [844, 390],
  ]) {
    await a.setViewportSize({ width, height })
    const visible = await a.locator('dialog').evaluate((d) =>
      [...d.querySelectorAll('button,input')].every((button) => {
        const { x, y, width, height } = button.getBoundingClientRect()
        return button.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      }),
    )
    assert(visible, 'every invite control reachable at ' + width)
  }
  await a.setViewportSize(original)
  assert(await c.locator('dialog h2:focus').count())
  await c.keyboard.press('Enter')
  assert(await c.locator('dialog[data-page=lobby]').count())
  await c.keyboard.press('Shift+Tab')
  assert(await c.evaluate(() => !!document.activeElement.closest('dialog')))
  await c.tap('[data-pit=audio]')
  assert.equal(await c.getAttribute('[data-pit=audio]', 'aria-pressed'), 'true')
  assert.equal(await a.getAttribute('[data-pit=audio]', 'aria-pressed'), 'false')
  await c.tap('[data-pit=audio]')
  assert.equal(await c.locator('.pit-driver:has-text("(you)") strong').innerText(), 'Blue')
  const third = await b.newPage()
  await third.goto(link)
  await third.click('[data-pit=join]')
  await third.waitForSelector('dialog[data-page=error]:has-text("full")')
  await third.keyboard.press('Escape')
  await third.waitForSelector('.player-choice')
  await c.reload()
  await a.waitForFunction(() => document.querySelectorAll('.pit-state.online').length === 2)
  await c.waitForSelector('dialog[data-page=lobby]')
  await a.waitForSelector('[data-pit=ready]:enabled')
  assert.deepEqual(opened[1], [1, 1])
  await a.keyboard.press('Escape')
  assert.equal(await a.locator('dialog').count(), 0)
  assert.equal(await a.title(), homeCard.title)
  assert.equal(await a.locator('meta[name=description]').getAttribute('content'), homeCard.description)
  assert(
    (await a.locator('.home [data-do=example]:focus').count()) || (await a.locator('#user:focus').count()),
  )
  await c.waitForSelector('dialog:has-text("Your friend left")')
  await third.goto(link)
  await third.click('[data-pit=join]')
  await third.waitForSelector('dialog:has-text("expired")')
  await third.goto(base + '/#race=bad')
  await third.waitForSelector('dialog:has-text("Invite unavailable")')
  await third.goto(base + invitePath)
  await third.waitForSelector('dialog:has-text("Invite unavailable")')
  await third.goto(base + '/' + new URL(link).hash)
  await third.waitForSelector('[data-pit=join]')
  assert.equal(await third.title(), inviteCard.title)
  await third.close()
  await close()
  console.log(
    'Private link passed. Cancellation, double submit, focus, copy-only invites, denied clipboard, prefetch, refresh, late assets, full/expired/malformed.',
  )
}

// A pasted link can replace only the fragment, keeping the old page alive.
// Only Join should open a second socket, even with a solo lookup in flight.
async function links() {
  for (const from of ['home', 'busy', 'solo', 'friend']) {
    let reads = 0,
      release
    const { a, c, host, close, opened } = await drivers(b, {
      soloRead: (i) => i === 1 && from === 'busy' && ++reads === 1,
    })
    const link = await host()
    await c.goto(base)
    if (from === 'busy') {
      const slow = new Promise((resolve) => (release = resolve))
      await c.route('**/api/calendar?**', async (r) => {
        await slow
        await r.fulfill({ json: { ...demo(), origin: 'github' } }).catch(() => {})
      })
      await c.route('**/api/record?**', (r) => r.fulfill({ status: 503 }))
      const both = Promise.all(['calendar', 'record'].map((k) => c.waitForRequest('**/api/' + k + '?**')))
      await c.fill('#user', 'sample')
      await c.press('#user', 'Enter')
      await both
      assert.equal(reads, 1)
    }
    if (from === 'solo') {
      await c.click('[data-do=example]')
      await c.waitForSelector('.race-tools')
    }
    let other
    if (from === 'friend') {
      other = await b.newPage()
      await other.goto(base)
      await other.locator('.player-choice label').nth(1).click()
      await other.click('[data-do=example]')
      await c.goto(await other.locator('dialog input').inputValue())
      await c.click('[data-pit=join]')
      await other.click('[data-pit=ready]:enabled')
      await c.waitForSelector('.race-tools')
    }
    await c.goto(link, { waitUntil: 'commit' })
    await c.waitForSelector('dialog[data-page=join]')
    release?.()
    if (from === 'home' || from === 'solo') {
      await c.goBack({ waitUntil: 'commit' })
      await c.waitForSelector('.gp-room', { state: 'detached' })
      await c.waitForSelector(from === 'home' ? '.home' : '[data-do=start],.race-tools')
      await c.goForward({ waitUntil: 'commit' })
      await c.waitForSelector('dialog[data-page=join]')
    }
    assert(c.url() === link)
    assert.deepEqual(opened, [[0], from === 'friend' ? [1] : []])
    await c.click('[data-pit=join]')
    await a.waitForSelector('[data-pit=ready]:enabled')
    assert.deepEqual(opened, [[0], from === 'friend' ? [1, 1] : [1]])
    await other?.close()
    await close()
    console.log('Same-tab invite passed from ' + from)
  }
}

// A synthetic visibility signal exercises the app switch. The second
// interruption actually suspends a renderer, without notifying the game,
// changing its clock or blocking the peer or the room owner.
async function latePhone() {
  const { a, c, both, join, screenshot, close } = await drivers(b, { phone: true })
  await join()
  const switchApp = (hidden) =>
    c.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  const light = async () => {
    await a.locator('[data-pit=ready]:enabled').click()
    return both(async (p) => {
      await p.waitForFunction(() => gp.friend?.state?.phase === 'grid' && gp.intro > 5.76)
      return p.evaluate(() => Math.sign(gp.friend.sim.own.u))
    })
  }
  const state = (p) =>
    p.evaluate(() => ({
      epoch: gp.friend.state.r,
      phase: gp.friend.state.phase,
      ticks: gp.friend.sim.own.ticks,
      lane: Math.sign(gp.friend.sim.own.u),
      seat: gp.friend.panel.seat,
    }))
  const session = await c.context().newCDPSession(c)
  await session.send('Debugger.enable')
  await switchApp(true)
  await a.waitForSelector('[data-pit=ready]:disabled')
  assert.equal((await state(a)).phase, 'lobby')
  await switchApp(false)
  assert.deepEqual(await light(), [-1, 1])
  await a.keyboard.down('w')
  await switchApp(true)
  await a.waitForSelector('dialog[data-page=lobby]')
  assert(await a.isDisabled('[data-pit=ready]'))
  await screenshot(a, 'interrupted-grid')
  const hidden = await both(state)
  assert(hidden.every((x) => x.phase === 'lobby' && !x.ticks))
  await switchApp(false)
  assert.deepEqual(await light(), [-1, 1])
  const paused = new Promise((resolve) => session.once('Debugger.paused', () => resolve()))
  await session.send('Debugger.pause')
  await paused
  let host
  try {
    await wait(6150)
    host = await state(a)
    assert.equal(host.phase, 'lobby')
    assert.equal(host.ticks, 0)
    assert(await a.isDisabled('[data-pit=ready]'))
  } finally {
    await session.send('Debugger.resume')
    await session.send('Debugger.disable')
  }
  await a.waitForSelector('[data-pit=ready]:enabled')
  await screenshot(c, 'resumed-grid')
  assert.deepEqual(await light(), [-1, 1])
  await both((p) => p.waitForFunction(() => gp.car.ticks >= 25))
  const recovered = await both(state)
  assert(recovered.every((x, i) => x.seat === i && x.phase === 'race' && x.epoch === host.epoch))
  assert((await both((p) => p.evaluate(() => gp.car.v))).every((v) => v > 1))
  console.log('Visibility switch, six-second renderer stall and fresh start', { hidden, host, recovered })
  await a.keyboard.up('w')
  await close()
}

try {
  if (process.argv.includes('links')) await links()
  else if (process.argv.includes('hidden')) await latePhone()
  else if (process.argv.includes('friend')) await invitations()
  else {
    const pair = await connect()
    for (let leg = 0; leg < 2; leg++) {
      for (const r of pair)
        await r.p.waitForFunction((leg) => window.gp.view === 'race' && window.gp.leg === leg, leg)
      if (leg === 0 || real) {
        for (const r of pair) {
          await r.p.keyboard.up('w')
          await r.p.keyboard.down(reverse && leg === 0 && r === pair[0] ? 'ArrowDown' : 'w')
        }
        await pair[0].p.waitForFunction(() => window.gp.car.ticks > 205)
        const stats = await Promise.all(pair.map((r) => r.state()))
        console.log('actual sync', stats)
        assert(stats[0].grid >= 9.3 && stats[0].grid <= 11.1)
        assert.equal(stats[0].grid, stats[1].grid)
        assert.ok(Math.abs(stats[0].elapsed - stats[1].elapsed) < 28)
        assert.ok(stats.every((r) => r.remote > 2))
        await pair[0].shot('live')
        if (reverse && !leg) {
          const [driver, rival] = pair
          const key = driver.p.keyboard
          await rival.p.waitForFunction(() => gp.room.frames.some((f) => f[0] === -36))
          const gaps = await Promise.all(
            pair.map(({ p }) => p.evaluate(() => gp.room.opponent(gp.car, gp.track).gap)),
          )
          console.log('Gap at back of grid', gaps)
          assert(gaps[0] > 4000 && Math.abs(gaps[0] + gaps[1]) < 150)
          await key.up('ArrowDown')
          await key.down('ArrowUp')
          await driver.p.waitForFunction(() => gp.car.s > 121)
          await key.up('ArrowUp')
          await key.down('ArrowDown')
          await driver.p.waitForFunction(() => gp.car.v < -10)
          await key.down('ArrowRight')
          await driver.p.waitForTimeout(550)
          await key.up('ArrowRight')
          await driver.p.waitForTimeout(700)
          await key.up('ArrowDown')
          await key.down('w')
          const tape = await rival.p.evaluate(() => gp.room.frames.filter((f) => f[0] > 100 && f[3] < 0))
          const backwards = tape[0][0] - tape.at(-1)[0]
          assert(backwards > 9)
          console.log(
            'Opponent received reverse at the grid and',
            backwards.toFixed(2),
            'metres on the approach',
          )
          await driver.shot('reverse')
        }
        if (!real) await Promise.all(pair.map((r) => r.p.evaluate(() => window.gp.freeze())))
      } else await Promise.all(pair.map((r) => r.p.evaluate(() => window.gp.freeze())))
      if (!real) {
        for (let i = 0; i < 6; i++) await Promise.all(pair.map((r, j) => r.play(1120, j ? 1.85 : -1.85)))
        await pair[0].shot('drive')
        await pair[0].play(4400, -1.85)
        await pair[1].play(4400, 1.85)
      }
      if (leg === 1) {
        for (const r of pair) {
          await r.p.waitForSelector('[data-do=scores]', { timeout: real ? 135000 : 8000 })
          await r.shot('combined')
          await r.click('scores')
        }
      }
      const step = leg === 0 ? 'intermission' : 'result'
      await Promise.all(
        pair.map((r) =>
          r.p.waitForFunction((d) => window.gp.dialog === d, step, { timeout: real ? 135000 : 7500 }),
        ),
      ).catch(async (e) => {
        console.log(await Promise.all(pair.map((r) => r.state())))
        throw e
      })
      const result = await Promise.all(pair.map((r) => r.state()))
      console.log('Finishes', result)
      assert.deepEqual(result[0].times, result[1].times)
      if (reverse)
        for (const { p } of pair)
          assert(await p.evaluate((h) => gp.cup.a[0].reverse && gp.cup.a[0].handling === h, HANDLING))
      for (const r of pair) await r.shot(step)
      if (leg === 0) await Promise.all(pair.map((r) => r.click('liveNext')))
    }
    const finalCup = await pair[0].p.evaluate(() => window.gp.cup)
    console.log('both legs', totals(finalCup))
    for (const r of pair) await r.p.close()
    const [a, q] = await connect()
    await q.p.waitForFunction(() => window.gp.view === 'race')
    await q.p.close()
    await a.p.waitForFunction(() => !window.gp.room)
    const state = await a.state()
    console.log('disconnected', state)
    assert.equal(state.view, 'ready')
    await a.shot('dropped')
    await a.click('start')
    await a.p.waitForFunction(() => window.gp.view === 'race')
    await a.play(13500, 0)
    await a.click('next')
    await a.play(13500, 0.2)
    await a.click('share')
    assert((await a.p.inputValue('#link')).includes('#gp='))
    assert.deepEqual(errors, [])
    console.log('Async fallback OK')
  }
} finally {
  await b.close()
}
