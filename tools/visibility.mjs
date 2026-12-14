import { browser, base } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const b = await browser()
const root = process.env.OUT || '.work/visibility'
try {
  for (const [id, width, height] of [
    ['mobile', 390, 844],
    ['narrow', 320, 568],
    ['landscape', 740, 375],
  ]) {
    const path = root + '/' + id
    await mkdir(path, { recursive: true })
    const p = await b.newPage({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
      reducedMotion: 'no-preference',
    })
    await p.goto(base + '/?reel=1')
    await p.locator('[data-studio=race]').click()
    await p.waitForSelector('.race-tools')
    await p.evaluate(() => gp.freeze())
    let last = await p.evaluate(() => Math.round(gp.intro * 120))
    for (const frame of [80, 331, 644, 746, 1102, 1220, 1258, 1291, 1330, 1400]) {
      if (frame <= last) continue
      const active = await p.evaluate((n) => {
        gp.advance(n, null)
        return getComputedStyle(document.querySelector('.pads')).visibility === 'visible'
      }, frame - last)
      last = frame
      if (!process.env.BASELINE) assert.equal(active, frame >= 600)
      await p.screenshot({ path: path + '/' + frame + '.jpg', animations: 'disabled', quality: 94 })
    }
    await p.close()
    console.log(id, 'verified')
  }
} finally {
  await b.close()
}
