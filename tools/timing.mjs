import { browser, base } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { pack } from '../src/replay.ts'
import { photoFinish } from './challenge.mjs'

const b = await browser(),
  errors = [],
  root = process.env.OUT || '.work/timing'
const dual = photoFinish()
try {
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [390, 844],
    [320, 568],
    [1024, 800],
    [844, 390],
    [375, 667],
  ]) {
    if (process.argv.length > 2 && !process.argv.includes(String(width))) continue
    const out = root + '/' + width
    await mkdir(out, { recursive: true })
    const p = await b.newPage({ viewport: { width, height }, hasTouch: width < 1024 })
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    p.setDefaultTimeout(7000)
    const click = (a) =>
      p
        .locator('[data-do="' + a + '"]:visible')
        .last()
        .click()
    const step = async (n) => p.evaluate((n) => window.gp.advance(n), n)
    const shot = (i) => p.screenshot({ path: out + '/' + i + '.jpg', quality: 94 })
    const check = async () =>
      assert(
        await p.evaluate(() => {
          const el = document.querySelector('.timing')
          return el && el.scrollWidth <= innerWidth
        }),
      )
    await p.goto(base + '/#finish=b0.' + pack(dual))
    await p.waitForFunction(() => window.gp?.view === 'podium')
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
      gp.advance(0)
    })
    await shot(0)
    await p.click('.finish .toggle')
    await click('timing')
    await check()
    assert.match(await p.locator('.slip-kpis').innerText(), /−0.007/)
    await shot(1)
    const slider = p.locator('.slip-plot input')
    await slider.focus()
    await slider.press('Home')
    await slider.press('ArrowRight')
    assert.equal(Number(await slider.inputValue()), 18)
    await p.locator('.slip-watch').click()
    assert.equal(await p.evaluate(() => gp.view), 'watch')
    await step(142)
    assert(Math.abs((await p.evaluate(() => gp.car.s)) - 18) < 6)
    await shot(2)
    await click('endwatch')
    assert.equal(await p.evaluate(() => gp.dialog), 'timing')
    const july = p.getByRole('button', { name: /Replay Jul/ })
    await july.scrollIntoViewIfNeeded()
    await shot(3)
    await july.click()
    await step(147)
    assert.equal(await p.evaluate(() => gp.track.dayAt(gp.car.s).month), 'Jul')
    await step(12000)
    assert.equal(await p.evaluate(() => gp.dialog), 'timing')
    await click('close')
    await click('home')
    await click('example')
    await p.waitForFunction(() => gp.view === 'race')
    await step(12000)
    await p.click('.finish .toggle')
    await click('timing')
    await check()
    await shot(4)
    await p.locator('.insight').click()
    await step(300)
    await click('endwatch')
    await p.keyboard.press('Escape')
    assert.equal(await p.evaluate(() => gp.dialog), '')
    await p.close()
    console.log(width, 'two runs, monthly splits, keyboard scrub, replay and return verified')
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
