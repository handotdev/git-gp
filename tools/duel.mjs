import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { unpack, battle, totals } from '../src/replay.ts'
const b = await browser()
const shot = process.env.OUT || '.work/duel'
await mkdir(shot, { recursive: true })
let errors = []
async function session(phone = false) {
  const ctx = await b.newContext({
    viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    hasTouch: phone,
  })
  const p = await ctx.newPage()
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(m.text())
      console.log(m.text().slice(0, 750))
    }
  })
  p.setDefaultTimeout(8500)
  const open = async (url = base) => {
    if (url === p.url()) await p.reload()
    else await p.goto(url)
    await p.waitForFunction(() => !!window.gp)
    await p.evaluate(async () => {
      await window.gp.assets
      window.gp.freeze()
    })
  }
  const click = async (a) =>
    await p
      .locator('[data-do="' + a + '"]:visible')
      .last()
      .click()
  const photo = async (name) => p.screenshot({ path: shot + '/' + name + '.png' })
  const awaitView = async (v) => p.waitForFunction((v) => window.gp.view === v, v)
  const play = async (style, n = 13000) =>
    p.evaluate(([n, style]) => window.gp.advance(n, style), [n, style])
  const state = async () =>
    p.evaluate(() => {
      const g = window.gp
      return {
        view: g.view,
        leg: g.leg,
        slot: g.slot,
        data: g.track.cal.data,
        ms: g.car.finish,
        cup: g.cup,
      }
    })
  return { ctx, p, open, click, photo, awaitView, play, state }
}
try {
  const a = await session(),
    d = await session(true)
  await a.open()
  await a.p.click('.home .toggle')
  await a.click('cup')
  await a.photo('cup')
  await a.click('demoCup')
  await a.awaitView('ready')
  await a.photo('grid')
  await a.click('start')
  await a.awaitView('race')
  await a.play(-1, 1910)
  await a.photo('race')
  await a.click('pause')
  assert.equal(await a.p.evaluate(() => window.gp.paused), true)
  await a.photo('pause')
  await a.click('resume')
  assert.equal(await a.play(-1), 'podium')
  await a.photo('home')
  assert.equal((await a.state()).leg, 0)
  await a.click('next')
  await a.play(0.73)
  await a.photo('away')
  assert.equal((await a.state()).leg, 1)
  await a.click('share')
  const url = await a.p.inputValue('#link')
  const cup = unpack(url.split('#gp=')[1])
  assert.equal(cup.a.length, 2)
  assert.equal(cup.b.length, 0)
  console.log(
    'A both finishes',
    cup.a.map((r) => r.ms),
    'link length',
    url.length,
  )
  await d.p.addInitScript(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() + 86400000 * 53
  })
  await d.open(url)
  await d.awaitView('ready')
  await d.photo('mobileGrid')
  const initial = await d.state()
  assert.equal(initial.slot, 'b')
  assert.deepEqual(initial.data, cup.tracks[0])
  await d.click('start')
  await d.awaitView('race')
  await d.play(0.1, 1420)
  await d.photo('mobileDrive')
  await d.play(0.1, 3000)
  await d.photo('mobileDrift')
  await d.play(0.1)
  await d.photo('mobileHome')
  assert.equal((await d.state()).cup.b.length, 1)
  await d.click('next')
  await d.play(-1, 1500)
  const address = d.p.url()
  await d.open(address)
  assert.equal((await d.state()).cup.b.length, 1)
  assert.equal((await d.state()).leg, 1)
  assert.equal((await d.state()).view, 'ready')
  await d.click('start')
  await d.awaitView('race')
  await d.play(-1)
  await d.photo('mobileFinal')
  const finished = (await d.state()).cup
  assert.deepEqual(finished.tracks, cup.tracks)
  assert.equal(finished.b.length, 2)
  console.log(
    'B both finishes',
    finished.b.map((r) => r.ms),
    totals(finished),
    battle(finished),
  )
  assert(
    (await d.p.locator('.lap').innerText()).includes(
      Math.abs(totals(finished).margin).toLocaleString('en-US') + ' ms',
    ),
  )
  await d.open(d.p.url())
  assert.deepEqual((await d.state()).cup, finished)
  await d.click('share')
  const result = await d.p.inputValue('#link')
  await a.open(result)
  await a.photo('desktopResult')
  assert.deepEqual((await a.state()).cup, finished)
  assert.equal((await a.state()).slot, 'a')
  await a.click('scores')
  assert.equal(await a.p.locator('.scores td').count(), 6)
  await a.click('close')
  await a.click('home')
  await a.click('example')
  await a.awaitView('race')
  await a.play(0)
  await a.photo('solo')
  await a.click('share')
  const soloLink = await a.p.inputValue('#link')
  await d.open(soloLink)
  await d.click('start')
  await d.awaitView('race')
  await d.play(0.5, 3000)
  await d.photo('mobileSolo')
  await d.play(0.5)
  await d.photo('mobileFinished')
  assert.equal((await d.state()).cup.b.length, 1)
  await d.click('rematch')
  assert.equal((await d.state()).view, 'race')
  await d.play(-0.67)
  assert.equal((await d.state()).view, 'podium')
  console.log('Solo, rematch, cross-session links, both legs, date shift, return result and refresh OK')
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
