import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
const b = await browser(),
  root = process.env.OUT || '.work/atlas'
await mkdir(root, { recursive: true })
try {
  for (const [kind, width, height] of [
    ['desk', 1440, 900],
    ['phone', 390, 844],
    ['short', 736, 375],
  ]) {
    const errors = [],
      p = await b.newPage({ viewport: { width, height }, hasTouch: kind !== 'desk' })
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    p.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text())
        console.log(m.text().slice(0, 640))
      }
    })
    p.setDefaultTimeout(8000)
    await p.goto(base + '/?film=1')
    await p.waitForFunction(() => window.gp?.view === 'watch')
    const shot = async (id) => {
      await p.evaluate(
        () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))),
      )
      await p.screenshot({ path: root + '/' + kind + '-' + id + '.jpg', quality: 94 })
    }
    const click = (action) => p.click('[data-do="' + action + '"]')
    const jump = (key) => p.click('[data-atlas="' + key + '"]')
    await p.evaluate(() => {
      window.gp.freeze()
      window.gp.advance(4625)
    })
    await shot('race')
    const before = await p.evaluate(() => window.gp.car.ticks)
    await p.keyboard.press('m')
    await shot('map')
    await jump('peak')
    await shot('peak')
    assert.match(await p.locator('.map-caption').innerText(), /54 contributions/)
    await jump('gap')
    await shot('break')
    assert.match(await p.locator('.map-caption').innerText(), /37 days off/)
    await jump('streak')
    await shot('streak')
    await p.keyboard.press('ArrowLeft')
    await click('mapPlus')
    await click('mapMinus')
    await p.mouse.move(width * 0.5, height * 0.5)
    await p.mouse.down()
    await p.mouse.move(width * 0.68, height * 0.39, { steps: 3 })
    await p.mouse.up()
    await click('mapReset')
    async function download(id) {
      const pending = p.waitForEvent('download')
      await click('mapSave')
      const png = await pending
      assert.equal(
        png.suggestedFilename(),
        'git-gp-city-sprint-' + (id === 'plan' ? 'year-map' : 'photo') + '.png',
      )
      await png.saveAs(root + '/' + kind + '-' + id + '.png')
    }
    await download('plan')
    await click('mapSwitch')
    await shot('photo')
    await jump('nose')
    await shot('nose')
    await download('front')
    await jump('detail')
    await shot('detail')
    await jump('wide')
    await shot('wide')
    await click('resume')
    assert.equal(await p.evaluate(() => window.gp.paused), false)
    assert.equal(await p.evaluate(() => window.gp.car.ticks), before)
    await p.evaluate(() => window.gp.advance(15))
    await shot('unpause')
    assert.deepEqual(errors, [])
    await p.close()
    console.log(kind, 'OK')
  }
} finally {
  await b.close()
}
