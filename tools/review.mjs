import { browser, base } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { demo } from '../src/calendar.ts'
import { course } from '../src/course.ts'
import { event, pack, battle, Replay } from '../src/replay.ts'
import { drive } from './challenge.mjs'

const year = [demo(), demo(1)]
const data = event(year)
data.a = [drive(course(year[0]), -1), drive(course(year[1]), 0.73)]
data.b = [drive(course(year[0]), 0.1), drive(course(year[1]), -1)]
const highlight = battle(data)
assert(highlight)
const replay = new Replay(course(year[highlight.leg]), data.a[highlight.leg])
const moment = replay.timeAt(highlight.s)
const b = await browser(),
  errors = [],
  out = process.env.OUT || '.work/review'
try {
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
    [568, 320],
    [844, 390],
    [320, 568],
    [1024, 800],
  ]) {
    if (process.argv.length > 2 && !process.argv.includes(String(w))) continue
    const p = await b.newPage({ viewport: { width: w, height: h }, hasTouch: w <= 844 })
    p.setDefaultTimeout(7500)
    await mkdir(out + '/' + w, { recursive: true })
    const state = () =>
      p.evaluate(() => ({
        leg: gp.leg,
        view: gp.view,
        dialog: gp.dialog,
        ticks: gp.car.ticks,
        s: gp.car.s,
      }))
    const click = (a) =>
      p
        .locator('[data-do="' + a + '"]:visible')
        .last()
        .click()
    const deck = (a) =>
      p
        .locator('[data-review="' + a + '"]:visible')
        .last()
        .click()
    const step = (n) => p.evaluate((n) => gp.advance(n), n)
    const shot = (i) =>
      p.screenshot({ path: out + '/' + w + '/' + i + '.jpg', quality: 94, animations: 'disabled' })
    const seek = async (ms) => {
      await p.evaluate((ms) => {
        const input = document.querySelector('.transport input')
        input.value = String(ms)
        input.dispatchEvent(new Event('input'))
      }, ms)
      await step(0)
    }
    p.on('pageerror', (e) => {
      console.log(e.message)
      errors.push(e.message)
    })
    await p.goto(base + '/#gp=' + pack(data))
    await click('scores')
    await p.waitForFunction(() => window.gp?.dialog === 'result')
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
      gp.advance(0)
    })
    await shot(0)
    await click('decisive')
    assert.equal((await state()).view, 'watch')
    await step(564)
    assert(Math.abs((await state()).s - highlight.s) < 0.3)
    await shot(1)
    await deck('back')
    assert((await state()).s < highlight.s - 70)
    await deck('lead')
    await step(563)
    await shot(2)
    await deck('play')
    const stopped = await state()
    await step(300)
    assert.deepEqual(await state(), stopped)
    await p.keyboard.press('ArrowLeft')
    await step(0)
    assert((await state()).s < stopped.s)
    await deck('speed')
    await deck('camera')
    await seek(14200)
    await shot(3)
    await seek(33700)
    await shot(4)
    await deck('camera')
    await seek(14200)
    await shot(5)
    await deck('camera')
    await seek(28000)
    await shot(6)
    await seek(32750)
    await shot(7)
    await deck('camera')
    await seek(moment - 50)
    await deck('play')
    await step(13400)
    assert.equal((await state()).dialog, 'result')
    assert.equal((await state()).leg, 1)
    await click('close')
    await step(0)
    await shot(8)
    await p.mouse.click(w * 0.5, h * 0.5 + ((await p.evaluate(() => gp.world.gridSize())) * 3.5) / 53)
    assert.equal((await state()).view, 'watch')
    const day = await p.evaluate(() => gp.track.dayAt(gp.car.s).id)
    assert.equal(day, 185)
    await shot(9)
    await click('endwatch')
    assert.equal((await state()).view, 'podium')
    await click('home')
    await click('example')
    await p.waitForFunction(() => gp.view === 'race')
    await p.keyboard.press('v')
    await step(900)
    await shot(10)
    await step(1720)
    await shot(11)
    await step(2470)
    await shot(12)
    await step(3320)
    await shot(13)
    await step(11000)
    assert.equal((await state()).view, 'podium')
    assert.equal(await p.evaluate(() => gp.car.finish), 74843)
    console.log(w, h, 'All views and lead replay verified at', highlight, Math.round(moment))
    await p.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
