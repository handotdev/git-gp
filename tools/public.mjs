// Run against the compiled game, locally or on a production origin.
// No window.gp helpers, test-only pausing or injected game state.
import { browser, base } from './browser.mjs'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { unpack } from '../src/replay.ts'
import { feature } from '../src/feature.ts'
import { time } from '../src/drive.ts'
import { mirrorBox } from '../src/mirror.ts'
import { cardMeta, homeCard, inviteCard, invitePath } from '../src/cards.ts'

const root = process.env.OUT || '.work/public'
const tests = process.argv.slice(2)
const selected = (id) => !tests.length || tests.includes(id)
await mkdir(root, { recursive: true })
const errors = []
const b = await browser()
// Read only the visible production HUD. The mirror has a dark rim
// surrounding a clear window onto the rear-facing 3D camera.
async function rearView(p, open) {
  const { width, height } = p.viewportSize()
  await p.waitForFunction(
    ({ x, y, w, h, open }) => {
      const hud = document.querySelector('#hud')
      const ctx = hud.getContext('2d')
      const alpha = (Y) =>
        ctx.getImageData(((x + w / 2) * hud.width) / innerWidth, (Y * hud.height) / innerHeight, 1, 1)
          .data[3]
      return (alpha(y) > 240 && alpha(y + h / 2) === 0) === open
    },
    { ...mirrorBox(width, height), open },
    { timeout: 3500 },
  )
}
async function visit(path = '', phone = false) {
  const p = await b.newPage(
    phone
      ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
      : { viewport: { width: 1440, height: 900 } },
  )
  p.setDefaultTimeout(22000)
  // Exercise the deployed site without generating analytics for test visits.
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true })
  })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 260))
  })
  const r = await p.goto(new URL(path, base).href)
  assert.equal(r.status(), 200)
  await p.locator('.page,.race-tools,.studio').first().waitFor({ state: 'visible' })
  assert.equal(await p.evaluate(() => typeof window.gp), 'undefined')
  await p.evaluate(() => document.fonts.ready)
  const snap = (key) =>
    p.screenshot({ path: root + '/' + key + '.jpg', quality: 91, animations: 'disabled' })
  const trigger = (name) =>
    p
      .locator('[data-do="' + name + '"]:visible')
      .last()
      .click()
  return { p, snap, trigger }
}
try {
  if (selected('assets')) {
    const qr = await fetch(base)
    const html = await qr.text()
    assert.match(html, /git\.gp/)
    for (const path of ['/Octocat', '/octocat/', '/race', '/join', '/a-2/?night=1', '/' + 'a'.repeat(39)]) {
      const response = await fetch(base + path)
      assert.equal(response.status, 200, 'Profile route ' + path)
      assert.equal(await response.text(), html, 'Profile page ' + path)
    }
    for (const file of ['icon.svg', 'favicon.ico', 'apple-touch-icon.png']) {
      assert(html.includes('href="/' + file))
      const icon = await fetch(base + '/' + file)
      assert.equal(icon.status, 200)
      assert.match(icon.headers.get('content-type'), /^image\//)
      assert((await icon.arrayBuffer()).byteLength > 200)
    }
    assert(html.includes('<title>git.gp - Race your commits</title>'))
    // Preview bots receive no fragment and don't run the game.
    const invite = await fetch(base + invitePath, { headers: { 'User-Agent': 'Twitterbot/1.0' } })
    assert.equal(invite.status, 200)
    const shared = await invite.text()
    assert.equal(await (await fetch(base + invitePath + '/?night=1')).text(), shared)
    assert(!shared.includes('#race='))
    assert(!shared.includes(homeCard.title))
    assert.equal(shared.match(/<script[^>]+src="[^"]+"/)?.[0], html.match(/<script[^>]+src="[^"]+"/)?.[0])
    const mp4 = await fetch(base + '/sundaze.mp4', { headers: { Range: 'bytes=0-4095' } })
    assert.equal(mp4.status, 206)
    assert.equal((await mp4.arrayBuffer()).byteLength, 4096)
    const glb = await fetch(base + '/mare.glb')
    assert.equal(new TextDecoder().decode((await glb.arrayBuffer()).slice(0, 4)), 'glTF')
    const saved = unpack(await (await fetch(base + '/sundaze.gp')).text())
    assert.equal(saved.a[0].ms, feature.rival)
    const { p, snap } = await visit()
    for (const [page, card] of [
      [html, homeCard],
      [shared, inviteCard],
    ]) {
      assert(page.includes('<title>' + card.title + '</title>'))
      const found = page.match(/property="og:image" content="([^"]+)"/)?.[1]
      assert(found?.endsWith(card.image))
      if (base.startsWith('https:')) assert(found.startsWith('https://'))
      const origin = found.slice(0, -card.image.length)
      for (const [key, value] of Object.entries(cardMeta(card, origin))) {
        const attr = key.startsWith('og:') ? 'property' : 'name'
        const tag = attr + '="' + key + '"'
        assert.equal(page.split(tag).length, 2, 'Exactly one ' + key)
        assert(page.includes(tag + ' content="' + value + '"'))
      }
      const art = await fetch(new URL(found, base))
      assert.equal(art.status, 200)
      assert.match(art.headers.get('Content-Type'), /^image\/jpeg/)
      assert.deepEqual(
        await p.evaluate(async (url) => {
          const image = new Image()
          image.src = url
          await image.decode()
          return [image.naturalWidth, image.naturalHeight]
        }, found),
        [1200, 630],
      )
    }
    await snap('home')
    assert.deepEqual(await p.locator('.home [data-do=example]').allTextContents(), ['Race demo track'])
    assert.equal(await p.locator('.home [data-do=example] svg').count(), 0)
    assert.equal(await p.locator('[data-do=open],[data-do=import]').count(), 0)
    assert.equal(await p.locator('#solo button').innerText(), 'Race')
    assert.equal(await p.locator('.home canvas,.home img,.home .inspect').count(), 0)
    await p.close()
    console.log('Home, challenge, share image, GLB, media range OK')
  }
  if (selected('challenge')) {
    const { p, snap, trigger } = await visit('/?example=1&night=1')
    assert.equal(await p.locator('.hero h1').innerText(), time(feature.rival))
    await snap('target')
    await p.keyboard.down('w')
    await trigger('start')
    assert.equal(await p.locator('.skip,[data-do=skip]').count(), 0)
    await p.keyboard.press('Enter')
    await p.waitForTimeout(640)
    assert.equal(await p.locator('.race-tools.go').count(), 0)
    await p.waitForSelector('.race-tools.go')
    await p.waitForTimeout(2200)
    await snap('night')
    await p.keyboard.down('b')
    await rearView(p, true)
    await snap('mirror')
    await p.keyboard.up('b')
    await rearView(p, false)
    await p.keyboard.up('w')
    await p.keyboard.press('Escape')
    await p.waitForSelector('[data-do=resume]')
    await p.reload()
    await p.waitForSelector('[data-do=start]')
    assert.equal(await p.locator('.hero h1').innerText(), time(feature.rival))
    await p.close()
    const mobile = await visit('/?reel=1', true)
    await mobile.p.locator('[data-studio=race]').waitFor()
    await mobile.p.waitForTimeout(3850)
    await mobile.snap('film')
    await mobile.p.locator('[data-studio=race]').click()
    await mobile.p.waitForSelector('.race-tools')
    await mobile.p.waitForTimeout(550)
    await mobile.snap('mobile')
    await mobile.p.waitForSelector('.race-tools.go')
    await mobile.p.waitForTimeout(2500)
    await mobile.snap('touch')
    await mobile.p.close()
    console.log('Challenge, night race, refresh and portrait film to ghost OK')
  }
  if (selected('profile')) {
    const { p, snap } = await visit()
    const login = process.env.GP_PROFILE || 'torvalds'
    await p.fill('#user', login)
    const request = p.waitForResponse((r) => r.url().includes('/api/calendar?'))
    await p.click('#solo button')
    const result = await request
    assert.equal(result.status(), 200, 'Calendar returned status ' + result.status())
    const { source, start, counts } = await result.json()
    assert.equal(counts.length, 365)
    assert.equal(start, new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10))
    await p.waitForSelector('.race-tools')
    await p.waitForTimeout(550)
    await snap('year')
    await p.waitForTimeout(2500)
    await snap('rise')
    await p.close()
    console.log(
      'Live calendar OK',
      source,
      start,
      counts.reduce((a, b) => a + b, 0),
      'contributions',
    )
  }
  if (selected('room') || tests.includes('full')) {
    const first = await visit()
    await first.p.click('.home .toggle')
    await first.trigger('cup')
    await first.p.check('[value=live]')
    await first.trigger('demoCup')
    await first.p.waitForSelector('#link')
    const link = await first.p.inputValue('#link')
    assert.match(link, /#room=[a-f0-9]{36}\.gp1\./)
    const both = [first, await visit(link)]
    const reverse = tests.includes('reverse')
    for (const { p } of both)
      await p.waitForFunction(() => document.querySelector('#presence')?.innerText.includes('Both drivers'))
    await Promise.all(
      both.map(async ({ p, trigger }, i) => {
        await p.keyboard.down(reverse && !i ? 'ArrowDown' : 'w')
        await trigger('ready')
      }),
    )
    await Promise.all(both.map(({ p }) => p.waitForSelector('.race-tools.go')))
    await first.p.waitForTimeout(2550)
    await first.snap('room')
    if (reverse) {
      await rearView(first.p, true)
      await rearView(both[1].p, false)
      await both[1].snap('other-driver')
      await first.p.keyboard.up('ArrowDown')
      await first.p.keyboard.down('w')
    }
    console.log('Two fresh browsers joined a room and reached lights out')
    if (tests.includes('full')) {
      await Promise.all(both.map(({ p }) => p.waitForSelector('[data-do=liveNext]', { timeout: 135000 })))
      await first.snap('home-leg')
      await Promise.all(
        both.map(async ({ p, trigger }) => {
          await p.keyboard.up('w')
          await p.keyboard.down('w')
          await trigger('liveNext')
        }),
      )
      await Promise.all(both.map(({ p }) => p.waitForSelector('[data-do=scores]', { timeout: 135000 })))
      await Promise.all(both.map(({ trigger }) => trigger('scores')))
      const boards = await Promise.all(both.map(({ p }) => p.innerText('.scores')))
      console.log(boards)
      await first.snap('score')
      // Column labels swap by perspective. The recorded splits must agree.
      const times = boards.map((table) => table.match(/\d+:\d\d\.\d{3}/g))
      assert.equal(times[0]?.length, 6)
      assert.deepEqual(times[0], times[1])
      if (reverse) assert.notEqual(times[0][0], times[0][1])
    } else {
      await both[1].p.close()
      await first.p.waitForSelector('[data-do=pause]')
      console.log('Disconnected peer continued asynchronously')
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await b.close()
}
