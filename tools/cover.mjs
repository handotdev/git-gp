// Exercise the actual cold page, without requesting gp.assets or using its
// simulation clock. This also runs against the compiled game.
import { browser, base } from './browser.mjs'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'
import { demo, raceDay } from '../src/calendar.ts'

const root = process.env.OUT || '.work/cover-test'
const errors = []
// Sample the actual composite. CSS alone can't detect a different WebGL clear color.
async function background(page, shot) {
  return page.evaluate(async (data) => {
    const frame = new Image()
    frame.src = 'data:image/png;base64,' + data
    await frame.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(frame, -10, -10)
    return [...ctx.getImageData(0, 0, 1, 1).data]
  }, shot.toString('base64'))
}
await mkdir(root, { recursive: true })
const b = await browser()
try {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 568],
    [568, 320],
    [768, 1024],
  ]) {
    const touch = width < 850
    const p = await b.newPage({
      viewport: { width, height },
      hasTouch: touch,
      isMobile: touch,
      reducedMotion: 'no-preference',
    })
    const files = []
    p.setDefaultTimeout(15000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (r) => files.push(new URL(r.url()).pathname))
    await p.addInitScript(() => {
      const native = HTMLCanvasElement.prototype.getContext
      const frame = window.requestAnimationFrame
      window.framesRequested = 0
      window.requestAnimationFrame = (fn) => {
        window.framesRequested++
        return frame.call(window, fn)
      }
      window.gpuContexts = 0
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (type.startsWith('webgl')) window.gpuContexts++
        return native.call(this, type, ...args)
      }
    })
    const snap = (name) => p.screenshot({ path: root + '/' + width + '-' + name + '.png' })
    const idle = async () => {
      await p.waitForTimeout(120)
      const before = await p.evaluate(() => window.framesRequested)
      await p.waitForTimeout(200)
      assert.equal(await p.evaluate(() => window.framesRequested), before, 'Home kept scheduling frames')
    }
    await p.goto(base)
    await p.waitForSelector('#user')
    await p.evaluate(() => document.fonts.ready)
    assert.equal(await p.locator('[role=img][aria-label="git.gp"]').count(), 1)
    assert.equal(await p.locator('.home h1').innerText(), 'Your commits build the track.')
    assert.equal(await p.locator('button:visible').count(), 3)
    assert.equal(
      await p.locator('.home canvas,.home img,.marque,.inspect,.home [data-do=example] svg').count(),
      0,
    )
    assert.equal(await p.locator('.home [data-do=example]').innerText(), 'Race demo track')
    assert.equal(await p.locator('.home .byline').getAttribute('href'), 'https://x.com/handotdev')
    assert.equal(await p.locator('#solo button').innerText(), 'Race')
    assert.equal(await p.locator('#user').getAttribute('placeholder'), 'GitHub username')
    assert.equal(await p.evaluate(() => window.gpuContexts), 0)
    if (await p.evaluate(() => typeof window.gp === 'undefined')) {
      assert(!files.some((s) => /\/assets\/(three-|main-)/.test(s)))
    }
    const bounds = await p.evaluate(() => {
      const home = document.querySelector('.home')
      const field = document.querySelector('#user')
      const sizes = [...document.querySelectorAll('.home button,.home input')]
        .filter((e) => e.clientWidth)
        .map((e) => [e.clientWidth, e.clientHeight])
      return [home.scrollWidth, home.scrollHeight, parseFloat(getComputedStyle(field).fontSize), sizes]
    })
    assert.deepEqual(bounds.slice(0, 2), [width, height])
    assert(bounds[2] >= 16)
    assert(bounds[3].every(([x, y]) => x >= 44 && y >= 44))
    const sheet = await background(p, await snap('start'))
    const toggle = p.locator('.toggle')
    const modes = p.getByRole('radio')
    assert.equal(await modes.count(), 2)
    const solo = p.getByRole('radio', { name: 'Single player' })
    const friend = p.getByRole('radio', { name: 'Play with friend' })
    assert(await solo.isChecked())
    await p.keyboard.press('Tab')
    assert(await solo.evaluate((e) => e === document.activeElement))
    await p.keyboard.press('ArrowRight')
    assert(await friend.isChecked())
    await p.keyboard.press('Space')
    await p.keyboard.press('Enter')
    await snap('friend')
    assert(await friend.isChecked())
    assert(!files.some((s) => s.startsWith('/api/')))
    assert.equal(await p.evaluate(() => window.gpuContexts), 0)
    await p.keyboard.press('ArrowLeft')
    await p.keyboard.press('Tab')
    assert(await p.locator('#user').evaluate((e) => e === document.activeElement))
    await p.keyboard.press('Enter')
    await p.waitForSelector('#user[aria-invalid=true]')
    assert(!files.some((s) => s.startsWith('/api/')))
    await p.fill('#user', '@bad/name')
    await p.click('#solo button')
    assert.match(await p.innerText('#lookup-note'), /Check the GitHub username/)
    await p.fill('#user', '@pilot')
    await friend.check()
    assert.equal(await p.inputValue('#user'), '@pilot')
    await solo.check()
    assert.equal(await p.inputValue('#user'), '@pilot')
    await p.focus('#user')
    assert.equal(await p.innerText('#lookup-note'), '')
    assert.equal(await p.locator('#solo label span').isVisible(), false)
    await snap('focus')
    if (touch) {
      const available = height < 400 ? 154 : height < 620 ? 298 : 421
      const hits = await p.evaluate((h) => {
        Object.defineProperty(visualViewport, 'height', { value: h, configurable: true })
        visualViewport.dispatchEvent(new Event('resize'))
        const visible = ['#user', '#solo button', '.home [data-do=example]'].every((sel) => {
          const element = document.querySelector(sel)
          const r = element.getBoundingClientRect()
          return (
            r.top >= 0 &&
            r.bottom <= h &&
            element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          )
        })
        delete visualViewport.height
        visualViewport.dispatchEvent(new Event('resize'))
        return visible
      }, available)
      assert(hits, 'Keyboard covered an action')
    }
    await toggle.click()
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    await p.waitForSelector('#game-links')
    await snap('menu')
    await p.keyboard.press('ArrowDown')
    assert.equal(await p.evaluate(() => document.activeElement.dataset.do), 'cup')
    await p.keyboard.press('Escape')
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    await toggle.click()
    await p.mouse.click(5, 5)
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false')
    for (const name of ['guide', 'cup', 'options']) {
      await toggle.click()
      await p.click('#game-links [data-do=' + name + ']')
      await p.waitForSelector('[role=dialog]')
      const heading = { guide: 'How to drive', cup: 'Home & Away', options: 'Settings' }[name]
      assert(await p.getByRole('dialog', { name: heading }).isVisible())
      if (name === 'guide') {
        const keys = p.locator('.keys')
        assert.equal(await keys.isVisible(), !touch)
        await p.locator('.instructions summary').first().click()
        assert(await keys.isVisible())
        assert.match(await keys.innerText(), /Shift/)
        assert(!(await keys.locator('kbd').allTextContents()).includes('C'))
      }
      if (name === 'cup') {
        await p.fill('#a', '@home')
        await p.fill('#b', 'away')
        assert.equal(await p.locator('.field span:visible').count(), 1)
      }
      if (name === 'options') {
        assert.equal(await p.locator('[data-do=import],[data-do=open]').count(), 2)
        assert.equal(await p.locator('#sound,#night').count(), 2)
      }
      await p.keyboard.press('Escape')
      await p.waitForSelector('#overlay:empty', { state: 'attached' })
      assert(await toggle.evaluate((e) => document.activeElement === e))
      assert.equal(await p.inputValue('#user'), '@pilot')
    }
    assert.equal(await p.evaluate(() => window.gpuContexts), 0)
    assert(!files.some((s) => /\.glb$|mare\.|showroom|contact.webp|\/api\//.test(s)))
    await idle()
    if (touch) await p.tap('[data-do=example]')
    else await p.click('[data-do=example]')
    await p.waitForSelector('.race-tools')
    assert.equal(await p.evaluate(() => window.gpuContexts), 1)
    await p.waitForTimeout(670)
    assert.deepEqual(await background(p, await snap('enter')), sheet, 'The demo changed the background')
    await p.keyboard.press('Escape')
    await p.click('[data-do=home]')
    await p.waitForSelector('#solo')
    assert.equal(await p.locator('#screen').isVisible(), false)
    assert.equal(await p.inputValue('#user'), '')
    await idle()
    await p.keyboard.press('Enter')
    await p.waitForSelector('.race-tools')
    assert.equal(await p.evaluate(() => window.gpuContexts), 1)
    await p.close()
    console.log(width, height, 'single field, menu, keyboard, no initial GPU, demo and return OK')
  }
  // A delayed lookup must not win over a newer edit or demo choice.
  for (const edit of [true, false]) {
    const p = await b.newPage()
    p.setDefaultTimeout(12000)
    p.on('pageerror', (e) => errors.push(e.message))
    const release = Promise.withResolvers()
    await p.route('**/api/record?*', (r) =>
      r.fulfill({
        headers: { Date: new Date(raceDay(demo())).toUTCString() },
        json: { day: raceDay(demo()), record: null },
      }),
    )
    await p.route('**/api/calendar?*', async (r) => {
      const handle = new URL(r.request().url()).searchParams.get('user')
      if (handle === 'first') await release.promise
      await r.fulfill({ json: { ...demo(1), origin: 'github', handle } })
    })
    await p.goto(base)
    await p.waitForSelector('#user')
    const sheet = await background(p, await p.screenshot())
    await p.fill('#user', '@first')
    const arrived = p.waitForRequest('**/api/calendar?user=first*')
    await p.keyboard.press('Enter')
    await arrived
    await p.waitForSelector('#solo [aria-busy=true]')
    await p.keyboard.press('Enter')
    assert.equal(await p.locator('#solo [aria-busy=true]').count(), 1)
    if (edit) {
      await p.fill('#user', 'second')
      await p.keyboard.press('Enter')
    } else await p.click('[data-do=example]')
    await p.waitForSelector('.race-tools')
    if (edit) assert.equal(new URL(p.url()).pathname, '/second')
    else assert.equal(new URL(p.url()).hash.startsWith('#run='), true)
    const link = p.url()
    release.resolve()
    await p.waitForTimeout(570)
    assert.deepEqual(
      await background(p, await p.screenshot()),
      sheet,
      'The calendar changed the background',
    )
    assert.equal(p.url(), link)
    await p.close()
    console.log('Delayed first lookup preserved', edit ? 'second profile' : 'demo')
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
