import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdirSync } from 'node:fs'

const root = process.env.OUT || '.work/cover-test'
const errors = []
mkdirSync(root, { recursive: true })
const b = await browser()
try {
  for (const [width, height, touch] of [
    [1440, 900, false],
    [390, 844, true],
    [568, 320, true],
    [768, 1024, true],
  ]) {
    const p = await b.newPage({
      viewport: { width, height },
      hasTouch: touch,
      reducedMotion: touch ? 'reduce' : 'no-preference',
    })
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 250))
    })
    p.setDefaultTimeout(12000)
    const shot = (key) => p.screenshot({ path: root + '/' + width + '-' + key + '.jpg', quality: 94 })
    await p.goto(base)
    await p.locator('.home').waitFor()
    await p.evaluate(async () => {
      await document.fonts.ready
      await document.querySelector('.marque img').decode()
    })
    const grip = p.locator('.inspect')
    assert.equal(await p.locator('.home header .word').count(), 1)
    assert.equal(await p.locator('.number').count(), 0)
    assert.equal(await p.locator('.home .sprint, .home animateMotion, .home #wake').count(), 0)
    assert.equal(
      await p
        .locator('.home h1')
        .innerText()
        .then((s) => s.replace(/\s+/g, ' ')),
      'Race your commits.',
    )
    assert.deepEqual(await p.locator('.entry .actions button').allInnerTexts(), ['Race demo'])
    assert.equal(await p.locator('.home [data-do=example] svg').count(), 0)
    assert.equal(
      await p.locator('[data-do=open],[data-do=import],[data-do=cycle],[data-do=teaser]').count(),
      0,
    )
    assert.equal(
      await p.locator('.marque').evaluate((el) => getComputedStyle(el, '::before').content),
      'none',
    )
    await shot('start')
    const box = await grip.boundingBox()
    const x = box.x + box.width * 0.49,
      y = box.y + box.height * 0.48
    if (touch) await grip.tap()
    else {
      await p.mouse.move(x, y)
      assert.equal(await p.locator('.marque.loaded canvas').count(), 0)
      await p.mouse.down()
    }
    await p.locator('.marque.loaded canvas').waitFor()
    if (touch) await p.waitForFunction(() => document.querySelector('.inspect').ariaValueNow === '144')
    await shot('3d')
    if (!touch) {
      await p.mouse.move(x + box.width * 0.33, y + box.height * 0.48, { steps: 38 })
      await p.waitForTimeout(180)
      await p.mouse.up()
      await p.waitForTimeout(280)
      await shot('tilt')
      assert.ok((await grip.getAttribute('aria-valuenow')) * 1 > 100)
    }
    await grip.press('Home')
    await p.waitForFunction(() => document.querySelector('.inspect').ariaValueNow === '54')
    await grip.press('ArrowRight')
    await p.waitForFunction(() => document.querySelector('.inspect').ariaValueNow === '69')
    await p.locator('[data-do=options]').click()
    assert.equal(await p.locator('[data-do=import],[data-do=open]').count(), 2)
    await p.locator('[data-do=close]').last().click()
    await p.locator('[data-do=example]').click()
    await p.locator('.race-tools').waitFor()
    assert.equal(await p.locator('canvas.sculpture').count(), 0)
    await p.waitForTimeout(620)
    await shot('enter')
    console.log(width, 'x', height, 'cover, model, interactions, settings files & start OK')
    await p.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
