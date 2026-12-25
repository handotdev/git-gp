// Production-compatible black box. Two clean contexts, wall clock and the actual
// invite. No gp hooks, timers, game state, storage seeds, or replayed sockets.
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { browser, base } from './browser.mjs'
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
const peers = []
const errors = []
const shots = []
const sessions = []
if (out) await mkdir(out, { recursive: true })
async function page(index) {
  const p = await b.newPage({
    viewport: { width: 1200, height: 720 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const info = {
    index,
    socket: [],
    rounds: [],
    received: 0,
    sent: 0,
    frames: 0,
    impacts: [],
    outcomes: [],
    connected: 0,
    early: false,
    markers: [],
  }
  sessions.push(info)
  await p.addInitScript(() => {
    window.lamps = []
    const obs = new MutationObserver((changes) => {
      const el = document.querySelector('.race-tools.go')
      if (el && el !== window.litElement) {
        window.litElement = el
        window.lamps.push(performance.now() + performance.timeOrigin)
      }
    })
    obs.observe(document, { subtree: true, attributes: true, attributeFilter: ['class'] })
  })
  p.on('pageerror', (e) => errors.push(safe(e.message)))
  p.on('request', (r) => {
    const u = new URL(r.url())
    if (u.pathname.match(/^\/api\/(record|claim|oauth)/) || u.host.includes('posthog'))
      errors.push('unexpected request')
  })
  p.on('websocket', (ws) => {
    const u = new URL(ws.url())
    if (u.pathname != '/api/race') return
    info.socket.push(u.origin + u.pathname)
    ws.on('framesent', (e) => (info.sent += Buffer.byteLength(e.payload)))
    ws.on('framereceived', (e) => {
      info.received += Buffer.byteLength(e.payload)
      const m = JSON.parse(e.payload)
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
        if (m.tick === 0 && match.cars.some((c) => c.v)) info.early = true
        if (m.touch && info.impacts.at(-1)?.key !== m.r + ':' + m.touch.tick) {
          const hit = { key: m.r + ':' + m.touch.tick, at: now(), strength: m.touch.strength }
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
      'dialog input,dialog input::selection{color:transparent!important;background:#ebeee9!important}' +
      (track ? '.pit-name,#user{color:transparent!important}' : ''),
    timeout: 5000,
  })
  shots.push(file)
}
const shoot = async (k) => many(peers, (p) => shot(p, k))
async function check(p, key) {
  await p.waitForSelector('[data-pit=' + key + '],dialog[data-page=error]', { timeout: 50000 })
  if (await p.locator('dialog[data-page=error]').count())
    throw Error('UI: ' + (await p.locator('#pit-title').textContent()))
}
async function run() {
  const a = await page(0)
  const c = await page(1)
  await a.goto(base + (options.has('night') ? '/?night=1' : '/'))
  await a.locator('.player-choice label').nth(1).click()
  if (track) await a.fill('#user', track)
  await shot(a, 'home')
  await a.click(track ? '#solo button' : '[data-do=example]')
  await check(a, 'copy')
  await pit(a, 'copy').click()
  await a.waitForSelector('[data-pit=copy]:has-text("Copied")', { timeout: 3000 })
  const invite = await a.evaluate(() => navigator.clipboard.readText())
  assert(invite === (await a.locator('dialog input').inputValue()), 'invite copy failed')
  assert(invite.startsWith(new URL(base).origin + '/') && /#race=[\w-]{32}$/.test(invite))
  await shot(a, 'invite')
  tell('Host copied a private invite on this deployment')
  if (options.has('delay')) await wait(309000)
  await c.goto(invite)
  await check(c, 'join')
  await shot(c, 'join')
  assert.equal(sessions[1].connected, 0)
  await pit(c, 'join').click()
  await check(a, 'ready')
  await a.waitForSelector('[data-pit=ready]:enabled')
  await shoot('ready')
  tell(
    'Prepared both seats',
    sessions.map((s) => s.socket),
  )
  if (options.has('lobby')) return
  await pit(a, 'ready').click()
  const count = options.has('long') ? 4 : options.has('rematch') ? 2 : 1
  for (let i = 0; i < count; i++) {
    const round = 'r' + i
    await many(peers, (p) => p.waitForSelector('.race-tools:not(.go)'))
    await many(peers, (p) => p.keyboard.down('w'))
    await wait(1200)
    await shoot(round + '-open')
    await wait(5000)
    await shoot(round + '-grid')
    await wait(1000)
    await shoot(round + '-lights')
    await many(peers, async (p, j) => {
      await p.waitForFunction((i) => window.lamps?.length > i, i)
      sessions[j].rounds[i].go = await p.evaluate((i) => window.lamps[i], i)
    })
    const go = now() - (Date.now() - Math.max(...sessions.map((s) => s.rounds[i].go)))
    tell('Lights out skew', i, Math.abs(sessions[0].rounds[i].go - sessions[1].rounds[i].go))
    const at = async (ms, f) => {
      await wait(Math.max(0, go + ms - now()))
      await f()
    }
    const dir = (j) => ((j + i) % 2 ? 'a' : 'd')
    await Promise.all([
      at(1190, () => many(peers, (p, j) => p.keyboard.down(dir(j)))),
      at(1460, () => shoot(round + '-tap')),
      at(1690, () =>
        many(peers, async (p, j) => {
          await p.keyboard.up(dir(j))
          await p.keyboard.down(dir(1 - j))
        }),
      ),
      at(1920, () => many(peers, (p, j) => p.keyboard.up(dir(1 - j)))),
      at(2380, () => shoot(round + '-chase')),
      at(3610, async () => {
        await c.keyboard.up('w')
        await c.keyboard.down('s')
      }),
      at(3980, async () => {
        await c.keyboard.up('s')
        await c.keyboard.down('w')
      }),
      at(4700, () => shoot(round + '-brake')),
      at(6000, () => c.keyboard.press('v')),
      at(7000, () => shoot(round + '-onboard')),
      at(7550, () => c.keyboard.press('v')),
      at(8000, () => a.keyboard.down('b')),
      at(8750, () => shoot(round + '-mirror')),
      at(9100, () => a.keyboard.up('b')),
    ])
    if (options.has('short')) return
    await many(peers, async (p, j) => {
      await p.waitForSelector('dialog[data-page=result]', { timeout: 245000 })
      await p.keyboard.up('w')
      await shot(p, round + '-result')
      const result = sessions[j].outcomes[i]
      assert(result?.times.every(Boolean) && result.why === 'finish', 'Did not both finish')
    })
    assert.deepEqual(sessions[0].outcomes[i], sessions[1].outcomes[i])
    assert.deepEqual(sessions[0].rounds[i].launch, sessions[1].rounds[i].launch)
    if (i + 1 < count) {
      await pit(c, 'again').click()
      await a.waitForSelector('dialog:has-text("wants a rematch")')
      await pit(a, 'again').click()
    }
  }
  assert(sessions.every((s) => s.impacts.length > 0 && !s.early))
  assert.deepEqual(...sessions.map((s) => s.impacts.map((hit) => hit.key)))
  assert.deepEqual(sessions[0].socket, sessions[1].socket)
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
  if (out)
    await writeFile(
      out + '/summary.json',
      JSON.stringify({ ok: !process.exitCode, sessions, errors, shots }, null, 2),
    )
  await b.close()
}
