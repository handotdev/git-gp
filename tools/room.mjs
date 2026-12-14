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
    await p.screenshot({ path: out + '/' + number + name + '.png', animations: 'disabled' })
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
try {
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
} finally {
  await b.close()
}
