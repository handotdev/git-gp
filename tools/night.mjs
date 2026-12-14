import { browser, base } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { unpack } from '../src/replay.ts'

const dir = process.env.OUT || '.work/night'
await mkdir(dir, { recursive: true })
const b = await browser(),
  errors = []
async function client(url, phone = false) {
  const p = await b.newPage({
    viewport: phone ? { width: 375, height: 812 } : { width: 1440, height: 900 },
    hasTouch: phone,
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 485))
  })
  p.setDefaultTimeout(9500)
  await p.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  const ready = async () => {
    await p.waitForFunction(() => window.gp?.world)
    await p.evaluate(async () => {
      await window.gp.assets
      window.gp.freeze()
    })
  }
  const check = async (state) => assert.equal(await p.evaluate(() => window.gp.world.night), state)
  const click = async (a) =>
    p
      .locator('[data-do=' + a + ']:visible')
      .last()
      .click()
  const state = async (name) => p.waitForFunction((v) => window.gp.view === v, name)
  const drive = async (n) => p.evaluate((n) => window.gp.advance(n), n)
  const shot = async (id) => p.screenshot({ path: dir + '/' + id + '.jpg', quality: 94 })
  await p.goto(url)
  await ready()
  return { p, ready, click, drive, check, state, shot }
}
try {
  const a = await client(base)
  await a.check(false)
  await a.p.click('.home .toggle')
  await a.click('options')
  await a.p.check('#night')
  await a.click('close')
  await a.check(true)
  assert.match(a.p.url(), /night=1/)
  await a.p.reload()
  await a.ready()
  await a.check(true)
  await a.shot('garage')
  await a.click('example')
  await a.state('race')
  await a.drive(120)
  await a.shot('opening')
  await a.drive(710)
  await a.shot('grid')
  await a.drive(1790)
  await a.shot('arches')
  await a.p.keyboard.press('n')
  await a.check(false)
  await a.drive(1)
  await a.shot('sunlight')
  await a.p.keyboard.press('n')
  await a.check(true)
  await a.drive(12000)
  await a.state('podium')
  await a.click('share')
  const link = await a.p.inputValue('#link')
  assert.match(link, /\?night=1#gp=/)
  const run = unpack(link.split('#gp=')[1])
  assert.equal(run.a[0].ms, 74843)
  await a.click('close')
  await a.p.click('.finish .toggle')
  await a.click('reel')
  await a.p.click('[data-studio=link]')
  const film = await a.p.inputValue('[aria-label="Film link"]')
  assert.match(film, /\?night=1#reel=/)
  await a.p.close()
  const b = await client(link, true)
  await b.state('ready')
  await b.check(true)
  await b.shot('invite')
  await b.click('start')
  await b.state('race')
  await b.drive(4834)
  await b.shot('bridge')
  // Direct rendering on mobile must keep the asphalt opaque. A mask
  // leaking into the browser compositor turns it white in screenshots.
  const luminance = await b.p.evaluate(
    async (src) => {
      const image = new Image()
      image.src = src
      await image.decode()
      const c = document.createElement('canvas')
      c.width = 48
      c.height = 32
      const g = c.getContext('2d')
      g.drawImage(image, 163, 427, 48, 32, 0, 0, 48, 32)
      const rgba = g.getImageData(0, 0, 48, 32).data
      return rgba.reduce((a, b, i) => a + (i % 4 === 3 ? 0 : b), 0) / (48 * 32 * 3)
    },
    'data:image/png;base64,' + (await b.p.screenshot()).toString('base64'),
  )
  assert.ok(luminance > 6 && luminance < 102, 'night road brightness ' + luminance)
  await b.drive(12000)
  await b.state('podium')
  assert.equal(await b.p.evaluate(() => window.gp.car.finish), run.a[0].ms)
  await b.p.click('.finish .toggle')
  await b.click('options')
  assert.ok(await b.p.isChecked('#night'))
  await b.p.uncheck('#night')
  await b.check(false)
  await b.p.reload()
  await b.ready()
  await b.check(false)
  await b.p.close()
  const c = await client(film)
  await c.p.waitForSelector('.studio')
  await c.check(true)
  assert.equal(c.p.url(), film)
  await c.p.close()
  assert.deepEqual(errors, [])
  console.log('Matching race times after lighting switches, night invite and film load in new browsers')
} finally {
  await b.close()
}
