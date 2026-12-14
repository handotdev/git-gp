import { browser, base } from './browser.mjs'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const root = process.env.OUT || '.work/practice'
const b = await browser(),
  errors = []
const payload = await readFile('public/sundaze-race.gp', 'utf8')
try {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 568],
    [740, 375],
    [1024, 600],
    [1280, 720],
  ]) {
    if (process.argv.length > 2 && !process.argv.includes(String(width))) continue
    const pic = root + '/' + width
    await mkdir(pic, { recursive: true })
    const p = await b.newPage({
      viewport: { width, height },
      hasTouch: width < 850,
      reducedMotion: 'no-preference',
    })
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    p.setDefaultTimeout(7000)
    const shot = (id) =>
      p.screenshot({ path: pic + '/' + id + '.jpg', quality: 93, animations: 'disabled' })
    const press = (k) => p.keyboard.press(k)
    const click = (id) =>
      p
        .locator('[data-do="' + id + '"]:visible')
        .last()
        .click()
    const input = p.locator('.slip-plot input')
    const step = (n, style = 0) => p.evaluate(([n, k]) => gp.advance(n, k), [n, style])
    await p.goto(base + '/#finish=b0.' + payload)
    await p.waitForFunction(() => window.gp?.view === 'podium')
    await p.evaluate(async () => {
      await gp.assets
      gp.freeze()
    })
    const original = await p.evaluate(() => [location.hash, gp.cup, JSON.stringify(localStorage)])
    await p.click('.finish .toggle')
    await click('timing')
    await input.evaluate((e) => {
      e.value = '1766'
      e.dispatchEvent(new Event('input'))
    })
    await p.locator('.slip-practice').scrollIntoViewIfNeeded()
    await shot(1)
    await p.locator('.slip-practice').click()
    await step(55)
    await shot(2)
    await click('pause')
    await click('resume')
    await step(514)
    await shot(3)
    await press('r')
    assert.equal(await p.evaluate(() => gp.practice.attempts), 2)
    await step(100)
    await step(355, 1)
    const ticks = await p.evaluate(() => gp.car.ticks)
    await press('c')
    await step(1, null)
    assert.equal(await p.evaluate(() => gp.car.ticks), ticks + 1)
    assert.equal(await p.evaluate(() => gp.practice.attempts), 2)
    await press('r')
    assert.equal(await p.evaluate(() => gp.practice.attempts), 3)
    await step(2100)
    await shot(4)
    const delta = await p.evaluate(() => gp.practice.gap)
    await press('r')
    await step(1300)
    assert.equal(await p.evaluate(() => gp.practice.gap), delta)
    assert.equal(await p.evaluate(() => gp.dialog), 'practiceEnd')
    await click('endPractice')
    assert.equal(await input.inputValue(), '1766')
    assert.deepEqual(
      await p.evaluate(() => [location.hash, gp.cup, JSON.stringify(localStorage)]),
      original,
    )
    for (const key of ['Home', 'End']) {
      await input.press(key)
      await p.locator('.slip-practice').click()
      await step(4500)
      assert.equal(await p.evaluate(() => gp.dialog), 'practiceEnd')
      await press('Escape')
    }
    assert.deepEqual(
      await p.evaluate(() => [location.hash, gp.cup, JSON.stringify(localStorage)]),
      original,
    )
    await click('close')
    await click('rematch')
    await p.waitForFunction(() => gp.view === 'race')
    await step(12500)
    assert.equal(await p.evaluate(() => !!gp.practice), false)
    assert.equal(await p.evaluate(() => gp.cup.b[0].ms), 74843)
    console.log(width, 'section delta', delta, 'ms · retry, reset, boundaries, return, rematch OK')
    await p.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
