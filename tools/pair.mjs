// Production-compatible black box. Two clean contexts, wall clock and the actual
// invite. No gp hooks, timers, game state, storage seeds, or replayed sockets.
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { onTrack, opening } from './race-lines.mjs'
import { measureLamps } from './lamp-check.mjs'
import { key, useTouch } from './steer.mjs'
import { network, stats } from './pit-network.mjs'
import { browser, base as source } from './browser.mjs'
import { recorder, soundOn } from './duet.mjs'
import { time } from '../src/drive.ts'
import { webkit, firefox } from 'playwright-core'
import { unpackMatch } from '../src/race.ts'

const options = new Set(process.argv.slice(2))
const out = process.env.OUT
const track = process.env.GP_PROFILE
const stamp = performance.now()
const now = () => Math.round(performance.now() - stamp)
const tell = (...m) => console.log(now(), ...m)
const safe = (text) =>
  String(text)
    .replace(/#race=[^\s"']+/g, '[private]')
    .replace(/[\w-]{32,}/g, '[private]')
const many = async (list, f) => Promise.all(list.map(f))
const pit = (p, key) => p.locator('[data-pit=' + key + ']')
const b = await browser()
let engine = b
const film = options.has('film')
const dropout = options.has('dropout')
const line = Object.keys(opening).find((k) => options.has(k))
if (dropout) assert(!line && !film && !options.has('long') && !options.has('rematch'))
const frame = []
const net = process.env.NETWORK && (await network(source, process.env.NETWORK))
const base = net?.origin ?? source
if (line)
  assert(
    !track && !options.has('phone') && !options.has('host-phone'),
    'Use the demo and two keyboards for the scripted overtakes',
  )
if (film)
  assert(
    out &&
      !track &&
      !options.has('webkit') &&
      !options.has('firefox') &&
      !options.has('rematch') &&
      !options.has('long'),
    'record only a single synthetic demo with a local OUT',
  )
const films = []
const peers = []
const errors = []
const shots = []
const sessions = []
if (out) await mkdir(out, { recursive: true })
async function page(index) {
  const touch = options.has(index ? 'phone' : 'host-phone')
  const viewport = touch
    ? options.has('small')
      ? { width: 320, height: 568 }
      : options.has('landscape')
        ? { width: 844, height: 390 }
        : { width: 390, height: 844 }
    : film
      ? { width: 1120, height: 840 }
      : { width: 1200, height: 720 }
  const owner = index ? engine : b
  const p = await owner.newPage({
    viewport,
    isMobile: touch,
    hasTouch: touch,
    deviceScaleFactor: touch ? 2 : 1,
    ...(!index && { permissions: ['clipboard-read', 'clipboard-write'] }),
  })
  const chromium = !index || (!options.has('webkit') && !options.has('firefox'))
  if (touch && chromium) await useTouch(p)
  const info = {
    index,
    viewport,
    input: touch && chromium ? 'touch' : 'keyboard',
    engine: chromium ? 'chromium' : options.has('firefox') ? 'firefox' : 'webkit',
    independentProcess: owner !== b,
    openedAt: now(),
    socket: [],
    rounds: [],
    echoes: [],
    received: 0,
    sent: 0,
    frames: 0,
    impacts: [],
    outcomes: [],
    connected: 0,
    early: false,
    markers: [],
    overtakes: [],
    direction: 0,
    moments: [],
  }
  sessions.push(info)
  await p.exposeFunction('observedStart', (i) => {
    if (info.rounds[i] && !info.rounds[i].observed) info.rounds[i].observed = now()
  })
  await p.addInitScript(() => {
    // Keep automated races out of the production analytics project.
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })
    window.lamps = []
    window.lampStats = []
    const times = []
    function frame() {
      if (times.length >= 16) times.shift()
      times.push(performance.timeOrigin + performance.now())
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    const obs = new MutationObserver(() => {
      const el = document.querySelector('.race-tools.go')
      if (el && el !== window.litElement) {
        window.litElement = el
        const go = performance.now() + performance.timeOrigin
        window.observedStart(window.lamps.length)
        window.lamps.push(go)
        window.lampStats.push({
          go,
          wall: Date.now(),
          latest: times.map((t) => +(go - t).toFixed(2)),
        })
      }
    })
    obs.observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] })
  })
  p.on('pageerror', (e) => errors.push(safe(e.message)))
  p.on('request', (r) => {
    const u = new URL(r.url())
    if (
      u.pathname.match(/^\/api\/(record|claim|oauth)/) ||
      u.host.includes('posthog') ||
      u.pathname.startsWith('/_gp-pitwall/')
    )
      errors.push('unexpected request')
  })
  p.on('websocket', (ws) => {
    const u = new URL(ws.url())
    if (u.pathname != '/api/race') return
    info.socket.push(u.origin + u.pathname)
    // Passive browser-observer timing, including event dispatch. Only
    // correlate the existing heartbeat echoes. Never persist a ping ID.
    const pings = new Map()
    ws.on('framesent', (e) => {
      info.sent += Buffer.byteLength(e.payload)
      if (typeof e.payload !== 'string' || !e.payload.startsWith('{"t":"ping",')) return
      if (pings.size > 16) pings.clear()
      pings.set(JSON.parse(e.payload).stamp, performance.now())
    })
    ws.on('framereceived', (e) => {
      info.received += Buffer.byteLength(e.payload)
      const m = JSON.parse(e.payload)
      if (m.t === 'pong' && pings.has(m.stamp)) {
        info.echoes.push(+(performance.now() - pings.get(m.stamp)).toFixed(3))
        pings.delete(m.stamp)
      }
      if (m.t === 'seat') {
        info.connected++
        if (m.seat !== index) errors.push('wrong seat')
      }
      if (m.t === 'status') {
        if (m.phase === 'grid' && !info.rounds[m.r])
          info.rounds[m.r] = { r: m.r, launch: m.launch, grid: now(), duration: m.duration }
        if (m.outcome && !info.outcomes[m.r]) {
          tell('Finish', index, m.r, m.outcome)
          info.outcomes[m.r] = m.outcome
        }
      }
      if (m.t === 'error' && m.why !== 'left') errors.push(safe(m.why))
      if (m.t === 'frame') {
        info.frames++
        const match = unpackMatch(m)
        frame[index] = m
        if (line && (m.tick <= 1500 || (options.has('bridge') && Math.abs(match.cars[0].s - 2500) < 260))) {
          info.moments.push([
            m.r,
            m.tick,
            m.touch?.tick ?? null,
            ...match.cars.flatMap((c) =>
              [c.s, c.u, c.v, c.side, c.turn, c.spin, c.yawOffset, c.hits, c.boosts].map(
                (x) => +x.toFixed(4),
              ),
            ),
          ])
        }
        const round = info.rounds[m.r]
        if (!m.tick) {
          if (match.cars.some((c) => c.v || c.s !== 0)) info.early = true
          if (round) round.startSides = match.cars.map((c) => Math.sign(c.u))
          info.direction = 0
        }
        const lead = match.cars[0].s - match.cars[1].s
        if (Math.abs(lead) > 0.5 && match.cars.every((c) => !c.finish)) {
          if (match.cars.every((c) => c.s > 0) && !(Number.isInteger(m.gapMs) && lead * m.gapMs <= 0))
            errors.push('Missing or inverted time gap at tick ' + m.tick)
          if (info.direction && info.direction !== Math.sign(lead)) info.overtakes.push([m.r, m.tick])
          info.direction = Math.sign(lead)
        }
        if (m.touch && info.impacts.at(-1)?.key !== m.r + ':' + m.touch.tick) {
          const hit = {
            key: m.r + ':' + m.touch.tick,
            at: now(),
            strength: m.touch.strength,
            side: m.touch.side,
          }
          if (index === 0 && info.impacts.length < 5) tell('Contact', hit)
          info.impacts.push(hit)
        }
        if (m.tick > 0 && m.tick % 600 === 0 && info.markers.at(-1)?.tick !== m.tick) {
          info.markers.push({
            r: m.r,
            tick: m.tick,
            cars: match.cars.map((c) => [c.s, c.u, c.v].map((x) => +x.toFixed(2))),
          })
          if (index === 0 && m.tick % 2400 === 0) tell('20 s split', info.markers.at(-1))
        }
      }
    })
  })
  if (film) films.push(await recorder(p, index, out))
  peers.push(p)
  return p
}
async function shot(p, k) {
  if (!out) return
  const file = k + '-' + peers.indexOf(p) + '.jpg'
  await p.screenshot({
    path: out + '/' + file,
    quality: 91,
    style:
      'dialog input,dialog input::selection{color:transparent!important;-webkit-text-fill-color:transparent!important;caret-color:transparent!important;background:#ebeee9!important}' +
      '.pit-link{position:relative}.pit-link:after{position:absolute;left:14px;content:"[redacted]";color:#63726b;font-size:13px}' +
      (track ? '.pit-name,#user{color:transparent!important}' : ''),
    timeout: 5000,
  })
  shots.push(file)
}
const shoot = async (k) => (film && k.startsWith('r0-') ? undefined : many(peers, (p) => shot(p, k)))
async function check(p, key) {
  await p.waitForSelector('[data-pit=' + key + '],dialog[data-page=error]', { timeout: 50000 })
  if (await p.locator('dialog[data-page=error]').count())
    throw Error('UI: ' + (await p.locator('#pit-title').textContent()))
}
async function checkColors(p, local, order = [0, 1]) {
  const colors = ['Red', 'Blue']
  assert.deepEqual(
    await p.locator('.pit-driver strong').allTextContents(),
    order.map((seat) => colors[seat]),
  )
  assert.equal(await p.locator('.pit-driver:has-text("(you)") strong').innerText(), colors[local])
  assert.equal(await p.locator('.pit-driver').filter({ hasText: /\d/ }).count(), 0)
}
async function run() {
  const a = await page(0)
  await a.goto(base + (options.has('night') ? '/?night=1' : '/'))
  if (film) await soundOn(a)
  await a.locator('.player-choice label').nth(1).click()
  if (track) await a.fill('#user', track)
  await shot(a, 'home')
  await a.click(track ? '#solo button' : '[data-do=example]')
  await check(a, 'copy')
  await shot(a, 'lobby')
  await pit(a, 'copy').click()
  await a.waitForSelector('[data-pit=copy]:has-text("Copied")', { timeout: 3000 })
  const invite = await a.evaluate(() => navigator.clipboard.readText())
  assert(invite === (await a.locator('dialog input').inputValue()), 'invite copy failed')
  assert(new URL(invite).origin === new URL(base).origin && /#race=[\w-]{32}$/.test(invite))
  assert.equal(new URL(invite).pathname, '/race/join')
  await shot(a, 'invite')
  sessions[0].copiedAt = now()
  tell('Host copied a private invite on this deployment')
  // Model a phone suspending its host tab while the link is being
  // shared. No heartbeat or script runs on the host during this wait.
  let suspended
  if (options.has('suspend')) {
    await a.waitForSelector('.pit-state:has-text("Ready")')
    suspended = await a.context().newCDPSession(a)
    await suspended.send('Debugger.enable')
    const paused = new Promise((resolve) => suspended.once('Debugger.paused', () => resolve()))
    await suspended.send('Debugger.pause')
    await paused
    sessions[0].pausedAt = now()
  }
  if (options.has('delay')) await wait(309000)
  else if (suspended) await wait(61000)
  // Start the second engine only now. A delayed visitor has never
  // visited this origin or even had a browser when the room was made.
  engine = options.has('firefox')
    ? await firefox.launch({ headless: true })
    : options.has('webkit')
      ? await webkit.launch({ headless: true })
      : options.has('separate') || options.has('delay')
        ? await browser()
        : b
  const c = await page(1)
  await c.goto(invite)
  await check(c, 'join')
  assert.equal(await c.locator('.pit-welcome p').innerText(), 'You’ll drive the blue car.')
  // Grid-sized native dialogs in WebKit can expand a button to hundreds
  // of pixels, even though it still receives the click.
  const join = await pit(c, 'join').boundingBox()
  assert(join && join.height >= 44 && join.height <= 64, 'check the invite button height')
  assert(join.y >= 0 && join.y + join.height <= c.viewportSize().height, 'join without scrolling')
  await shot(c, 'join')
  assert.equal(sessions[1].connected, 0)
  await pit(c, 'join').click()
  if (suspended) {
    try {
      await check(c, 'audio')
      await c.waitForSelector('dialog:has-text("host to reconnect")')
      await shot(c, 'host-away')
      assert(!sessions.some((s) => s.rounds.length))
    } finally {
      sessions[0].resumedAt = now()
      await suspended.send('Debugger.resume')
      await suspended.detach()
    }
  }
  await check(a, 'ready')
  await a.waitForSelector('[data-pit=ready]:enabled')
  await c.waitForSelector('.pit-driver strong')
  await many(peers, (p, j) => checkColors(p, j))
  if (suspended) {
    assert.equal(sessions[0].connected, 2)
    assert(a.url() === invite)
  }
  assert.equal(new Set(sessions.flatMap((s) => s.socket)).size, 1)
  assert(!errors.length)
  await shoot('ready')
  tell(
    'Prepared both seats',
    sessions.map((s) => s.socket),
  )
  if (options.has('lobby')) return
  await pit(a, 'ready').click()
  // Finish a whole rematch *starting* after the five-minute boundary.
  const count = options.has('long') ? 5 : options.has('rematch') ? 2 : 1
  for (let i = 0; i < count; i++) {
    const round = 'r' + i
    await many(peers, async (p) => {
      await p.waitForSelector('.race-tools:not(.go)')
      assert(await p.locator('#hud').isVisible(), 'the grid restores the race overlay')
    })
    const routes = line && opening[line]
    const toggle = () => many(peers, (p) => p.keyboard.press('h'))
    if (routes && options.has('road') && !i) await toggle()
    const held = peers.map((_, j) => (routes ? routes[(i + j) % 2][0][1] : 'w'))
    await many(peers, (p, j) => (held[j] ? key(p, 'w') : undefined))
    const control = async (j, next) => {
      const last = held[j],
        p = peers[j]
      if (last === next) return
      held[j] = next
      const press = (k, on) => key(p, k === 'h' ? 'Shift' : k, on)
      for (const k of last) if (!next.includes(k)) await press(k, false)
      for (const k of next) if (!last.includes(k)) await press(k, true)
    }
    if (film) await many(films, (f) => f.start())
    if (options.has('pixels')) await many(peers, (p) => p.evaluate(measureLamps, i > 0))
    await wait(1200)
    await shoot(round + '-open')
    await wait(i ? 600 : 5000)
    await shoot(round + '-grid')
    await wait(1000)
    await shoot(round + '-lights')
    await many(peers, async (p, j) => {
      await p.waitForFunction((i) => window.lamps?.length > i, i)
      Object.assign(sessions[j].rounds[i], await p.evaluate((i) => window.lampStats[i], i))
    })
    const go = now() - (Date.now() - Math.max(...sessions.map((s) => s.rounds[i].go)))
    tell('Lights out skew', i, Math.abs(sessions[0].rounds[i].go - sessions[1].rounds[i].go))
    if (options.has('pixels')) {
      const pixels = await many(peers, (p) => p.evaluate(() => window.lampCheck))
      for (const [seat, report] of pixels.entries()) sessions[seat].rounds[i].pixels = report
      tell(
        'Five red lights, rendered cut in ms',
        Math.abs(pixels[0].visual - pixels[1].visual),
        pixels.map((p) => p.transitions),
      )
      for (const p of pixels) {
        assert(p.visual && Math.abs(p.offset) < 55, JSON.stringify(p))
      }
    }
    if (options.has('starts')) {
      await wait(650)
      tell(
        'Last frames before lights out',
        sessions.map((s) => s.rounds[i]),
      )
      await shoot('launched')
      return
    }
    const at = async (ms, f) => {
      await wait(Math.max(0, go + ms - now()))
      await f()
    }
    const dir = (j) => ((j + i) % 2 ? 'a' : 'd')
    if (routes) {
      await many(peers, async (_, j) => {
        for (const [ms, buttons] of routes[(j + i) % 2].slice(1)) await at(ms, () => control(j, buttons))
      })
      const finish = options.has('short') ? 13200 : 155000
      for (let target = 4700; target < finish && !sessions.every((s) => s.outcomes[i]); target += 100) {
        if (target === 45100 && options.has('road') && !i) await at(target - 35, toggle)
        await at(target, () =>
          many(peers, (_, j) =>
            control(j, onTrack(frame[j], j, (i + j) % 2 ? 1 : -1, now() - go, options)),
          ),
        )
      }
      await many(peers, (_, j) => control(j, ''))
    } else
      await Promise.all([
        at(1190, () => many(peers, (p, j) => key(p, dir(j)))),
        at(1460, () => shoot(round + '-tap')),
        at(1690, () =>
          many(peers, async (p, j) => {
            await key(p, dir(j), false)
            await key(p, dir(1 - j))
          }),
        ),
        at(1920, () => many(peers, (p, j) => key(p, dir(1 - j), false))),
        at(2380, () => shoot(round + '-chase')),
        at(3610, async () => {
          await key(c, 'w', false)
          await key(c, 's')
        }),
        at(3980, async () => {
          await key(c, 's', false)
          await key(c, 'w')
        }),
        at(4700, () => shoot(round + '-brake')),
        at(6000, () => c.keyboard.press('v')),
        at(7000, () => shoot(round + '-onboard')),
        at(7550, () => c.keyboard.press('v')),
        at(8000, () => a.keyboard.down('b')),
        at(8750, () => shoot(round + '-mirror')),
        at(9100, () => a.keyboard.up('b')),
      ])
    if (dropout) {
      // A real reload of the in-progress driver must reclaim the car
      // through sessionStorage without another join click or grid.
      const before = frame[1].tick
      assert(before > 600)
      await key(c, 'w', false)
      await c.reload()
      await c.waitForSelector('.race-tools.go', { timeout: 15000 })
      assert(c.url() === invite)
      assert.equal(sessions[1].connected, 2)
      const after = frame[1].tick
      assert(after > before && frame[1].r === i && frame[0].r === i)
      assert.equal(new Set(sessions.flatMap((s) => s.socket)).size, 1)
      await key(c, 'w')
      await wait(1000)
      await shoot('restored')
      await key(c, 'w', false)
      const leave = now()
      await c.close()
      await wait(1250)
      await shot(a, 'waiting')
      const during = frame[0].tick
      assert(during > after && !sessions[0].outcomes[i])
      await a.waitForSelector('dialog[data-page=result]:has-text("Driver left")', { timeout: 23000 })
      const elapsed = now() - leave
      assert(elapsed >= 14500 && elapsed < 24000)
      assert.equal(sessions[0].outcomes[i].why, 'left')
      assert.equal(sessions[0].outcomes[i].winner, 0)
      assert.equal(await pit(a, 'again').count(), 0)
      await shot(a, 'departed')
      await pit(a, 'exit').click()
      await a.waitForSelector('.player-choice input[value=solo]:checked', { state: 'attached' })
      assert(
        await a.evaluate(
          () => !location.hash && !Object.keys(localStorage).some((k) => /^gp\..+\./.test(k)),
        ),
      )
      assert.equal(errors.length, 0)
      sessions[0].dropout = { before, after, during, elapsed }
      tell('Guest rejoined before leaving, host kept racing', sessions[0].dropout)
      return
    }
    if (options.has('short')) {
      if (film) await many(films, async (f, j) => (sessions[j].film = await f.stop()))
      if (errors.length) throw Error(errors[0])
      return
    }
    await many(peers, async (p, j) => {
      await p.waitForSelector('dialog[data-page=result]', { timeout: 245000 })
      await key(p, 'w', false)
      if (film) sessions[j].film = await films[j].stop()
      assert(await p.locator('#hud').isHidden(), 'the result replaces the waiting message')
      await shot(p, round + '-result')
      const result = sessions[j].outcomes[i]
      assert(result?.times.every(Boolean) && result.why === 'finish', 'Did not both finish')
      assert.equal(frame[j].gapMs, result.times[0] - result.times[1])
      const first = result.winner ?? 0
      await checkColors(p, j, [first, 1 - first])
      const reported = await p.locator('.pit-drivers > div > strong').allTextContents()
      assert.deepEqual(
        reported,
        [first, 1 - first].map((k) => time(result.times[k])),
      )
      const label = await p.locator('#pit-title').innerText()
      assert.equal(
        label,
        result.margin === 0 ? 'Dead heat' : result.winner === j ? 'You won' : 'Your friend won',
      )
      assert.deepEqual(sessions[j].rounds[i].startSides, i % 2 ? [1, -1] : [-1, 1])
    })
    assert.deepEqual(sessions[0].outcomes[i], sessions[1].outcomes[i])
    assert.deepEqual(sessions[0].rounds[i].launch, sessions[1].rounds[i].launch)
    if (i + 1 < count) {
      await pit(c, 'again').click()
      await a.waitForSelector('dialog:has-text("wants a rematch")')
      await pit(a, 'again').click()
    }
  }
  assert(sessions.every((s) => (line === 'clear' || line === 'thread' || s.impacts.length > 0) && !s.early))
  assert.deepEqual(...sessions.map((s) => s.impacts.map((hit) => hit.key)))
  assert.equal(new Set(sessions.flatMap((s) => s.socket)).size, 1)
  if (options.has('long')) {
    for (const s of sessions) {
      assert(s.rounds.at(-1).grid - s.rounds[0].grid > 300000, 'need another full rematch after 5 min')
      assert.equal(s.connected, 1, 'expected one continuous session')
    }
  }
  await pit(a, 'exit').click()
  await a.waitForSelector('.player-choice input[value=solo]:checked', { state: 'attached' })
  await pit(c, 'exit').click()
  if (errors.length) throw Error(errors[0])
  tell(
    'Agreed on all results and contacts',
    sessions.map((s) => [s.frames, s.sent, s.received]),
  )
}
try {
  await run()
} catch (e) {
  process.exitCode = 1
  console.error(safe(e.stack), errors.slice(0, 5))
  for (const p of peers) {
    if (!p.isClosed())
      tell(
        'Surface',
        await p
          .evaluate(() => [
            document.querySelector('dialog')?.dataset.page,
            document.querySelector('#pit-title')?.textContent,
            document.querySelector('.race-tools')?.className,
          ])
          .catch(() => null),
      )
  }
  await shoot('diagnose').catch(() => {})
} finally {
  for (const s of sessions) s.roundTrip = stats(s.echoes)
  if (out)
    await writeFile(
      out + '/summary.json',
      JSON.stringify(
        { ok: !process.exitCode, sessions, errors, shots, network: net?.clients?.map((c) => c.report) },
        null,
        2,
      ),
    )
  net?.close()
  if (engine !== b) await engine.close()
  await b.close()
}
