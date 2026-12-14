import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
import { totals } from '../src/replay.ts'
const out = '.work/rooms'
await mkdir(out, { recursive: true })
const b = await browser(),
  errors = []
const real = process.argv.includes('real')
async function open(url, number) {
  const p = await b.newPage({ viewport: { width: 1160, height: 720 } })
  p.setDefaultTimeout(14000)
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
        await r.p.keyboard.down('w')
      }
      await pair[0].p.waitForFunction(() => window.gp.car.ticks > 205)
      if (!real) await Promise.all(pair.map((r) => r.p.evaluate(() => window.gp.freeze())))
      const stats = await Promise.all(pair.map((r) => r.state()))
      console.log('actual sync', stats)
      assert.ok(Math.abs(stats[0].elapsed - stats[1].elapsed) < 28)
      assert.ok(stats.every((r) => r.remote > 2))
      await pair[0].shot('live')
    } else await Promise.all(pair.map((r) => r.p.evaluate(() => window.gp.freeze())))
    if (!real) {
      for (let i = 0; i < 6; i++) await Promise.all(pair.map((r, j) => r.play(1120, j ? 1.85 : -1.85)))
      await pair[0].shot('drive')
      await pair[0].play(4400, -1.85)
      await pair[1].play(4400, 1.85)
    }
    const step = leg === 0 ? 'intermission' : 'result'
    await Promise.all(
      pair.map((r) =>
        r.p.waitForFunction((d) => window.gp.dialog === d, step, { timeout: real ? 105000 : 7500 }),
      ),
    ).catch(async (e) => {
      console.log(await Promise.all(pair.map((r) => r.state())))
      throw e
    })
    const result = await Promise.all(pair.map((r) => r.state()))
    console.log('Finishes', result)
    assert.deepEqual(result[0].times, result[1].times)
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
