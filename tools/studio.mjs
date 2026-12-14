// Exercise the same buttons and downloaded files a player gets.
import { browser, base } from './browser.mjs'
import { mkdir, writeFile, stat } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { course } from '../src/course.ts'
import { demo } from '../src/calendar.ts'
import { drive } from './challenge.mjs'
import { pack, event } from '../src/replay.ts'
const root = process.env.OUT || '.work/studio',
  b = await browser()
await mkdir(root, { recursive: true })
try {
  for (const [id, width, height, fixture] of [
    ['wide', 1440, 900],
    ['tall', 390, 844, 2],
    ['short', 740, 375, 1],
    ['solo', 1366, 768, 0],
    ['tiny', 320, 568],
  ]) {
    if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue
    const context = await b.newContext({ viewport: { width, height }, hasTouch: width < 800 })
    await context.addInitScript(() => {
      let clipboard = ''
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async readText() {
            return clipboard
          },
          async writeText(value) {
            clipboard = value
          },
        },
      })
    })
    const p = await context.newPage()
    const errors = []
    p.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message, e.stack?.slice(0, 320))
    })
    p.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text())
        console.log(m.text().slice(0, 470))
      }
    })
    p.setDefaultTimeout(13000)
    const shot = async (key) => p.screenshot({ path: root + '/' + id + '-' + key + '.jpg', quality: 93 })
    const sel = (action) => p.locator('[data-studio="' + action + '"]')
    const set = async (n) => {
      await p.locator('.studio [type=range]').evaluate((s, n) => {
        s.value = n
        s.dispatchEvent(new Event('input'))
      }, String(n))
    }
    const finished = id === 'solo' || id === 'short'
    if (fixture === undefined) await p.goto(base + '/?reel=1')
    else {
      const y = demo(fixture)
      const race = { ...event([y]), a: [drive(course(y))], b: [] }
      if (fixture === 1) race.b.push(drive(course(y), 0.72))
      await p.goto(base + (finished ? '#finish=a0.' : '#reel=') + pack(race))
      if (finished) {
        await p.click('.finish .toggle')
        await p.click('[data-do=reel]')
      }
    }
    await sel('play').waitFor({ state: 'visible' })
    await set(3.21)
    await p.waitForFunction(() => {
      const el = document.querySelector('[data-studio=save]')
      return el.hidden || !el.disabled
    })
    await shot('skyline')
    console.log(id, 'encoder', await sel('save').innerText(), await p.locator('.studio-status').innerText())
    await set(10.23)
    await shot('pass')
    await sel('listen').click()
    await p.waitForTimeout(170)
    await set(11.98)
    await shot('bridge')
    await set(16.19)
    await shot('margin')
    await sel('link').click()
    await p.waitForFunction(() => document.querySelector('.studio-status').innerText.includes('copied'))
    const link = await p.evaluate(() => navigator.clipboard.readText())
    assert.ok(link.startsWith(locationPrefix() + '#reel='))
    function locationPrefix() {
      return base.replace(/\/$/, '') + '/'
    }
    const rival = await b.newPage({ viewport: { width: 1024, height: 695 } })
    await rival.goto(link)
    await rival.click('[data-studio=race]')
    await rival.waitForSelector('.race-tools')
    await rival.close()
    const renderFull = process.env.RENDER !== '0' && !['tiny', 'short'].includes(id)
    if (await sel('save').isVisible()) {
      await sel('save').click()
      await p.waitForFunction(() =>
        document.querySelector('[data-studio=save]').textContent.includes('Cancel'),
      )
      await shot('render')
      await sel('save').click()
      await p.waitForFunction(() =>
        document.querySelector('.studio-status').textContent.includes('cancelled'),
      )
      if (renderFull) {
        const start = Date.now()
        const pending = p.waitForEvent('download', { timeout: 115000 })
        await sel('save').click()
        const file = await pending
        const name = fixture === 2 ? 'offshore' : 'city-sprint'
        assert(file.suggestedFilename().startsWith('git-gp-' + name + '-'))
        const path = root + '/' + id + '.' + file.suggestedFilename().split('.').at(-1)
        await file.saveAs(path)
        const size = (await stat(path)).size
        assert.ok(size > 1000000 && size < 64000000)
        const duration = await p.evaluate(async () => {
          const el = document.createElement('video')
          el.src = document.querySelector('.studio-status a').href
          await new Promise((resolve, reject) => {
            el.onloadedmetadata = resolve
            el.onerror = reject
          })
          return { duration: el.duration, w: el.videoWidth, h: el.videoHeight }
        })
        assert.ok(Math.abs(duration.duration - 18) < 0.18)
        console.log(id, 'saved', path, size, duration, Date.now() - start + ' ms')
      }
    }
    await sel(width > height ? 'tall' : 'wide').click()
    await set(3.71)
    await shot('changed')
    await sel('close').click()
    await p.waitForSelector('.page')
    assert.equal(await p.locator('.studio').count(), 0)
    const settle = () =>
      p.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    await settle()
    const clip = { x: 0, y: Math.floor(height * 0.35), width, height: Math.floor(height * 0.3) }
    const before = await p.screenshot({ clip })
    await p.evaluate(() => window.dispatchEvent(new Event('resize')))
    await settle()
    assert.ok(before.equals(await p.screenshot({ clip })), 'closing the film restores the grid')
    await shot('back')
    assert.deepEqual(errors, [])
    console.log(id, 'link bytes', link.length, 'OK')
    await context.close()
  }
} finally {
  await b.close()
}
